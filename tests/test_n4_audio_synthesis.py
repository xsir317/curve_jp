import importlib.util
import tempfile
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location(
    'synthesis', Path(__file__).resolve().parents[1] / 'tools' / 'synthesize-n4-audio.py'
)
synthesis = importlib.util.module_from_spec(spec)
spec.loader.exec_module(synthesis)


class SynthesisTest(unittest.TestCase):
    def setUp(self):
        self.clip = b'\xff\xfb\x90\x64' + b'\0' * 192

    def test_cached_audio_is_bound_to_current_synthesis_request(self):
        with tempfile.TemporaryDirectory() as directory:
            audio = Path(directory) / '001.mp3'
            request = {'text': 'あす', 'voice': 'loongtomoka_v2'}
            synthesis.save_clip(audio, self.clip, request, 2)
            self.assertTrue(synthesis.use_existing(audio, request))
            with self.assertRaisesRegex(ValueError, 'different request'):
                synthesis.use_existing(audio, dict(request, text='あした'))
            audio.write_bytes(self.clip + b'tampered')
            with self.assertRaisesRegex(ValueError, 'fingerprint'):
                synthesis.use_existing(audio, request)

    def test_reuse_copies_only_matching_mp3_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            source, audio = (Path(directory) / name for name in ('old.mp3', 'new.mp3'))
            source.write_bytes(self.clip)
            with self.assertRaisesRegex(ValueError, 'fingerprint'):
                synthesis.reuse_clip(audio, source, '0' * 64)
            self.assertFalse(audio.exists())
            synthesis.reuse_clip(audio, source, synthesis.sha256(self.clip))
            self.assertEqual(audio.read_bytes(), self.clip)

    def test_plan_rejects_traversal_and_duplicate_targets(self):
        plan = {'model': 'cosyvoice-v2', 'voice': 'loongtomoka_v2', 'entries': [
            {'number': 1, 'audio': 'cosy-pilot/001.mp3', 'text': 'あす'},
            {'number': 2, 'audio': 'cosy-pilot/001.mp3', 'text': 'あした'},
        ]}
        with self.assertRaises(ValueError):
            synthesis.validate_plan(plan)
        plan['entries'] = [{'number': 1, 'audio': '../001.mp3', 'text': 'あす'}]
        with self.assertRaises(ValueError):
            synthesis.validate_plan(plan)

    def test_throttling_can_retry_without_hiding_exhausted_quota(self):
        self.assertFalse(synthesis.stop_batch(429, 'Throttling.RateQuota'))
        self.assertTrue(synthesis.stop_batch(429, 'AllocationQuota.FreeTier'))
        self.assertTrue(synthesis.stop_batch(403, 'Forbidden'))


if __name__ == '__main__':
    unittest.main()
