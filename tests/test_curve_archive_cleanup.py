import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

try:
    import fcntl
except ImportError as error:
    raise unittest.SkipTest("Curve archive cleanup requires Linux file locking") from error


script = Path(__file__).resolve().parents[1] / "tools/curve-archive-cleanup.py"
spec = importlib.util.spec_from_file_location("curve_archive_cleanup", script)
cleanup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cleanup)


class ArchiveCleanupTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "release-archives"
        self.root.mkdir()
        (self.base / ".release.lock").touch()
        self.current = "curve-web-bbbbbbb.tar"
        self.previous = "curve-web-aaaaaaa.tar"
        self.old = "curve-web-ccccccc.tar"
        self.delta = "curve-web-bbbbbbb.delta.zip"
        self.unlisted = "curve-web-ddddddd.tar"
        for name in (self.current, self.previous, self.old, self.delta, self.unlisted, "curve.sqlite"):
            (self.root / name).write_bytes(name.encode())
        self.request = {
            "current": self.retained(self.current),
            "previous": self.retained(self.previous),
            "delete": [self.old, self.delta],
        }
        live = patch.object(cleanup, "production_images", return_value=["curve-web:bbbbbbb", "image-id"])
        self.live = live.start()
        self.addCleanup(live.stop)

    def retained(self, name):
        return {"file": name, "sha256": hashlib.sha256((self.root / name).read_bytes()).hexdigest()}

    def test_preview_and_approved_cleanup_delete_only_listed_files(self):
        preview = cleanup.run(self.base, self.request)
        self.assertTrue((self.root / self.old).exists())
        self.assertEqual(len(preview["delete"]), 2)
        self.assertGreater(preview["reclaimable_bytes"], 0)
        self.assertEqual(self.live.call_count, 1)
        result = cleanup.run(self.base, self.request, preview["approval_sha256"])
        self.assertEqual(result["removed"], 2)
        for name in (self.old, self.delta):
            self.assertFalse((self.root / name).exists())
        for name in (self.current, self.previous, self.unlisted, "curve.sqlite"):
            self.assertTrue((self.root / name).exists())

    def test_changed_file_or_running_image_requires_new_preview(self):
        preview = cleanup.run(self.base, self.request)
        (self.root / self.delta).write_bytes(b"replaced")
        with self.assertRaises(ValueError):
            cleanup.run(self.base, self.request, preview["approval_sha256"])
        self.assertTrue((self.root / self.old).exists())
        preview = cleanup.run(self.base, self.request)
        self.live.return_value = ["curve-web:bbbbbbb", "different-image-id"]
        with self.assertRaises(ValueError):
            cleanup.run(self.base, self.request, preview["approval_sha256"])
        self.assertTrue((self.root / self.old).exists())

    def test_rejects_protected_path_traversal_and_unapproved_type(self):
        for name in (self.current, self.previous, "../curve-web-fffffff.tar", "curve.sqlite"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                cleanup.run(self.base, {**self.request, "delete": [name]})

    def test_rejects_symlink_and_hardlink(self):
        old = self.root / self.old
        old.unlink()
        outside = self.base / "outside.tar"
        outside.write_bytes(b"outside")
        old.symlink_to(outside)
        with self.assertRaises(ValueError):
            cleanup.run(self.base, self.request)
        old.unlink()
        os.link(outside, old)
        with self.assertRaises(ValueError):
            cleanup.run(self.base, self.request)
        self.assertEqual(outside.read_bytes(), b"outside")

    def test_rejects_changed_retained_digest(self):
        (self.root / self.current).write_bytes(b"invalid baseline")
        with self.assertRaises(ValueError):
            cleanup.run(self.base, self.request)

    def test_release_lock_blocks_preview_and_apply(self):
        preview = cleanup.run(self.base, self.request)
        with (self.base / ".release.lock").open("rb") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            for approval in (None, preview["approval_sha256"]):
                with self.assertRaises(BlockingIOError):
                    cleanup.run(self.base, self.request, approval)
        self.assertTrue((self.root / self.old).exists())

    def test_rejects_alternate_full_archive_of_retained_image(self):
        with self.assertRaisesRegex(ValueError, "retained image"):
            cleanup.run(self.base, {**self.request, "delete": [self.current + ".gz"]})

    def test_apply_requires_matching_approval(self):
        with self.assertRaisesRegex(ValueError, "approval"):
            cleanup.run(self.base, self.request, "0" * 64)
        self.assertTrue((self.root / self.old).exists())


class ProductionStateTest(unittest.TestCase):
    @patch.object(cleanup.subprocess, "check_output")
    def test_requires_expected_running_image_and_disjoint_mounts(self, output):
        container = {
            "Id": "container-id",
            "Image": "current-id",
            "Config": {"Image": "curve-web:bbbbbbb"},
            "State": {"Running": True},
            "Mounts": [{"Source": "/opt/curve/content-releases/n3"}],
        }
        output.side_effect = [json.dumps([container]), "previous-id\n"]
        state = cleanup.production_images("curve-web:bbbbbbb", "curve-web:aaaaaaa")
        self.assertEqual(state["container_id"], "container-id")
        self.assertEqual(state["previous_id"], "previous-id")

        output.side_effect = [json.dumps([container])]
        with self.assertRaisesRegex(ValueError, "not running curve-web"):
            cleanup.production_images("curve-web:fffffff", None)

        container["Mounts"] = [{"Source": "/opt/curve/release-archives"}]
        output.side_effect = [json.dumps([container])]
        with self.assertRaisesRegex(ValueError, "mount overlapping"):
            cleanup.production_images("curve-web:bbbbbbb", None)


if __name__ == "__main__":
    unittest.main()
