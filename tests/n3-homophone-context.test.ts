import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { reviewedQuestions } from "../tools/reviewed-questions.ts";
import { buildFullN3Content, readFullN3Sources } from "../tools/build-n3-course.ts";

test("N3 meaning questions from each reviewed homophone group give distinct contexts with kana targets", () => {
  const review = readFileSync(new URL("../docs/reviews/2026-12-05-n3-r2-question-review.md", import.meta.url), "utf8");
  const byReading = new Map<string, string[]>();
  for (const line of review.split(/\r?\n/u)) {
    const [, , , rawId, rawDimension, rawPrompt] = line.split("|");
    const oldPrompt = rawPrompt?.trim().match(/^「(.+)」在本课学的是哪一个意思？$/u);
    if (rawDimension?.trim() !== "知义" || !oldPrompt) continue;
    const reading = oldPrompt[1];
    const ids = byReading.get(reading) ?? [];
    ids.push(rawId.trim());
    byReading.set(reading, ids);
  }
  const homophones = [...byReading].filter(([, ids]) => ids.length > 1);
  assert.equal(homophones.length, 61);
  assert.equal(homophones.flatMap(([, ids]) => ids).length, 132);

  const { course } = buildFullN3Content(readFullN3Sources());
  const questions = course.modules.flatMap((module) => module.lessons.flatMap((lesson) => lesson.questions));
  const promptsById = new Map(questions.map(({ id, prompt }) => [id, prompt]));
  const updated = new Set<string>();
  for (const [reading, ids] of homophones) {
    const groupContexts = new Set<string>();
    for (const id of ids) {
      const prompt = promptsById.get(id);
      assert.ok(prompt, `${id} still exists`);
      const revised = reviewedQuestions.get(id);
      if (revised) {
        updated.add(id);
        assert.equal(prompt, revised.prompt);
        const example = /^「([^」]+)」/u.exec(prompt)?.[1];
        assert.ok(example && example.includes(reading) && example.length > reading.length, id);
        assert.ok(!groupContexts.has(example), id);
        groupContexts.add(example);
        continue;
      }
      const [context, instruction, extra] = prompt.split("\n");
      const target = `【${reading}】`;
      assert.equal(instruction, `文中的${target}是什么意思？`, id);
      assert.equal(extra, undefined, id);
      assert.match(context, /^[\p{Script=Hiragana}\p{Script=Katakana}ー・、。！？「」【】]+$/u, `${id} uses continuous Japanese writing`);
      assert.equal(context.match(/【[^】]+】/gu)?.join(""), target, `${id} marks only the tested reading`);
      assert.match(context.replace(target, ""), /[\p{Script=Hiragana}\p{Script=Katakana}]/u, id);
      assert.ok(!groupContexts.has(context), `${id} distinguishes ${reading} from the other meanings`);
      groupContexts.add(context);
    }
  }
  assert.equal(updated.size, 8);
  assert.deepEqual(
    questions.filter(({ id, prompt }) => updated.has(id) || prompt.includes("\n文中的【")).map(({ id }) => id).sort(),
    homophones.flatMap(([, ids]) => ids).sort(),
  );
});
