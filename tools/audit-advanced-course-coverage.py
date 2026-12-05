"""Compare N1 and N2 candidate books with the reviewed teaching manuscripts."""

import argparse
import csv
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path


STAGING = Path(__file__).resolve().parents[1] / "docs" / "content-staging"
WORD_ID = re.compile(r"[a-f0-9]{10}")
READING_ID = re.compile(r"R\d{2}-\d+(?:（※）)?")
LESSON = re.compile(r"## (?:M\d{2}-)?(L\d{2}) ")
LOCAL_TARGET = re.compile(r"R\d{2}-\d+|[GVK]\d{2}")
SAMPLES = {
    "N2-S01": ("N2-M01-G23", "N2-M01-Q23"),
    "N2-S02": ("N2-M01-V16", "N2-M01-Q29"),
    "N2-S03": ("N2-M06-V12", "N2-M06-R01-3", "N2-M06-Q21"),
    "N2-S04": ("N2-M04-R01-4", "N2-M04-Q39"),
    "N2-S05": ("N2-M07-R01-1", "N2-M07-R01-2", "N2-M07-Q28", "N2-M07-Q33"),
    "N1-S01": ("N1-M08-G07", "N1-M08-R01-3", "N1-M08-Q07", "N1-M08-Q30"),
    "N1-S02": ("N1-M06-G18", "N1-M06-R03-2", "N1-M06-Q18", "N1-M06-Q52"),
    "N1-S03": ("N1-M07-G05", "N1-M07-R02-2", "N1-M07-Q05", "N1-M07-Q47"),
    "N1-S04": ("N1-M03-G11", "N1-M03-R02-2", "N1-M03-Q11", "N1-M03-Q50"),
}
SUPPLEMENTAL_LESSONS = {"N2-M01-G23": "L02"}
# The finalized cards explicitly tie these surface forms to the cited source.
REVIEWED_VARIANTS = {
    ("89034be6d9", "N2-M07-V15"),  # 有難い → ありがたい
    ("8e641697a9", "N2-M01-V01"),  # 締切 → 締め切り
    ("c4d0463a66", "N2-M07-V12"),  # 申し訳ない → 申し訳ありません
}


@dataclass(frozen=True)
class TeachingRow:
    key: str
    kind: str
    lesson: str
    cells: list[str]
    path: Path
    line: int


def table_rows(path, first_section_only=False):
    lesson = ""
    for line_number, line in enumerate(path.read_text(encoding="utf-8-sig").splitlines(), 1):
        if line.startswith("## "):
            if first_section_only:
                break
            heading = LESSON.match(line)
            lesson = heading[1] if heading else ""
        if line.startswith("|") and line.endswith("|"):
            cells = [cell.strip().replace(r"\|", "|") for cell in re.split(r"(?<!\\)\|", line)[1:-1]]
            yield line_number, lesson, cells


def course(level):
    result = {}
    for module in range(1, 9):
        prefix = f"{level}-M{module:02}"
        folder = STAGING / level.lower() / "draft" / f"m{module:02}"
        files = (("grammar", "G"), ("vocabulary", "V"), ("kanji", "K"), ("materials", "R"), ("questions", "Q"))
        for kind, marker in files:
            path = folder / f"{kind}.md"
            for line, lesson, cells in table_rows(path):
                key = cells[0]
                if marker == "R" and READING_ID.fullmatch(key):
                    key = f"{prefix}-{key.split('（', 1)[0]}"
                    inferred_lesson = f"L{key.rsplit('-', 2)[1][1:]}"
                    if lesson and lesson != inferred_lesson:
                        raise ValueError(f"{path}:{line} 的材料编号与标题课次不符")
                    lesson = inferred_lesson
                elif not re.fullmatch(rf"{prefix}-{marker}\d{{2}}", key):
                    continue
                if kind == "kanji":
                    lesson = cells[1]
                lesson = SUPPLEMENTAL_LESSONS.get(key, lesson)
                if kind != "questions" and lesson not in ("L01", "L02", "L03"):
                    raise ValueError(f"{path}:{line} 的教学条目 {key} 缺少课次")
                if key in result:
                    raise ValueError(f"{path}:{line} 的教学编号 {key} 重复")
                result[key] = TeachingRow(key, kind, lesson, cells, path, line)

    for sample, keys in SAMPLES.items():
        if sample.startswith(level) and (missing := set(keys) - result.keys()):
            raise ValueError(f"{sample} 的教学落点不存在：{', '.join(sorted(missing))}")
    for row in result.values():
        if row.kind == "questions":
            question_lessons(row, result)
    return result


def course_target(row):
    if row.kind == "grammar":
        key = re.search(r"`([a-z0-9-]+)`", row.cells[1])
        return key[1] if key else row.cells[1]
    if row.kind == "questions":
        return row.cells[1]
    if row.kind == "vocabulary":
        return f"{row.cells[1]}（{row.cells[2]}）"
    if row.kind == "kanji":
        return f"{row.cells[2]} {row.cells[3]}｜{row.cells[4]}"
    return row.cells[1]


