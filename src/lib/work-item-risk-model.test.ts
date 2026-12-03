import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidRiskNote,
  RISK_NOTE_MAX,
  RISK_NOTE_NOT_FLAGGED,
  RISK_NOTE_REQUIRED,
  RISK_NOTE_TOO_LONG,
  riskFlagHistoryValue,
  riskFlagPatch,
  riskNoteLength,
  showsRiskFlag,
  usesRiskFlag,
  withRiskFlagChange,
} from "./work-item-risk-model";

test("usesRiskFlag: chỉ Story / User Story / Task (không phân biệt hoa thường)", () => {
  for (const name of ["Story", "story", "User Story", " Task ", "TASK"]) assert.equal(usesRiskFlag(name), true, name);
  for (const name of ["Epic", "Bug", "Deal", "Subtask", "Feature", "", null, undefined]) assert.equal(usesRiskFlag(name), false, String(name));
});

test("riskFlagHistoryValue: chữ dễ hiểu cho lịch sử việc", () => {
  assert.equal(riskFlagHistoryValue(true), "Có rủi ro");
  assert.equal(riskFlagHistoryValue(false), "Không cờ");
});

test("showsRiskFlag: chỉ hiện khi Story / Task đang có cờ; đổi sang Bug thì ẩn dù cờ còn", () => {
  assert.equal(showsRiskFlag("Task", true), true);
  assert.equal(showsRiskFlag("User Story", true), true);
  assert.equal(showsRiskFlag("Task", false), false);
  assert.equal(showsRiskFlag("Task", undefined), false);
  assert.equal(showsRiskFlag("Bug", true), false);
  assert.equal(showsRiskFlag(null, true), false);
});

test("riskNoteLength / isValidRiskNote: cắt khoảng trắng, 1–500 ký tự", () => {
  assert.equal(riskNoteLength("  abc  "), 3);
  assert.equal(riskNoteLength(null), 0);
  assert.equal(isValidRiskNote("   "), false);
  assert.equal(isValidRiskNote(""), false);
  assert.equal(isValidRiskNote("a"), true);
  assert.equal(isValidRiskNote("a".repeat(RISK_NOTE_MAX)), true);
  assert.equal(isValidRiskNote(` ${"a".repeat(RISK_NOTE_MAX)} `), true);
  assert.equal(isValidRiskNote("a".repeat(RISK_NOTE_MAX + 1)), false);
});

test("riskFlagPatch: không đụng cờ → null", () => {
  assert.deepEqual(riskFlagPatch({ atRisk: true }, {}), { ok: true, data: null });
});

test("riskFlagPatch: gắn cờ bắt buộc mô tả, cắt khoảng trắng", () => {
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { atRisk: true, riskNote: "  Chờ đối tác  " }), {
    ok: true, data: { atRisk: true, riskNote: "Chờ đối tác" },
  });
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { atRisk: true }), { ok: false, error: RISK_NOTE_REQUIRED });
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { atRisk: true, riskNote: " \n\t " }), { ok: false, error: RISK_NOTE_REQUIRED });
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { atRisk: true, riskNote: null }), { ok: false, error: RISK_NOTE_REQUIRED });
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { atRisk: true, riskNote: "a".repeat(RISK_NOTE_MAX + 1) }), { ok: false, error: RISK_NOTE_TOO_LONG });
});

test("riskFlagPatch: gỡ cờ luôn xoá mô tả (kể cả gửi kèm mô tả)", () => {
  assert.deepEqual(riskFlagPatch({ atRisk: true }, { atRisk: false }), { ok: true, data: { atRisk: false, riskNote: null } });
  assert.deepEqual(riskFlagPatch({ atRisk: true }, { atRisk: false, riskNote: "x" }), { ok: true, data: { atRisk: false, riskNote: null } });
});

test("riskFlagPatch: sửa mô tả chỉ khi việc đang có cờ", () => {
  assert.deepEqual(riskFlagPatch({ atRisk: true }, { riskNote: "Mới" }), { ok: true, data: { atRisk: true, riskNote: "Mới" } });
  assert.deepEqual(riskFlagPatch({ atRisk: true }, { riskNote: "  " }), { ok: false, error: RISK_NOTE_REQUIRED });
  assert.deepEqual(riskFlagPatch({ atRisk: false }, { riskNote: "Mới" }), { ok: false, error: RISK_NOTE_NOT_FLAGGED });
});

test("withRiskFlagChange: gắn cờ chỉ vá dòng việc khớp id, không vá subtask trùng id", () => {
  const rows = [
    { kind: "item", id: "a", atRisk: false, riskNote: null, title: "A" },
    { kind: "subtask", id: "a", title: "Sub có id trùng" },
    { kind: "item", id: "b", atRisk: false, riskNote: null, title: "B" },
  ];
  const next = withRiskFlagChange(rows, { workItemId: "a", atRisk: true, riskNote: "Chờ đối tác" });
  assert.deepEqual(next[0], { kind: "item", id: "a", atRisk: true, riskNote: "Chờ đối tác", title: "A" });
  assert.equal(next[1], rows[1]);
  assert.equal(next[2], rows[2]);
});

test("withRiskFlagChange: gỡ cờ thì mô tả về null; dòng không có kind vẫn được vá", () => {
  const rows = [{ id: "a", atRisk: true, riskNote: "Cũ" }];
  assert.deepEqual(withRiskFlagChange(rows, { workItemId: "a", atRisk: false, riskNote: "Cũ" }), [{ id: "a", atRisk: false, riskNote: null }]);
});

test("withRiskFlagChange: không dòng nào khớp → trả lại đúng mảng cũ", () => {
  const rows = [{ kind: "item", id: "a" }];
  assert.equal(withRiskFlagChange(rows, { workItemId: "x", atRisk: true, riskNote: "R" }), rows);
  const empty: { id: string }[] = [];
  assert.equal(withRiskFlagChange(empty, { workItemId: "x", atRisk: true, riskNote: "R" }), empty);
});
