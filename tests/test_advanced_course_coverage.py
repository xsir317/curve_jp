import csv
import io
import runpy
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / "tools" / "audit-advanced-course-coverage.py"


def audit(*args):
    output = subprocess.check_output(
        [sys.executable, str(AUDIT), *args], cwd=ROOT, encoding="utf-8"
    )
    return list(csv.DictReader(io.StringIO(output), delimiter="\t"))


class AdvancedCourseCoverageTest(unittest.TestCase):
    def test_vocabulary_disposition_preserves_evidence_and_uncertainty(self):
        rows = audit("--level", "N2", "--kind", "vocab", "--volumes", "01", "--format", "tsv")
        self.assertEqual(len(rows), 197)
        by_id = {row["来源标识"]: row for row in rows}
        self.assertIn("N2-M04-V08", by_id["36d05281eb"]["本级教学"])
        self.assertIn("同形异读", by_id["84ce1b3469"]["盘点结果"])
        self.assertIn("异写", by_id["84ce1b3469"]["语料待办"])
        self.assertIn("低优先候选", by_id["85d99f2057"]["盘点结果"])
        self.assertEqual(by_id["42c4654587"]["会话 PMW"], "—")
        self.assertIn("异写", by_id["42c4654587"]["语料待办"])

    def test_multiple_teaching_instances_are_preserved(self):
        rows = audit("--level", "N2", "--kind", "vocab", "--volumes", "06", "--format", "tsv")
        reference = next(row for row in rows if row["来源标识"] == "ad75b4bf14")
        self.assertIn("N2-M01-V03", reference["本级教学"])
        self.assertIn("N2-M02-V08", reference["本级教学"])

    def test_contrasting_card_is_not_counted_as_teaching_the_candidate(self):
        rows = audit("--level", "N1", "--kind", "vocab", "--volumes", "02", "--format", "tsv")
        reference = next(row for row in rows if row["来源标识"] == "5b9fc8d12f")
        self.assertEqual(reference["盘点结果"], "下级同形同读待核义项")
        self.assertIn("N3 5b9fc8d12f", reference["他级教学或对照"])
        self.assertIn("N2-M07-V08", reference["仅作关联来源"])

    def test_full_volume_delivers_each_distinct_source_only_once(self):
        for level, vocabulary_count, kanji_count in (("N2", 1778, 398), ("N1", 3070, 1345)):
            for kind, count in (("vocab", vocabulary_count), ("kanji", kanji_count)):
                rows = audit("--level", level, "--kind", kind, "--format", "tsv")
                self.assertEqual(len(rows), count)
                self.assertEqual(len({row["来源标识"] for row in rows}), count)

    def test_kanji_preserves_separate_readings_in_same_glyph(self):
        rows = audit("--level", "N2", "--kind", "kanji", "--volumes", "01", "--format", "tsv")
        self.assertEqual(len(rows), 199)
        target = next(row for row in rows if row["来源标识"] == "延")
        self.assertIn("N2-M01-K05", target["本级教学"])
        self.assertIn("N2-M01-K06", target["本级教学"])
        self.assertIn("えん", target["本级教学"])
        self.assertIn("の", target["本级教学"])

    def test_teaching_manifest_keeps_stable_keys_and_source_lesson(self):
        rows = audit("--level", "N2", "--kind", "course", "--format", "tsv")
        by_id = {row["编号"]: row for row in rows}
        self.assertEqual(len(rows), 146 + 191 + 93 + 84 + 390)
        self.assertEqual(len(by_id), len(rows))
        self.assertEqual(by_id["N2-M01-G23"]["课次"], "L02")
        self.assertEqual(by_id["N2-M01-Q05"]["目标或来源"], "G05")
        self.assertIn("N2-S04", by_id["N2-M04-R01-4"]["样题补稿"])

    def test_n1_multi_material_question_retains_all_required_lessons(self):
        rows = audit("--level", "N1", "--kind", "course", "--format", "tsv")
        self.assertEqual(len(rows), 153 + 189 + 93 + 120 + 411)
        question = next(row for row in rows if row["编号"] == "N1-M05-Q47")
        self.assertEqual(question["课次"], "L01／L02／L03")
        self.assertIn("R01-2", question["目标或来源"])
        self.assertIn("R03-4", question["目标或来源"])

    def test_unresolved_target_is_reported_even_with_a_valid_target(self):
        program = runpy.run_path(str(AUDIT))
        row_type = program["TeachingRow"]
        question = row_type("N2-M01-Q01", "questions", "", ["N2-M01-Q01", "G01、R09-99"], AUDIT, 1)
        grammar = row_type("N2-M01-G01", "grammar", "L01", [], AUDIT, 1)
        with self.assertRaisesRegex(ValueError, "N2-M01-R09-99"):
            program["question_lessons"](question, {grammar.key: grammar})


if __name__ == "__main__":
    unittest.main()