def question_lessons(row, entries):
    prefix = row.key.rsplit("-", 1)[0]
    target_keys = [f"{prefix}-{token}" for token in LOCAL_TARGET.findall(row.cells[1])]
    if not target_keys:
        raise ValueError(f"{row.key} 没有题目目标")
    if missing := set(target_keys) - entries.keys():
        raise ValueError(f"{row.key} 引用不存在的目标：{', '.join(sorted(missing))}")
    lessons = {entries[key].lesson for key in target_keys}
    return "／".join(sorted(lessons))


def source_keys(level):
    base, supplements = set(), set()
    path = STAGING / level.lower() / "grammar.md"
    for _, _, row in table_rows(path):
        if re.fullmatch(r"`[a-z][a-z0-9-]+`", row[0]):
            destination = base if len(row) == 6 else supplements
            destination.add(row[0].strip("`"))
    return base, supplements - base


def older_words(level, other):
    for path in sorted((STAGING / "n5" / "full" / "documents").glob("vocabulary-*.md")):
        for _, _, row in table_rows(path):
            cell = re.match(r"`(w\.[^`]+)`", row[0])
            form_reading = re.match(r"(.+?)（([^（）]+)）<br>", row[1])
            if cell and form_reading:
                yield form_reading[1], form_reading[2], f"N5 {cell[1]}"
    for _, _, row in table_rows(STAGING / "n4" / "draft" / "vocabulary.md"):
        if re.fullmatch(r"V\d+", row[0]):
            yield row[1], row[2], f"N4 {row[0]}"
    n3 = STAGING / "n3" / "draft"
    files = [n3 / "vocabulary.md", *(n3 / "expansion").glob("??-m??.md"),
             *(n3 / "expansion" / "full").glob("*-vocabulary.md")]
    for path in files:
        for _, _, row in table_rows(path):
            source_id = re.search(r"`([a-f0-9]{10})`", row[0])
            if source_id and len(row) == 12:
                yield row[1], row[2], f"N3 {source_id[1]}"
    if level == "N1":
        for row in other.values():
            if row.kind == "vocabulary":
                yield row.cells[1], row.cells[2], row.key


def kana(value):
    return "".join(chr(ord(char) - 96) if "ァ" <= char <= "ヶ" else char
                   for char in unicodedata.normalize("NFKC", value))


def readings(value):
    return {kana(reading.strip()) for reading in re.split(r"[/／、]", value)}


def teaches_word(source_id, form, reading, entry):
    if (source_id, entry.key) in REVIEWED_VARIANTS:
        return True
    return (
        unicodedata.normalize("NFKC", form) == unicodedata.normalize("NFKC", entry.cells[1])
        and bool(readings(reading) & readings(entry.cells[2]))
    )


def word_disposition(row, selected, same_reading, other_reading, other_level):
    evidence = row[5]
    if selected:
        return "已列本级课堂"
    if other_level:
        return "他级课堂已列，核本级义项"
    if same_reading:
        return "下级同形同读待核义项"
    if other_reading or "同形异读" in row[8]:
        return "同形异读待核"
    if "文字词汇" in evidence or "拟重点" in evidence or "≥" in evidence:
        return "优先候选待核"
    if "双低候选" in evidence:
        return "低优先候选待核"
    return "待判断教学归属"


