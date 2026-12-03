// node:test — chạy: node --import tsx --test src/lib/agent/role-prompt-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PROMPT_MAX,
  PROMPT_NOTE_MAX,
  activePromptOf,
  isPromptEditable,
  promptVersionLabel,
  numberVersions,
  parsePromptRole,
  planPromptSave,
  promptApiPayload,
  restoreNote,
  samePrompt,
  validatePromptInput,
} from "./role-prompt-model";

const at = (min: number) => new Date(Date.UTC(2026, 10, 18, 0, min));

test("vai: chuẩn hoá (pm → po), vai lạ → null", () => {
  assert.equal(parsePromptRole("dev"), "dev");
  assert.equal(parsePromptRole(" PM "), "po");
  assert.equal(parsePromptRole("ketoan"), "ketoan");
  assert.equal(parsePromptRole("hacker"), null);
  assert.equal(parsePromptRole(""), null);
  assert.equal(parsePromptRole(null), null);
});

test("nội dung: bỏ khoảng trắng cuối, CRLF → LF; trống / quá dài → lỗi; ghi chú tuỳ chọn ≤ 500", () => {
  const ok = validatePromptInput({ contentMd: "# Dev\r\nLàm việc  \r\n\r\n", note: "  sửa luật  " });
  assert.deepEqual(ok, { ok: true, value: { contentMd: "# Dev\nLàm việc", note: "sửa luật" } });
  assert.deepEqual(validatePromptInput({ contentMd: "x", note: "   " }), { ok: true, value: { contentMd: "x", note: null } });
  assert.equal(validatePromptInput({ contentMd: "   \n ", note: null }).ok, false);
  assert.equal(validatePromptInput({ contentMd: "a".repeat(PROMPT_MAX + 1), note: null }).ok, false);
  assert.equal(validatePromptInput({ contentMd: "a".repeat(PROMPT_MAX), note: null }).ok, true);
  assert.equal(validatePromptInput({ contentMd: "x", note: "n".repeat(PROMPT_NOTE_MAX + 1) }).ok, false);
  assert.equal(validatePromptInput({ contentMd: 3, note: null }).ok, false);
  assert.equal(validatePromptInput({ contentMd: "x", note: 3 }).ok, false);
});

test("so nội dung: bỏ qua khác biệt xuống dòng / khoảng trắng cuối", () => {
  assert.equal(samePrompt("a\r\nb  \n", "a\nb"), true);
  assert.equal(samePrompt("a\nb", "a\nc"), false);
});

test("bản đang dùng: bản active mới nhất; không có → null (bộ chạy dùng file gốc)", () => {
  const rows = [
    { id: "a", active: false, createdAt: at(1) },
    { id: "b", active: true, createdAt: at(2) },
    { id: "c", active: true, createdAt: at(3) },
  ];
  assert.equal(activePromptOf(rows)?.id, "c");
  assert.equal(activePromptOf([{ id: "a", active: false, createdAt: at(1) }]), null);
  assert.equal(activePromptOf([]), null);
});

test("số thứ tự bản: theo lúc tạo, bản đầu = 1", () => {
  const map = numberVersions([
    { id: "b", createdAt: at(5) },
    { id: "a", createdAt: at(1) },
    { id: "c", createdAt: at(9) },
  ]);
  assert.deepEqual([...map.entries()], [
    ["a", 1],
    ["b", 2],
    ["c", 3],
  ]);
});

test("lưu: trùng bản đang dùng → không tạo bản mới; khác (hoặc đang dùng file gốc) → tạo bản mới active", () => {
  assert.deepEqual(planPromptSave({ contentMd: "x\n" }, "x"), { kind: "unchanged" });
  assert.deepEqual(planPromptSave({ contentMd: "x" }, "y"), { kind: "create" });
  assert.deepEqual(planPromptSave(null, "x"), { kind: "create" });
});

test("khôi phục: ghi chú nói rõ khôi phục bản số mấy", () => {
  assert.equal(restoreNote(3, null), "Khôi phục bản #3");
  assert.equal(restoreNote(2, "sửa luật gộp"), "Khôi phục bản #2 (sửa luật gộp)");
});

test("API bộ chạy: bản đang dùng → { version, contentMd }; không có → null", () => {
  assert.deepEqual(promptApiPayload({ id: "v1", contentMd: "# po" }), { version: "v1", contentMd: "# po" });
  assert.equal(promptApiPayload(null), null);
});

test("vai sửa được trên OS: trừ CSKH / Kế toán (bộ chạy tự dựng prompt)", () => {
  assert.equal(isPromptEditable("dev"), true);
  assert.equal(isPromptEditable("po"), true);
  assert.equal(isPromptEditable("cskh"), false);
  assert.equal(isPromptEditable("ketoan"), false);
});

test("nhãn bản đang dùng của bản chạy: file gốc / bản OS #n", () => {
  const numbers = new Map([["v1", 1], ["v2", 2]]);
  assert.equal(promptVersionLabel(null, numbers), "File gốc");
  assert.equal(promptVersionLabel("v2", numbers), "Bản OS #2");
  assert.equal(promptVersionLabel("zzzzzzzzzzzz", numbers), "Bản OS zzzzzzzz");
});
