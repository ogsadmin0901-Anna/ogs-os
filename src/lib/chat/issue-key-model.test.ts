// node:test — chạy: npx tsx --test src/lib/chat/issue-key-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { issueOpenHref, parseIssueCode, splitCodeSegments, splitIssueKeys } from "@/lib/chat/issue-key-model";

const KEYS = new Set(["OGS", "EXC", "A1"]);
const codes = (text: string) => splitIssueKeys(text, KEYS).flatMap((p) => (p.kind === "issue" ? [[p.text, p.code]] : []));

test("parseIssueCode: bỏ số 0 đứng đầu, TASK đệm 4 số", () => {
  assert.deepEqual(parseIssueCode("OGS-73"), { kind: "space", code: "OGS-73", key: "OGS", number: 73 });
  assert.deepEqual(parseIssueCode("OGS-0073"), { kind: "space", code: "OGS-73", key: "OGS", number: 73 });
  assert.deepEqual(parseIssueCode("TASK-0042"), { kind: "task", code: "TASK-0042", number: 42 });
  assert.deepEqual(parseIssueCode("TASK-42"), { kind: "task", code: "TASK-0042", number: 42 });
  assert.deepEqual(parseIssueCode("TASK-12345"), { kind: "task", code: "TASK-12345", number: 12345 });
  assert.equal(parseIssueCode("ogs-73"), null);
  assert.equal(parseIssueCode("OGS-0"), null);
  assert.equal(parseIssueCode("OGS 73"), null);
  assert.equal(parseIssueCode(""), null);
});

test("splitIssueKeys: chỉ mã space có thật + TASK, chữ hoa, có ranh giới từ", () => {
  assert.deepEqual(splitIssueKeys("xem OGS-73 nhé", KEYS), [
    { kind: "text", text: "xem " },
    { kind: "issue", text: "OGS-73", code: "OGS-73" },
    { kind: "text", text: " nhé" },
  ]);
  assert.deepEqual(codes("OGS-0073, EXC-1561 và TASK-0042."), [
    ["OGS-0073", "OGS-73"],
    ["EXC-1561", "EXC-1561"],
    ["TASK-0042", "TASK-0042"],
  ]);
  assert.deepEqual(codes("(OGS-73)"), [["OGS-73", "OGS-73"]]);
  // Mã space không có thật / chữ thường / dính chữ / số 0 → không nhận.
  assert.deepEqual(codes("ABC-12 ogs-73 xOGS-73 OGS-73x OGS-0 Ogs-7 Đ-1"), []);
  assert.deepEqual(codes("OGS-73-2 X-OGS-73 OGS-73_1"), []);
  assert.deepEqual(codes("A1-5"), [["A1-5", "A1-5"]]);
  // Chữ có dấu kề bên cũng là chữ (không nhận "ĐOGS-1").
  assert.deepEqual(codes("ĐOGS-1"), []);
  assert.deepEqual(splitIssueKeys("không có mã", KEYS), [{ kind: "text", text: "không có mã" }]);
  assert.deepEqual(splitIssueKeys("", KEYS), [{ kind: "text", text: "" }]);
});

test("splitCodeSegments: tách `…` và ```…``` (không nhận mã việc trong khối code)", () => {
  assert.deepEqual(splitCodeSegments("a `OGS-1` b ```\nOGS-2\n``` c"), [
    { text: "a ", code: false },
    { text: "`OGS-1`", code: true },
    { text: " b ", code: false },
    { text: "```\nOGS-2\n```", code: true },
    { text: " c", code: false },
  ]);
  assert.deepEqual(splitCodeSegments("không có code"), [{ text: "không có code", code: false }]);
  // Dấu ` lẻ → không phải code.
  assert.deepEqual(splitCodeSegments("a ` OGS-1"), [{ text: "a ` OGS-1", code: false }]);
});

test("issueOpenHref", () => {
  assert.equal(issueOpenHref("OGS-73"), "/chat/item/OGS-73");
});
