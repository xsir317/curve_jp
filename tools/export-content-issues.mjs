import { DatabaseSync } from "node:sqlite";

const sources = {
  starter: {
    table: "content_issue_reports",
    fields: "lesson_version AS stepVersion, step, target_ids_json AS targetIdsJson",
  },
  formal: {
    table: "formal_content_issue_reports",
    fields: "level, content_version AS contentVersion, card_id AS cardId, question_id AS questionId",
  },
};

function readIssues(file, cursor) {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    database.exec("BEGIN");
    const reports = [];
    const next = {};
    for (const [source, { table, fields }] of Object.entries(sources)) {
      const anchor = cursor[source];
      if (anchor !== null) {
        if (!anchor || !Number.isSafeInteger(anchor.id) || anchor.id <= 0 || typeof anchor.reportedAt !== "string") {
          throw new Error(`${source} 游标格式无效。`);
        }
        const row = database.prepare(`SELECT reported_at FROM ${table} WHERE id = ?`).get(anchor.id);
        if (row?.reported_at !== anchor.reportedAt) throw new Error(`${source} 游标失效，请核对台账和数据库后重新对账。`);
      }
      const hasContext = database.prepare(`PRAGMA table_info(${table})`).all().some(({ name }) => name === "context_json");
      const rows = database.prepare(`
        SELECT id, reported_at AS reportedAt, lesson_id AS lessonId, kind, note, ${fields},
          ${hasContext ? "context_json" : "NULL"} AS contextJson
        FROM ${table} WHERE id > ? ORDER BY id
      `).all(anchor?.id ?? 0);
      next[source] = anchor;
      for (const { id, reportedAt, targetIdsJson, contextJson, ...report } of rows) {
        reports.push({ reference: `${source}:${id}`, reportedAt, ...report,
          ...(contextJson !== null && { context: JSON.parse(contextJson) }),
          ...(targetIdsJson !== undefined && { targetIds: JSON.parse(targetIdsJson) }) });
        next[source] = { id, reportedAt };
      }
    }
    database.exec("COMMIT");
    return { cursor: next, reports };
  } finally {
    database.close();
  }
}

try {
  const [file, encodedCursor, ...extra] = process.argv.slice(2);
  if (!file || !encodedCursor || extra.length) throw new Error("需要学员库路径和 Base64 编码的游标 JSON。");
  const cursor = JSON.parse(Buffer.from(encodedCursor, "base64").toString("utf8"));
  console.log(JSON.stringify(readIssues(file, cursor)));
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
