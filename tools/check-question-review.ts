import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { N5StudyUnit } from "../src/content/n5-study-curriculum.ts";
import { productionCue } from "../src/content/n5-production-cues.ts";

function rows(name: string) {
  return readFileSync(`docs/reviews/2026-12-19-final-drafts/${name}.md`, "utf8")
    .split(/\r?\n/u).filter(line => /^\| [A-J]\d+ \|/u.test(line))
    .map(line => line.split("|").slice(1, -1).map(cell => cell.trim()));
}

export function checkQuestionReview(units?: N5StudyUnit[]) {
  const blind = rows("blind");
  const answers = rows("answers");
  const catalog = new Map(units?.map(unit => [unit.id, unit]));
  const ids = new Set<string>();
  const counts = new Map<string, number>();
  assert.equal(blind.length, answers.length);
  for (const [index, [code, id, target, answer]] of answers.entries()) {
    const [serial, prompt] = blind[index];
    const group = code[0];
    const ordinal = (counts.get(group) ?? 0) + 1;
    assert.equal(serial, code);
    assert.equal(Number(code.slice(1)), ordinal, code);
    counts.set(group, ordinal);
    assert.ok(prompt && id && answer && !ids.has(id), code);
    ids.add(id);
    if ("CDEGH".includes(group)) {
      const options = prompt.slice(prompt.lastIndexOf("　") + 1).split("／");
      assert.equal(options.length, group === "E" || code === "C007" ? 3 : 4, code);
      assert.equal(new Set(options).size, options.length, code);
      assert.ok(options.includes(answer), code);
    }
    if (group === "I") assert.match(answer, /^[ぁ-ゖー]+$/u, code);
    if (group !== "B" && group !== "J") continue;
    const [unitId, dimension = "产出"] = id.split(" / ");
    if (group === "B") {
      const cue = productionCue(unitId, target);
      assert.notEqual(cue, target, code);
      assert.ok(prompt.includes(`「${cue}」`), code);
      assert.ok(answer.split("／").every(form => !cue.includes(form)), code);
    }
    if (!units) continue;
    const unit = catalog.get(unitId);
    assert.ok(unit, id);
    if (group === "B") assert.equal(unit.meaning, target, id);
    const question = unit.questions.find(item => item.dimension === dimension);
    assert.equal(question?.prompt, prompt, code);
    assert.deepEqual(question?.accepted, answer.split("／"), code);
  }
  assert.deepEqual(Object.fromEntries(counts),
    { A: 12, B: 105, C: 283, D: 42, E: 5, F: 156, G: 71, H: 36, I: 21, J: 126 });
  return answers.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`送审稿结构及产出提示检查通过，共 ${checkQuestionReview()} 条。`);
}
