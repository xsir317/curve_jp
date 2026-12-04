import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { readFullN3Sources, readN3Sources, readN3Words } from "../tools/n3-course-sources.ts";

const vocabularyIndex = "docs/content-staging/n3/vocabulary.md";
const ninthVocabularyVolume = "docs/content-staging/n3/draft/expansion/09-m01.md";
const fullVocabulary = "docs/content-staging/n3/draft/expansion/full/13-vocabulary.md";
const firstKanjiVolume = "docs/content-staging/n3/draft/expansion/full/kanji-01.md";

test("N3 full sources resolve every reference word and reviewed kanji with row provenance", () => {
  const sources = readFullN3Sources();
  const base = readN3Words(sources.vocabulary);
  assert.equal(sources.vocabulary, readN3Sources().vocabulary);
  assert.equal(base.length, 196);
  assert.equal(sources.additionalWords.length, 1473);
  assert.equal(new Set([...base, ...sources.additionalWords].map((word) => word.owner)).size, 1669);
  const samasu = sources.additionalWords.find((word) => word.owner === "cc270e7f06");
  assert.ok(samasu);
  assert.equal(samasu.source.firstRound, "已修订");
  assert.equal(samasu.collocation, "目を覚ます");
  assert.match(samasu.meaning, /使人从睡眠中恢复清醒。.*「目を覚ます」表示自己醒来/u);
  assert.match(samasu.examples[0].text, /子供は目を覚ましました/u);
  assert.equal(sources.additionalWords.find((word) => word.title === "夜明け")?.examples.length, 0);
  assert.equal(sources.additionalWords.find((word) => word.title === "徹夜")?.importance, "low");
  const trainPass = sources.additionalWords.find((word) => word.owner === "dad6329f85");
  assert.ok(trainPass);
  assert.equal(trainPass.zhRelation, "同形异义");
  assert.match(trainPass.zhTrap ?? "", /定期券/u);
  const wordLine = readFileSync(trainPass.source.source, "utf8").split(/\r?\n/u)[trainPass.source.line - 1];
  assert.match(wordLine, /dad6329f85/u);

  assert.equal(sources.kanji.length, 387);
  assert.equal(new Set(sources.kanji.map((row) => row.glyph)).size, 387);
  const department = sources.kanji.find((row) => row.glyph === "部");
  assert.deepEqual(department?.example, { form: "全部", reading: "ぜんぶ", source: "N5 词汇 `w.全部.1`" });
  assert.equal(department?.kind, "on");
  assert.equal(department?.n5PointId, "kr.部.ぶ");
  assert.equal(department?.source.source, firstKanjiVolume);
  assert.equal(department?.source.firstRound, "正确");
  assert.ok(sources.sourcePaths.includes(vocabularyIndex));
  assert.ok(sources.sourcePaths.includes(fullVocabulary));
  assert.ok(sources.sourcePaths.includes(firstKanjiVolume));
  assert.equal(new Set(sources.sourcePaths).size, sources.sourcePaths.length);
});

test("N3 full sources reject unapproved rows, incomplete coverage, and invalid N5 links", () => {
  const root = mkdtempSync(join(tmpdir(), "curve-n3-full-sources-"));
  try {
    for (const path of readFullN3Sources().sourcePaths) {
      const copy = join(root, path);
      mkdirSync(dirname(copy), { recursive: true });
      copyFileSync(path, copy);
    }
    const ninthPath = join(root, ninthVocabularyVolume);
    const ninth = readFileSync(ninthPath, "utf8");
    writeFileSync(ninthPath, ninth.replace("| 已修订 |", "| 待复核 |"));
    assert.throws(() => readFullN3Sources(root), /09-m01\.md 第 \d+ 行.*待复核/u);
    writeFileSync(ninthPath, ninth);

    const wordPath = join(root, fullVocabulary);
    const words = readFileSync(wordPath, "utf8");
    writeFileSync(wordPath, words.replace("| 正确 |", "| 待复核 |"));
    assert.throws(() => readFullN3Sources(root), /13-vocabulary\.md 第 \d+ 行.*复核/u);
    writeFileSync(wordPath, words.replace(/^\| `c3b1f16454`[^\r\n]*\r?\n/mu, ""));
    assert.throws(() => readFullN3Sources(root), /c3b1f16454/u);
    writeFileSync(wordPath, words.replace("`c3b1f16454`", "`0cb7e80d4c`"));
    assert.throws(() => readFullN3Sources(root), /0cb7e80d4c/u);
    writeFileSync(wordPath, words.replace("| 愛 | あい | 名词 | 常规 |", "| 愛 | あい | 名词 | 低 |"));
    assert.throws(() => readFullN3Sources(root), /c3b1f16454.*优先级/u);
    writeFileSync(wordPath, words);

    const kanjiPath = join(root, firstKanjiVolume);
    const kanji = readFileSync(kanjiPath, "utf8");
    writeFileSync(kanjiPath, kanji.replace("`kr.部.ぶ`", "`kr.一.いち`"));
    assert.throws(() => readFullN3Sources(root), /kr\.一\.いち/u);
    writeFileSync(kanjiPath, kanji.replace(/^\| 政[^\r\n]*\r?\n/mu, ""));
    assert.throws(() => readFullN3Sources(root), /政/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
