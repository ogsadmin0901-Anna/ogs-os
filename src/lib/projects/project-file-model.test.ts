import { test } from "node:test";
import assert from "node:assert/strict";
import { actionErrorMessage } from "@/lib/action-error";
import {
  FILE_LINK_INVALID,
  FILE_NAME_REQUIRED,
  FILE_NAME_TOO_LONG,
  FILE_NO_EDIT,
  assertCanManageProjectFiles,
  checkProjectFileInput,
  fileNameError,
  normalizeSheetUrl,
  sheetEmbedUrl,
  sheetOpenUrl,
} from "./project-file-model";

const ID = "1uVK-nY9EEfhJLrQEFKTHmHK4IRAHJYXsDVNcHnn-bL8";
const PUB = "2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789";

test("normalizeSheetUrl: link sửa / xem / không đuôi → /edit, bỏ phần thừa", () => {
  const out = `https://docs.google.com/spreadsheets/d/${ID}/edit`;
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`), out);
  assert.equal(normalizeSheetUrl(`  https://docs.google.com/spreadsheets/d/${ID}/view  `), out);
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}`), out);
});

test("normalizeSheetUrl: giữ gid (trên query hoặc sau #)", () => {
  const out = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=1232241276`;
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=1232241276#gid=1232241276`), out);
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=1232241276`), out);
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=1232241276`), out);
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`), `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`);
});

test("normalizeSheetUrl: gid không phải số → bỏ", () => {
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit#gid=abc"x`), `https://docs.google.com/spreadsheets/d/${ID}/edit`);
});

test("normalizeSheetUrl: bản xuất bản lên web → /pubhtml", () => {
  assert.equal(normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml`), `https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml`);
  assert.equal(
    normalizeSheetUrl(`https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml?gid=12&single=true`),
    `https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml?gid=12&single=true`,
  );
});

test("normalizeSheetUrl: từ chối Docs / Slides / link khác", () => {
  for (const bad of [
    "",
    "   ",
    "abc",
    `https://docs.google.com/document/d/${ID}/edit`,
    `https://docs.google.com/presentation/d/${ID}/edit`,
    `https://drive.google.com/file/d/${ID}/view`,
    `http://docs.google.com/spreadsheets/d/${ID}/edit`,
    `https://docs.google.com.evil.com/spreadsheets/d/${ID}/edit`,
    `https://user:pw@docs.google.com/spreadsheets/d/${ID}/edit`,
    `https://docs.google.com/spreadsheets/d/short/edit`,
    `javascript:alert(1)`,
    `https://docs.google.com/spreadsheets/d/${ID}/edit?x=${"a".repeat(2100)}`,
  ]) {
    assert.equal(normalizeSheetUrl(bad), null, bad.slice(0, 80));
  }
});

test("sheetEmbedUrl / sheetOpenUrl: giữ gid khi nhúng và khi mở tab mới", () => {
  const stored = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=77`;
  assert.equal(sheetEmbedUrl(stored), `https://docs.google.com/spreadsheets/d/${ID}/edit?gid=77#gid=77`);
  assert.equal(sheetOpenUrl(stored), stored);
  assert.equal(sheetEmbedUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit`), `https://docs.google.com/spreadsheets/d/${ID}/edit`);
});

test("sheetEmbedUrl: bản xuất bản → widget chỉ xem; link lạ → null", () => {
  assert.equal(
    sheetEmbedUrl(`https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml?gid=5&single=true`),
    `https://docs.google.com/spreadsheets/d/e/${PUB}/pubhtml?widget=true&headers=false&gid=5&single=true`,
  );
  assert.equal(sheetEmbedUrl("https://example.com"), null);
  assert.equal(sheetOpenUrl("https://example.com"), null);
});

test("fileNameError: trống / chỉ khoảng trắng / quá 120 ký tự", () => {
  assert.equal(fileNameError(""), FILE_NAME_REQUIRED);
  assert.equal(fileNameError("   "), FILE_NAME_REQUIRED);
  assert.equal(fileNameError("a".repeat(120)), null);
  assert.equal(fileNameError(`  ${"a".repeat(120)}  `), null);
  assert.equal(fileNameError("a".repeat(121)), FILE_NAME_TOO_LONG);
});

test("checkProjectFileInput: kiểm tên trước, rồi link; hợp lệ → tên đã cắt + link chuẩn", () => {
  assert.deepEqual(checkProjectFileInput({ name: " ", url: "abc" }), { ok: false, field: "name", message: FILE_NAME_REQUIRED });
  assert.deepEqual(checkProjectFileInput({ name: "Kế hoạch", url: `https://docs.google.com/document/d/${ID}/edit` }), {
    ok: false,
    field: "url",
    message: FILE_LINK_INVALID,
  });
  assert.deepEqual(checkProjectFileInput({ name: "  Kế hoạch Q4 ", url: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=3` }), {
    ok: true,
    name: "Kế hoạch Q4",
    url: `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=3`,
  });
});

test("assertCanManageProjectFiles: không sửa được dự án → báo đúng câu của spec", () => {
  assert.doesNotThrow(() => assertCanManageProjectFiles(true));
  assert.throws(
    () => assertCanManageProjectFiles(false),
    (err: unknown) => actionErrorMessage(err, "") === FILE_NO_EDIT,
  );
});
