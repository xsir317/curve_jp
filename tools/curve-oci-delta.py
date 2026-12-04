"""Transfer changed bytes of a Docker-save archive, keeping its exact raw tar."""

import argparse
from contextlib import contextmanager, ExitStack
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tarfile
from tempfile import TemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile


CHUNK = 1024 * 1024
MAX_ARCHIVE = 2 * 1024**3
MAX_MEMBERS = 128
MAX_RECIPE = 64 * 1024
HEX = re.compile(r"[0-9a-f]{64}")
BLOB = re.compile(r"blobs/sha256/([0-9a-f]{64})")
RECIPE = "recipe.json"
PAYLOAD = "retained.bin"


def validate(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as source:
        for part in iter(lambda: source.read(CHUNK), b""):
            digest.update(part)
    return digest.hexdigest()


def size_of(stream):
    size = os.fstat(stream.fileno()).st_size
    validate(0 < size <= MAX_ARCHIVE, "Archive size is out of bounds")
    return size


def blobs(stream):
    size = size_of(stream)
    stream.seek(0)
    catalog = {}
    with tarfile.open(fileobj=stream, mode="r:") as archive:
        for index, member in enumerate(archive):
            validate(index < MAX_MEMBERS, "Too many archive entries")
            match = BLOB.fullmatch(member.name)
            if match is None:
                continue
            digest = match.group(1)
            validate(member.isfile() and 0 < member.size <= size - member.offset_data, "Invalid OCI blob")
            validate(digest not in catalog, "Duplicate OCI blob")
            catalog[digest] = (member.offset_data, member.size)
    validate(catalog, "No OCI blobs found in Docker archive")
    return catalog


def copy(source, target, count, *digests):
    while count > 0:
        part = source.read(min(count, CHUNK))
        validate(part, "Archive ended before the requested range")
        target.write(part)
        for digest in digests:
            digest.update(part)
        count -= len(part)


def package(base_path, candidate_path, delta_path):
    with open(base_path, "rb") as base, open(candidate_path, "rb") as candidate:
        size = size_of(candidate)
        old_blobs = blobs(base)
        ranges = sorted(
            (offset, count, digest)
            for digest, (offset, count) in blobs(candidate).items()
            if digest in old_blobs and old_blobs[digest][1] == count
        )
        validate(ranges, "The two archives have no reusable OCI blobs")
        candidate_sha = sha256(candidate_path)
        reused = sum(count for _, count, _ in ranges)
        recipe = {"bytes": size, "sha256": candidate_sha, "reuse": ranges}

        cursor = 0
        candidate.seek(0)
        with ZipFile(delta_path, mode="x", compression=ZIP_DEFLATED, compresslevel=3) as bundle:
            bundle.writestr(RECIPE, json.dumps(recipe, separators=(",", ":")))
            with bundle.open(PAYLOAD, mode="w", force_zip64=True) as payload:
                for offset, count, _ in ranges:
                    validate(offset >= cursor, "Overlapping OCI blobs")
                    copy(candidate, payload, offset - cursor)
                    cursor = offset + count
                    candidate.seek(cursor)
                copy(candidate, payload, size - cursor)
    return {"candidate_sha256": candidate_sha, "candidate_bytes": size,
            "reused_bytes": reused, "delta_bytes": Path(delta_path).stat().st_size}


@contextmanager
def verified_baseline(source, expected_sha, temporary_directory):
    with open(source, "rb") as archive:
        size_of(archive)
        digest = hashlib.sha256()
        for part in iter(lambda: archive.read(CHUNK), b""):
            digest.update(part)
        validate(digest.hexdigest() == expected_sha, "Baseline archive SHA-256 mismatch")
        archive.seek(0)
        compressed = archive.read(2) == b"\x1f\x8b"
        archive.seek(0)
        if not compressed:
            yield archive
            return
        with TemporaryFile(dir=temporary_directory) as base, gzip.GzipFile(fileobj=archive) as stream:
            total = 0
            for part in iter(lambda: stream.read(CHUNK), b""):
                total += len(part)
                validate(total <= MAX_ARCHIVE, "Baseline archive expands beyond the size limit")
                base.write(part)
            base.flush()
            yield base


def restore(base_path, delta_path, destination, expected_base_sha, expected_candidate_sha):
    for digest in (expected_base_sha, expected_candidate_sha):
        validate(HEX.fullmatch(digest), "A full lowercase SHA-256 is required")
    destination = Path(destination)
    if destination.exists() or destination.is_symlink():
        raise FileExistsError("Restore destination already exists")
    validate(0 < Path(delta_path).stat().st_size <= MAX_ARCHIVE, "Delta size is out of bounds")
    with ZipFile(delta_path, "r") as bundle, ExitStack() as resources:
        validate(sorted(bundle.namelist()) == sorted([RECIPE, PAYLOAD]), "Unexpected delta files")
        validate(bundle.getinfo(RECIPE).file_size <= MAX_RECIPE, "Delta recipe exceeds the size limit")
        with bundle.open(RECIPE) as metadata:
            encoded = metadata.read(MAX_RECIPE + 1)
        validate(len(encoded) <= MAX_RECIPE, "Delta recipe exceeds the size limit")
        recipe = json.loads(encoded)
        validate(recipe["sha256"] == expected_candidate_sha, "Delta is for a different candidate")
        size = recipe["bytes"]
        ranges = recipe["reuse"]
        validate(type(size) is int and 0 < size <= MAX_ARCHIVE, "Invalid candidate size")
        validate(isinstance(ranges, list) and 0 < len(ranges) <= MAX_MEMBERS, "Invalid reuse range count")
        cursor = 0
        reused = 0
        for offset, count, digest in ranges:
            validate(type(offset) is int and type(count) is int and cursor <= offset
                     and 0 < count <= size - offset, "Invalid or overlapping reuse range")
            validate(isinstance(digest, str) and HEX.fullmatch(digest), "Invalid reuse digest")
            cursor = offset + count
            reused += count
        validate(bundle.getinfo(PAYLOAD).file_size == size - reused, "Delta payload size disagrees with recipe")

        base = resources.enter_context(verified_baseline(base_path, expected_base_sha, destination.parent))
        old_blobs = blobs(base)
        created = False
        try:
            final_sha = hashlib.sha256()
            with bundle.open(PAYLOAD) as payload, destination.open("xb") as result:
                created = True
                cursor = 0
                for offset, count, digest in ranges:
                    existing = old_blobs.get(digest)
                    validate(existing and existing[1] == count, "Baseline OCI blob is missing or has a different size")
                    copy(payload, result, offset - cursor, final_sha)
                    base.seek(existing[0])
                    copied_blob_sha = hashlib.sha256()
                    copy(base, result, count, final_sha, copied_blob_sha)
                    validate(copied_blob_sha.hexdigest() == digest, "Baseline OCI blob digest mismatch")
                    cursor = offset + count
                copy(payload, result, size - cursor, final_sha)
                validate(payload.read(1) == b"", "Unexpected extra delta payload")
                validate(final_sha.hexdigest() == expected_candidate_sha, "Restored archive SHA-256 mismatch")
        except BaseException:
            if created:
                destination.unlink()
            raise
    return {"candidate_sha256": expected_candidate_sha, "candidate_bytes": size, "reused_bytes": reused}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    pack = commands.add_parser("pack")
    pack.add_argument("baseline_tar")
    pack.add_argument("candidate_tar")
    pack.add_argument("delta")
    apply = commands.add_parser("restore")
    apply.add_argument("baseline_tar_or_gz")
    apply.add_argument("delta")
    apply.add_argument("output_tar")
    apply.add_argument("--baseline-sha256", required=True)
    apply.add_argument("--candidate-sha256", required=True)
    args = parser.parse_args()
    if args.command == "pack":
        result = package(args.baseline_tar, args.candidate_tar, args.delta)
    else:
        result = restore(args.baseline_tar_or_gz, args.delta, args.output_tar,
                         args.baseline_sha256, args.candidate_sha256)
    print(json.dumps(result, separators=(",", ":")))
