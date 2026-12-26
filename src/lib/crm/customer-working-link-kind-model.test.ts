import { test } from "node:test";
import assert from "node:assert/strict";
import { WORKING_LINK_LABEL_MAX, shortenText, workingLinkKind } from "./customer-working-link-kind-model";

// OGS-285 AC5 — nhận loại link từ URL: Slides, Sheet, Docs, Drive, PDF, tên miền, URL lỗi.

test("Google Slides → Slides (kể cả có /u/0/ hay /a/<tên miền>/ và tham số)", () => {
  const long =
    "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg/edit?slide=id.g2f1a2b3c4d5_0_0#slide=id.g2f1a2b3c4d5_0_0";
  assert.deepEqual(workingLinkKind(long), { kind: "slides", label: "Slides" });
  assert.equal(workingLinkKind("https://docs.google.com/u/0/presentation/d/abc/edit").kind, "slides");
  assert.equal(workingLinkKind("https://docs.google.com/a/ogs.vn/presentation/d/abc").kind, "slides");
  assert.equal(workingLinkKind("HTTPS://DOCS.GOOGLE.COM/presentation/d/abc").kind, "slides");
});

test("Google Sheet / Docs", () => {
  assert.deepEqual(workingLinkKind("https://docs.google.com/spreadsheets/d/abc/edit#gid=0"), { kind: "sheet", label: "Sheet" });
  assert.deepEqual(workingLinkKind("https://docs.google.com/document/d/abc/edit"), { kind: "docs", label: "Docs" });
});

test("Google Drive → Drive (cả /file/d/… của file Slides)", () => {
  assert.deepEqual(workingLinkKind("https://drive.google.com/drive/folders/1xyz"), { kind: "drive", label: "Drive" });
  assert.equal(workingLinkKind("https://drive.google.com/file/d/1xyz/view?usp=sharing").label, "Drive");
});

test("đuôi .pdf → PDF (không phân biệt hoa thường, bỏ qua tham số)", () => {
  assert.deepEqual(workingLinkKind("https://example.com/files/bao-gia.pdf"), { kind: "pdf", label: "PDF" });
  assert.equal(workingLinkKind("https://cdn.ogs.vn/a/B%C3%A1o%20gi%C3%A1.PDF?v=2#page=3").kind, "pdf");
});

test("link khác → tên miền (bỏ www.); trang Google khác (Forms) → docs.google.com", () => {
  assert.deepEqual(workingLinkKind("https://www.notion.so/ogs/Plan-123"), { kind: "domain", label: "notion.so" });
  assert.deepEqual(workingLinkKind("http://figma.com/file/abc"), { kind: "domain", label: "figma.com" });
  assert.deepEqual(workingLinkKind("https://docs.google.com/forms/d/abc/viewform"), { kind: "domain", label: "docs.google.com" });
});

test("URL lỗi → nguyên chuỗi rút gọn, không ném lỗi", () => {
  assert.deepEqual(workingLinkKind("drive nội bộ"), { kind: "invalid", label: "drive nội bộ" });
  assert.deepEqual(workingLinkKind(""), { kind: "invalid", label: "" });
  assert.equal(workingLinkKind("ftp://files.ogs.vn/a.pdf").kind, "invalid");
  const bad = "www.rat-dai-khong-co-giao-thuc.example.com/thu-muc/con/tai-lieu";
  const r = workingLinkKind(bad);
  assert.equal(r.kind, "invalid");
  assert.equal(r.label.length, WORKING_LINK_LABEL_MAX);
  assert.ok(r.label.endsWith("…"));
  assert.ok(bad.startsWith(r.label.slice(0, -1)));
  assert.doesNotThrow(() => workingLinkKind(undefined as unknown as string));
});

test("shortenText giữ chuỗi ngắn, cắt chuỗi dài", () => {
  assert.equal(shortenText("abc", 5), "abc");
  assert.equal(shortenText("abcdefgh", 5), "abcd…");
});