def candidate_rows(level, kind, volumes, entries, other):
    folder = STAGING / level.lower() / kind
    books = {path.stem: path for path in sorted(folder.glob("[0-9][0-9].md"))}
    if volumes and (unknown := set(volumes) - books.keys()):
        raise ValueError(f"{level} 未知分册：{', '.join(sorted(unknown))}")
    word_refs, glyph_refs = defaultdict(list), defaultdict(list)
    other_refs, older_forms = defaultdict(list), defaultdict(set)
    for dataset, refs in ((entries, word_refs), (other, other_refs)):
        for row in dataset.values():
            if row.kind == "vocabulary":
                for source_id in re.findall(r"`([a-f0-9]{10})`", row.cells[-1]):
                    refs[source_id].append(row)
            if row.kind == "kanji":
                glyph_refs[(row.key[:2], row.cells[2])].append(row)
    if kind == "vocab":
        for form, reading, origin in older_words(level, other):
            older_forms[unicodedata.normalize("NFKC", form)].update((value, origin) for value in readings(reading))
    seen = set()
    for volume, path in books.items():
        if volumes and volume not in volumes:
            continue
        for _, _, row in table_rows(path, first_section_only=kind == "kanji"):
            key = row[0].strip("`")
            if kind == "vocab" and WORD_ID.fullmatch(key):
                if key in seen:
                    raise ValueError(f"{level} 词汇来源编号重复：{key}")
                seen.add(key)
                exact = [(reading, origin) for reading, origin in older_forms[unicodedata.normalize("NFKC", row[1])]]
                expected = readings(row[2])
                same = sorted({origin for reading, origin in exact if reading in expected})
                diff = sorted(f"{origin}（{reading}）" for reading, origin in exact if reading not in expected)
                cited = {item.key: item for item in word_refs[key] + other_refs[key]}
                matched = {item.key for item in cited.values() if teaches_word(key, row[1], row[2], item)}
                local = sorted(item for item in matched if item.startswith(level))
                across = sorted(item for item in matched if not item.startswith(level))
                task = "核异写、目标读音及切分" if row[3:5] == ["—", "—"] else "—"
                candidates = [f"同读 {origin}" for origin in same] + [f"异读 {origin}" for origin in diff]
                status = word_disposition(row, local, same, diff, across)
                yield {"级别": level, "册次": volume, "来源标识": key, "词形": row[1], "读音": row[2],
                       "会话 PMW": row[3], "书面 PMW": row[4], "语料线索": row[5], "语料待办": task,
                       "盘点结果": status, "本级教学": "／".join(local) or "—",
                       "他级教学或对照": "；".join(across + candidates + ([] if row[6] == "—" else [row[6]])) or "—",
                       "仅作关联来源": "／".join(sorted(cited.keys() - matched)) or "—",
                       "来源复核": row[7], "既有意见": row[8]}
            if (
                kind == "kanji" and len(key) == 1 and len(row) == 6
                and unicodedata.name(key, "").startswith("CJK UNIFIED IDEOGRAPH")
            ):
                if key in seen:
                    raise ValueError(f"{level} 汉字字形重复：{key}")
                seen.add(key)
                current = glyph_refs[(level, key)]
                other_grade = "N1" if level == "N2" else "N2"
                across = glyph_refs[(other_grade, key)]
                status = ("有本级读音目标，余读待核" if current else "下级同字，目标读音待核"
                          if row[3] != "—" else "待按整词定目标读音")
                yield {"级别": level, "册次": volume, "来源标识": key, "源音读": row[1], "源训读": row[2],
                       "下级同字": row[3], "盘点结果": status,
                       "本级教学": "；".join(f"{item.key} {item.cells[3]} {item.cells[4]}" for item in current) or "—",
                       "他级认读对照": "；".join(f"{item.key} {item.cells[3]}" for item in across) or "—",
                       "来源复核": row[4], "既有意见": row[5]}


def emit_tsv(rows):
    writer = csv.DictWriter(sys.stdout, fieldnames=list(rows[0]), delimiter="\t", lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)


def summarize_course(level, entries):
    covered = {course_target(row) for row in entries.values() if row.kind == "grammar"}
    base, supplements = source_keys(level)
    print("| 模块 | 课次 | 语法 | 词卡 | 认读 | 材料 | 分句 | 题目 |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for module in range(1, 9):
        prefix = f"{level}-M{module:02}"
        rows = [row for row in entries.values() if row.key.startswith(prefix)]
        totals = Counter(row.kind for row in rows)
        lessons = {row.lesson for row in rows if row.lesson}
        materials = {row.key.rsplit("-", 1)[0] for row in rows if row.kind == "materials"}
        print(f"| {prefix} | {len(lessons)} | {totals['grammar']} | {totals['vocabulary']} | {totals['kanji']} |"
              f" {len(materials)} | {totals['materials']} | {totals['questions']} |")
    print(f"\n源语法键已落点 {len(base & covered)}/{len(base)}，"
          f"样题补充键已落点 {len(supplements & covered)}/{len(supplements)}。")
    print("未落点：" + ("、".join(sorted((base | supplements) - covered)) or "无"))
    print("索引外用法：" + ("、".join(sorted(covered - base - supplements)) or "无"))


def summarize_candidates(rows):
    statuses = {row["盘点结果"] for row in rows}
    for volume in sorted({row["册次"] for row in rows}):
        subset = [row for row in rows if row["册次"] == volume]
        counts = Counter(row["盘点结果"] for row in subset)
        details = "，".join(f"{tag} {counts[tag]}" for tag in sorted(statuses) if counts[tag])
        corpus = sum(row.get("语料待办", "—") != "—" for row in subset)
        suffix = f"；语料待查 {corpus} 条" if "语料待办" in subset[0] else ""
        print(f"{volume} 册 · {len(subset)} 条 · {details}{suffix}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--level", type=str.upper, choices=["N2", "N1"], required=True)
    parser.add_argument("--kind", choices=["course", "vocab", "kanji"], default="course")
    parser.add_argument("--volumes", nargs="+")
    parser.add_argument("--format", choices=["summary", "tsv"], default="summary")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    entries = course(args.level)
    if args.kind == "course":
        if args.volumes:
            parser.error("--volumes 只用于词汇或汉字分册")
        if args.format == "summary":
            summarize_course(args.level, entries)
            return
        rows = [{"编号": row.key, "类型": row.kind, "课次": row.lesson or question_lessons(row, entries),
                 "目标或来源": course_target(row),
                 "样题补稿": "／".join(sample for sample, keys in SAMPLES.items() if row.key in keys) or "—",
                 "稿件": row.path.relative_to(STAGING).as_posix(), "行": row.line} for row in entries.values()]
    else:
        other = course("N1" if args.level == "N2" else "N2")
        rows = list(candidate_rows(args.level, args.kind, args.volumes, entries, other))
        if args.format == "summary":
            summarize_candidates(rows)
            return
    emit_tsv(rows)


if __name__ == "__main__":
    main()
