// node:test — chạy: npx tsx --test src/lib/editor-upload-model.test.ts (OGS-296)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_CANVAS_PIXELS,
  editorFileProblem,
  fitWithinPixels,
  isHeicFile,
  jpegNameFor,
  nameWithExtension,
  prepareEditorFile,
  type HeicConverter,
} from "./editor-upload-model";

const MB = 1024 * 1024;

function fakeFile(name: string, size: number, type: string): File {
  return new File([new Uint8Array(size)], name, { type });
}

const neverCalled: HeicConverter = async () => {
  throw new Error("không được gọi đổi HEIC");
};

test("nameWithExtension: ảnh Android không đuôi → thêm đuôi theo MIME; tên đã đúng đuôi giữ nguyên", () => {
  assert.equal(nameWithExtension("1000012345", "image/jpeg"), "1000012345.jpg");
  assert.equal(nameWithExtension("1000012345", "image/png"), "1000012345.png");
  assert.equal(nameWithExtension("", "image/webp"), "image.webp");
  assert.equal(nameWithExtension("anh.tmp", "image/jpeg"), "anh.tmp.jpg");
  assert.equal(nameWithExtension("IMG_0001.JPG", "image/jpeg"), "IMG_0001.JPG");
  assert.equal(nameWithExtension("IMG_0001.HEIC", ""), "IMG_0001.HEIC");
  assert.equal(nameWithExtension("bao-cao.pdf", "application/pdf"), "bao-cao.pdf");
  // MIME lạ / không có → để nguyên, bước kiểm báo sai loại.
  assert.equal(nameWithExtension("script", "text/html"), "script");
  assert.equal(nameWithExtension("abc", ""), "abc");
});

test("isHeicFile: nhận theo đuôi hoặc MIME", () => {
  assert.equal(isHeicFile({ name: "IMG_1.HEIC", type: "" }), true);
  assert.equal(isHeicFile({ name: "IMG_1.heif", type: "" }), true);
  assert.equal(isHeicFile({ name: "IMG_1", type: "image/heic" }), true);
  assert.equal(isHeicFile({ name: "IMG_1", type: "image/heif-sequence" }), true);
  assert.equal(isHeicFile({ name: "IMG_1.jpg", type: "image/jpeg" }), false);
});

test("jpegNameFor: đổi đuôi sang .jpg", () => {
  assert.equal(jpegNameFor("IMG_0001.HEIC"), "IMG_0001.jpg");
  assert.equal(jpegNameFor("anh"), "anh.jpg");
  assert.equal(jpegNameFor(".heic"), ".heic.jpg");
});

test("fitWithinPixels: ảnh 12MP giữ nguyên, ảnh 48MP thu vừa giới hạn canvas Safari, giữ tỉ lệ", () => {
  assert.deepEqual(fitWithinPixels(4032, 3024), { width: 4032, height: 3024 });
  const big = fitWithinPixels(8064, 6048);
  assert.ok(big.width * big.height <= MAX_CANVAS_PIXELS);
  assert.ok(Math.abs(big.width / big.height - 8064 / 6048) < 0.01);
});

test("editorFileProblem: sai loại, rỗng, ảnh quá 10MB, tệp quá giới hạn route", () => {
  assert.deepEqual(editorFileProblem("workItem", { name: "virus.exe", size: 10 }), { code: "unsupportedType", ext: "exe" });
  assert.deepEqual(editorFileProblem("workItem", { name: "khong-duoi", size: 10 }), { code: "unsupportedType", ext: "" });
  assert.deepEqual(editorFileProblem("workItem", { name: "a.png", size: 0 }), { code: "empty" });
  assert.deepEqual(editorFileProblem("workItem", { name: "a.jpg", size: 10 * MB + 1 }), { code: "imageTooLarge", maxMb: 10 });
  assert.equal(editorFileProblem("workItem", { name: "a.jpg", size: 10 * MB }), null);
  assert.deepEqual(editorFileProblem("workItem", { name: "clip.mp4", size: 26 * MB }), { code: "fileTooLarge", maxMb: 25 });
  assert.deepEqual(editorFileProblem("goal", { name: "a.pdf", size: 21 * MB }), { code: "fileTooLarge", maxMb: 20 });
  // Test case chỉ nhận ảnh / tài liệu (không video) — khớp /api/upload-testcase.
  assert.deepEqual(editorFileProblem("testCase", { name: "clip.mp4", size: 10 }), { code: "unsupportedType", ext: "mp4" });
  assert.equal(editorFileProblem("feedback", { name: "IMG.JPEG", size: 2 * MB }), null);
  assert.equal(editorFileProblem("bug", { name: "IMG.heic", size: 2 * MB }), null);
});

test("prepareEditorFile: ảnh JPEG thường đi thẳng, không gọi đổi HEIC", async () => {
  const original = fakeFile("IMG_1.jpg", 1000, "image/jpeg");
  const out = await prepareEditorFile("workItem", original, neverCalled);
  assert.deepEqual(out, { ok: true, file: original, heicFailed: false });
});

test("prepareEditorFile: ảnh Android không đuôi được đặt lại tên có đuôi", async () => {
  const out = await prepareEditorFile("feedback", fakeFile("1000012345", 1000, "image/jpeg"), neverCalled);
  assert.equal(out.ok, true);
  assert.equal(out.ok && out.file.name, "1000012345.jpg");
  assert.equal(out.ok && out.file.type, "image/jpeg");
});

test("prepareEditorFile: HEIC đổi được → tải JPEG (thành ảnh)", async () => {
  const jpeg = fakeFile("IMG_1.jpg", 500, "image/jpeg");
  const out = await prepareEditorFile("workItem", fakeFile("IMG_1.HEIC", 1000, "image/heic"), async () => jpeg);
  assert.deepEqual(out, { ok: true, file: jpeg, heicFailed: false });
});

test("prepareEditorFile: HEIC không đổi được (null hoặc lỗi) → giữ file gốc làm chip, đánh dấu cần báo", async () => {
  const heic = fakeFile("IMG_1.HEIC", 1000, "image/heic");
  const viaNull = await prepareEditorFile("workItem", heic, async () => null);
  assert.deepEqual(viaNull, { ok: true, file: heic, heicFailed: true });
  const viaThrow = await prepareEditorFile("workItem", heic, async () => {
    throw new Error("decode lỗi");
  });
  assert.deepEqual(viaThrow, { ok: true, file: heic, heicFailed: true });
});

test("prepareEditorFile: ảnh JPEG sau khi đổi vẫn quá 10MB → chặn, báo ảnh quá lớn", async () => {
  const bigJpeg = fakeFile("IMG_1.jpg", 10 * MB + 1, "image/jpeg");
  const out = await prepareEditorFile("workItem", fakeFile("IMG_1.HEIC", 1000, "image/heic"), async () => bigJpeg);
  assert.deepEqual(out, { ok: false, problem: { code: "imageTooLarge", maxMb: 10 }, heicFailed: false });
});

test("prepareEditorFile: sai loại → báo, không tải", async () => {
  const out = await prepareEditorFile("workItem", fakeFile("trang.html", 10, "text/html"), neverCalled);
  assert.deepEqual(out, { ok: false, problem: { code: "unsupportedType", ext: "html" }, heicFailed: false });
});
