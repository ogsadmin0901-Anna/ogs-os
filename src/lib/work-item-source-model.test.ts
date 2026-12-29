import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { creationSourceText, creatorIdOf, isConnectorCreateLog, resolveCreationSource, type CreationSourceInput } from "./work-item-source-model";

const NEW = new Date("2026-12-20T03:00:00Z");
const OLD = new Date("2026-11-01T03:00:00Z");
const base: CreationSourceInput = { createdAt: NEW, creator: { name: "Thiên An", isBot: false }, createdVia: null, legacyConnectorCreate: false };

test("OGS-348 AC1: người tạo = người báo cáo ban đầu (dò lịch sử sửa người báo cáo), chưa đổi → người báo cáo hiện tại", () => {
  assert.equal(creatorIdOf("u-now", null), "u-now");
  assert.equal(creatorIdOf("u-now", { oldValue: "u-first" }), "u-first");
  assert.equal(creatorIdOf("u-now", { oldValue: null }), null);
  assert.equal(creatorIdOf(null, null), null);
  assert.deepEqual(resolveCreationSource(base), { kind: "person", name: "Thiên An" });
});

test("OGS-348 AC2: tạo qua kết nối biết ứng dụng → Claude / ChatGPT", () => {
  assert.deepEqual(resolveCreationSource({ ...base, createdVia: "Claude" }), { kind: "connector", app: "Claude" });
  assert.deepEqual(resolveCreationSource({ ...base, createdVia: "ChatGPT", legacyConnectorCreate: true }), { kind: "connector", app: "ChatGPT" });
});

test("OGS-348 AC3: kết nối không nhận ra ứng dụng / việc cũ chỉ có dòng 'thao tác qua … · Tạo việc' → Kết nối AI", () => {
  assert.deepEqual(resolveCreationSource({ ...base, createdVia: "Kết nối AI" }), { kind: "connector", app: null });
  assert.deepEqual(resolveCreationSource({ ...base, createdVia: "Gemini" }), { kind: "connector", app: null });
  assert.deepEqual(resolveCreationSource({ ...base, legacyConnectorCreate: true }), { kind: "connector", app: null });
  assert.equal(isConnectorCreateLog("Tạo việc"), true);
  assert.equal(isConnectorCreateLog("Tạo Epic cho dự án Ogs"), true);
  assert.equal(isConnectorCreateLog("Tạo deal"), true);
  assert.equal(isConnectorCreateLog("Sửa trạng thái"), false);
  assert.equal(isConnectorCreateLog("Tạonhầm"), false);
  assert.equal(isConnectorCreateLog(null), false);
});

test("OGS-348 AC4: người tạo là bot → tên Agent (đứng trước luật kết nối)", () => {
  assert.deepEqual(resolveCreationSource({ ...base, creator: { name: "Agent PO", isBot: true } }), { kind: "agent", name: "Agent PO" });
  assert.deepEqual(resolveCreationSource({ ...base, creator: { name: "Agent Dev", isBot: true }, createdVia: "Claude" }), { kind: "agent", name: "Agent Dev" });
});

test("OGS-348 mục 5.5: không rõ người tạo / việc tạo trước khi có lịch sử người báo cáo → trống", () => {
  assert.equal(resolveCreationSource({ ...base, creator: null }), null);
  assert.equal(resolveCreationSource({ ...base, createdAt: OLD }), null);
  // Dấu vết kết nối vẫn là dữ liệu thật → vẫn hiện.
  assert.deepEqual(resolveCreationSource({ ...base, createdAt: OLD, legacyConnectorCreate: true }), { kind: "connector", app: null });
});

test("OGS-348: chữ hiện — Claude / ChatGPT giữ nguyên, không rõ ứng dụng → chữ 'Kết nối AI' theo ngôn ngữ", () => {
  assert.equal(creationSourceText({ kind: "connector", app: "ChatGPT" }, "Kết nối AI"), "ChatGPT");
  assert.equal(creationSourceText({ kind: "connector", app: null }, "AI connection"), "AI connection");
  assert.equal(creationSourceText({ kind: "agent", name: "Agent PO" }, "x"), "Agent PO");
  assert.equal(creationSourceText({ kind: "person", name: "Anna" }, "x"), "Anna");
});

test("OGS-348: chữ VI / EN của dòng Nguồn tạo có đủ ở cả 2 màn chi tiết + lịch sử", () => {
  for (const lang of ["vi", "en"] as const) {
    const m = JSON.parse(readFileSync(join(__dirname, "..", "..", "messages", `${lang}.json`), "utf8")).components;
    for (const v of [
      m.spaces.workItemDetailPanel.createdVia,
      m.spaces.workItemDetailPanel.aiConnection,
      m.spaces.workItemHistory.field.createdVia,
      m.myWorkItem.more.nguonTao,
      m.myWorkItem.more.ketNoiAi,
      m.myWorkItem.more.truongNguonTao,
    ]) {
      assert.ok(typeof v === "string" && v.trim(), `${lang}: thiếu chữ`);
    }
  }
});
