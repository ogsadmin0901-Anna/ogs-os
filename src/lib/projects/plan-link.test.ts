import test from "node:test";
import assert from "node:assert/strict";
import { exportFileName, googleSheetExportUrl } from "./plan-link";

const ID = "1uVK-nY9EEfhJLrQEFKTHmHK4IRAHJYXsDVNcHnn-bL8";

test("googleSheetExportUrl: link sửa / xem → link tải .xlsx cả file, bỏ gid", () => {
  const out = `https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`;
  assert.equal(googleSheetExportUrl(`https://docs.google.com/spreadsheets/d/${ID}/edit?gid=1232241276#gid=1232241276`), out);
  assert.equal(googleSheetExportUrl(`  https://docs.google.com/spreadsheets/d/${ID}/view  `), out);
  assert.equal(googleSheetExportUrl(`https://docs.google.com/spreadsheets/d/${ID}`), out);
});

test("googleSheetExportUrl: link xuất bản lên web → /pub?output=xlsx", () => {
  const pubId = "2PACX-1vQabcdefghijklmnopqrstuvwxyz0123456789";
  assert.equal(
    googleSheetExportUrl(`https://docs.google.com/spreadsheets/d/e/${pubId}/pubhtml`),
    `https://docs.google.com/spreadsheets/d/e/${pubId}/pub?output=xlsx`,
  );
});

test("googleSheetExportUrl: từ chối link không phải Google Sheets", () => {
  for (const bad of [
    "",
    "abc",
    `http://docs.google.com/spreadsheets/d/${ID}/edit`,
    `https://evil.com/spreadsheets/d/${ID}/edit`,
    `https://docs.google.com.evil.com/spreadsheets/d/${ID}/edit`,
    `https://user:pw@docs.google.com/spreadsheets/d/${ID}/edit`,
    `https://docs.google.com:8443/spreadsheets/d/${ID}/edit`,
    `https://docs.google.com/document/d/${ID}/edit`,
    "https://docs.google.com/spreadsheets/d/short/edit",
    "https://docs.google.com/spreadsheets/d/..%2F..%2Fx1234567890123456789/edit",
    `https://docs.google.com/spreadsheets/d/${ID}/edit?x=${"a".repeat(2100)}`,
  ]) {
    assert.equal(googleSheetExportUrl(bad), null, bad);
  }
});

test("exportFileName: ưu tiên filename*, luôn đuôi .xlsx", () => {
  assert.equal(exportFileName(`attachment; filename="Plan.xlsx"; filename*=UTF-8''K%E1%BA%BF%20ho%E1%BA%A1ch.xlsx`), "Kế hoạch.xlsx");
  assert.equal(exportFileName(`attachment; filename="Plan Q4.xlsx"`), "Plan Q4.xlsx");
  assert.equal(exportFileName("attachment; filename=Plan"), "Plan.xlsx");
  assert.equal(exportFileName(`attachment; filename*=UTF-8''%E0%A4%A`), "google-sheet.xlsx");
  assert.equal(exportFileName(null), "google-sheet.xlsx");
  assert.equal(exportFileName("attachment"), "google-sheet.xlsx");
});
