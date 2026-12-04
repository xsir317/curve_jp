"""Preview and apply an explicit Curve production archive cleanup plan."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys


PRODUCTION = Path("/opt/curve")
IMAGE_ARCHIVE = re.compile(r"curve-web-([0-9a-f]{7,40})\.tar(?:\.gz)?")
UPLOAD = re.compile(
    r"(?:curve-web-[0-9a-f]{7,40}\.delta\.zip|"
    r"(?:curve-n[345]|n[345]-course)-[a-z0-9][a-z0-9.-]*\.tar\.gz)"
)
DIGEST = re.compile(r"[0-9a-f]{64}")
READ_FILE = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK


def require(condition, message):
    if not condition:
        raise ValueError(message)


def production_images(current, previous):
    output = subprocess.check_output(
        ["docker", "inspect", "--type", "container", "curve-production-web-1"],
        text=True,
    )
    container, = json.loads(output)
    require(container["State"]["Running"], "Curve is not running")
    require(container["Config"]["Image"] == current, f"Curve is not running {current}")
    root = PRODUCTION / "release-archives"
    for mount in container["Mounts"]:
        source = Path(mount["Source"]).resolve()
        require(
            not root.is_relative_to(source) and not source.is_relative_to(root),
            f"Curve has a mount overlapping the archive directory: {source}",
        )
    previous_id = None
    if previous:
        previous_id = subprocess.check_output(
            ["docker", "image", "inspect", "--format", "{{.Id}}", previous], text=True
        ).strip()
    return {
        "container_id": container["Id"],
        "current_ref": container["Config"]["Image"],
        "current_id": container["Image"],
        "previous_id": previous_id,
    }


def identity(directory, name):
    info = os.stat(name, dir_fd=directory, follow_symlinks=False)
    require(
        stat.S_ISREG(info.st_mode) and info.st_nlink == 1
        and info.st_dev == os.fstat(directory).st_dev,
        f"Expected a regular archive with one hard link on the same filesystem: {name}",
    )
    return {
        "device": info.st_dev, "inode": info.st_ino, "bytes": info.st_size,
        "mtime_ns": info.st_mtime_ns, "ctime_ns": info.st_ctime_ns,
        "allocated_bytes": info.st_blocks * 512,
    }


def retained_archive(directory, entry):
    require(isinstance(entry, dict) and set(entry) == {"file", "sha256"}, "Invalid retained archive")
    name, digest = entry["file"], entry["sha256"]
    image = IMAGE_ARCHIVE.fullmatch(name) if isinstance(name, str) else None
    require(image and isinstance(digest, str) and DIGEST.fullmatch(digest), "Invalid retained archive")
    before = identity(directory, name)
    with os.fdopen(os.open(name, READ_FILE, dir_fd=directory), "rb") as archive:
        info = os.fstat(archive.fileno())
        require((info.st_dev, info.st_ino) == (before["device"], before["inode"]), f"Archive changed: {name}")
        actual = hashlib.file_digest(archive, "sha256").hexdigest()
    require(digest == actual and before == identity(directory, name), f"Retained archive failed verification: {name}")
    return {**entry, "image": f"curve-web:{image[1]}", **before}


def make_plan(root, directory, request):
    require(
        isinstance(request, dict) and set(request) == {"current", "previous", "delete"},
        "Request must specify current, previous and delete",
    )
    current = retained_archive(directory, request["current"])
    previous = retained_archive(directory, request["previous"]) if request["previous"] is not None else None
    require(not previous or current["image"] != previous["image"], "Current and previous must be different images")
    protected = {current["image"]}
    if previous:
        protected.add(previous["image"])
    names = request["delete"]
    require(isinstance(names, list) and names, "Specify the exact archives to delete")
    delete = {}
    for name in names:
        require(isinstance(name, str), "Archive names must be strings")
        image = IMAGE_ARCHIVE.fullmatch(name)
        require(image or UPLOAD.fullmatch(name), f"Archive name is outside the cleanup scope: {name}")
        require(not image or f"curve-web:{image[1]}" not in protected, f"Archive belongs to a retained image: {name}")
        require(name not in delete, f"Duplicate archive: {name}")
        delete[name] = identity(directory, name)
    running = production_images(current["image"], previous["image"] if previous else None)
    plan = {
        "root": str(root), "current": current, "previous": previous, "production_images": running,
        "delete": [{"path": str(root / name), **info} for name, info in sorted(delete.items())],
        "delete_count": len(delete),
        "reclaimable_bytes": sum(info["allocated_bytes"] for info in delete.values()),
    }
    plan["approval_sha256"] = hashlib.sha256(json.dumps(plan, sort_keys=True).encode()).hexdigest()
    return plan, delete


def run(base, request, approval=None):
    root = base / "release-archives"
    require(root.resolve(strict=True) == root, "Archive directory must not be a symlink")
    lock = os.open(base / ".release.lock", READ_FILE)
    try:
        require(stat.S_ISREG(os.fstat(lock).st_mode), "Invalid release lock")
        lock_mode = fcntl.LOCK_EX if approval is not None else fcntl.LOCK_SH
        fcntl.flock(lock, lock_mode | fcntl.LOCK_NB)
        directory = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            info = os.fstat(directory)
            require(
                info.st_dev == base.stat().st_dev and info.st_uid == os.geteuid()
                and not info.st_mode & (stat.S_IWGRP | stat.S_IWOTH),
                "Archive directory must be private to the release operator and on the Curve filesystem",
            )
            plan, delete = make_plan(root, directory, request)
            if approval is None:
                return plan
            require(approval == plan["approval_sha256"], "Plan changed or approval does not match; preview again")
            for name, before in delete.items():
                require(before == identity(directory, name), f"Archive changed: {name}")
            for name, before in delete.items():
                require(before == identity(directory, name), f"Archive changed: {name}")
                os.unlink(name, dir_fd=directory)
                print(f"Removed {root / name}", file=sys.stderr, flush=True)
            retained_archive(directory, request["current"])
            if request["previous"] is not None:
                retained_archive(directory, request["previous"])
            return {**plan, "removed": len(delete)}
        finally:
            os.close(directory)
    finally:
        os.close(lock)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path, help="JSON file containing the exact archive list")
    parser.add_argument("--apply", metavar="APPROVAL_SHA256", help="Apply only the matching reviewed preview")
    args = parser.parse_args()
    try:
        request = json.loads(args.request.read_text(encoding="utf-8"))
        result = run(PRODUCTION, request, args.apply)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"Cleanup stopped: {error}\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
