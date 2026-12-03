// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/chat-attachments.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHAT_GENERIC_MIME,
  CHAT_KIND_MAX_BYTES,
  carryPreviews,
  chatFileProblem,
  chatFileRule,
  chatKeyExtension,
  chatMessageSignature,
  formatFileSize,
  type ChatAttachmentView,
} from "./chat-attachments";
import { matchesSignature, sniffMismatch } from "./chat-attachments-sniff";

const MB = 1024 * 1024;
const bytes = (...values: number[]) => Uint8Array.from(values);
const asciiBytes = (text: string, prefix: number[] = []) => Uint8Array.from([...prefix, ...Array.from(text, (c) => c.charCodeAt(0))]);

test("chatFileRule phân loại theo đuôi (không phân biệt hoa thường)", () => {
  assert.deepEqual(chatFileRule("Ảnh.JPG"), { ext: "jpg", mime: "image/jpeg", kind: "IMAGE" });
  assert.equal(chatFileRule("clip.mov")?.kind, "VIDEO");
  assert.equal(chatFileRule("bao-cao.xlsx")?.kind, "FILE");
});

test("chatFileRule: đuôi lạ được nhận là Tệp nhị phân chung (luôn tải về, không kiểm đầu tệp)", () => {
  assert.deepEqual(chatFileRule("quan-tri-hoi-vien-chu-quan v4.html"), { ext: "html", mime: CHAT_GENERIC_MIME, kind: "FILE" });
  assert.deepEqual(chatFileRule("anh.SVG"), { ext: "svg", mime: CHAT_GENERIC_MIME, kind: "FILE" });
  assert.equal(chatFileRule("nen.rar")?.mime, CHAT_GENERIC_MIME);
  assert.deepEqual(chatFileRule("Makefile"), { ext: "", mime: CHAT_GENERIC_MIME, kind: "FILE" });
  assert.equal(chatFileRule("thiet-ke.dwg")?.kind, "FILE");
  // Đuôi đã biết vẫn giữ kiểu riêng (để kiểm đầu tệp / xem trong trình duyệt như cũ).
  assert.equal(chatFileRule("a.pdf")?.mime, "application/pdf");
  assert.equal(chatFileRule("a.zip")?.mime, "application/zip");
});

test("chatFileRule: không chặn đuôi nào — tệp chạy được cũng là Tệp nhị phân chung (luôn tải về)", () => {
  for (const ext of ["exe", "bat", "cmd", "com", "msi", "scr", "apk", "js", "vbs", "ps1", "sh", "jar"]) {
    assert.deepEqual(chatFileRule(`tep.${ext}`), { ext, mime: CHAT_GENERIC_MIME, kind: "FILE" }, ext);
  }
  assert.equal(chatFileRule("Setup.EXE").ext, "exe");
  assert.equal(chatFileRule("a.exe.").mime, CHAT_GENERIC_MIME);
});

test("chatKeyExtension: đuôi an toàn giữ nguyên, còn lại dùng bin", () => {
  const key = (name: string) => {
    const rule = chatFileRule(name);
    assert.ok(rule);
    return chatKeyExtension(rule);
  };
  assert.equal(key("a.html"), "html");
  assert.equal(key("a.7z"), "7z");
  assert.equal(key("a.PNG"), "png");
  assert.equal(key("Makefile"), "bin");
  assert.equal(key("tệp.tài liệu"), "bin");
  assert.equal(key("a.qua-dai-0123456789"), "bin");
});

test("chatFileProblem: hạn mức theo loại + loại không hỗ trợ + tệp rỗng", () => {
  assert.equal(chatFileProblem("a.png", CHAT_KIND_MAX_BYTES.IMAGE), null);
  assert.match(chatFileProblem("a.png", CHAT_KIND_MAX_BYTES.IMAGE + 1) ?? "", /Ảnh quá lớn \(tối đa 10MB\)/);
  assert.equal(chatFileProblem("v.mp4", 100 * MB), null);
  assert.match(chatFileProblem("v.mp4", 100 * MB + 1) ?? "", /Video quá lớn/);
  assert.match(chatFileProblem("d.pdf", 25 * MB + 1) ?? "", /Tệp quá lớn \(tối đa 25MB\)/);
  assert.equal(chatFileProblem("x.exe", 10), null, "không chặn tệp chạy được");
  assert.equal(chatFileProblem("cai-dat.APK", 10), null);
  assert.equal(chatFileProblem("x.exe", 25 * MB + 1), "Tệp quá lớn (tối đa 25MB)");
  assert.equal(chatFileProblem("trang.html", 25 * MB), null);
  assert.equal(chatFileProblem("khong-duoi", 1), null);
  assert.equal(chatFileProblem("ban-ve.svg", 25 * MB + 1), "Tệp quá lớn (tối đa 25MB)", "đuôi lạ: hạn mức như tệp văn bản");
  assert.equal(chatFileProblem("a.txt", 0), "Tệp rỗng");
});

test("formatFileSize kiểu Việt", () => {
  assert.equal(formatFileSize(900), "900 B");
  assert.equal(formatFileSize(850 * 1024), "850 KB");
  assert.equal(formatFileSize(1.25 * MB), "1,3 MB");
  assert.equal(formatFileSize(42 * MB), "42 MB");
});

test("chatMessageSignature phân biệt tin chỉ có tệp và khớp bản lạc quan với echo", () => {
  const files = [{ fileName: "a.png", fileSize: 10 }];
  assert.equal(
    chatMessageSignature({ content: "", parentId: null, attachments: files }),
    chatMessageSignature({ content: "", parentId: null, attachments: [{ ...files[0] }] }),
  );
  assert.notEqual(
    chatMessageSignature({ content: "", parentId: null, attachments: files }),
    chatMessageSignature({ content: "", parentId: null, attachments: [{ fileName: "b.png", fileSize: 10 }] }),
  );
  assert.equal(chatMessageSignature({ content: "hi", parentId: null }), chatMessageSignature({ content: "hi", parentId: null, attachments: [] }));
});

test("carryPreviews giữ object URL theo đúng thứ tự + tên", () => {
  const base: ChatAttachmentView = { id: "x", kind: "IMAGE", fileName: "a.png", mimeType: "image/png", fileSize: 1, width: null, height: null, durationSec: null };
  const real = [{ ...base, id: "srv1" }, { ...base, id: "srv2", fileName: "b.png" }];
  const temp = [{ ...base, id: "local-1", previewUrl: "blob:1" }, { ...base, id: "local-2", fileName: "khac.png", previewUrl: "blob:2" }];
  const merged = carryPreviews(real, temp);
  assert.equal(merged[0].id, "srv1");
  assert.equal(merged[0].previewUrl, "blob:1");
  assert.equal(merged[1].previewUrl, undefined, "tên khác → không mượn ảnh xem trước");
});

test("matchesSignature: ảnh, video, pdf, office", () => {
  assert.ok(matchesSignature("image/png", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)));
  assert.ok(matchesSignature("image/jpeg", bytes(0xff, 0xd8, 0xff, 0xe0)));
  assert.ok(!matchesSignature("image/jpeg", asciiBytes("<html>")));
  assert.ok(matchesSignature("image/heic", asciiBytes("ftypheic", [0, 0, 0, 0x18])));
  assert.ok(!matchesSignature("image/heic", asciiBytes("ftypisom", [0, 0, 0, 0x18])));
  assert.ok(matchesSignature("video/mp4", asciiBytes("ftypisom", [0, 0, 0, 0x20])));
  assert.ok(matchesSignature("video/quicktime", asciiBytes("moov", [0, 0, 0, 0x20])));
  assert.ok(matchesSignature("video/webm", bytes(0x1a, 0x45, 0xdf, 0xa3)));
  assert.ok(matchesSignature("application/pdf", asciiBytes("%PDF-1.7")));
  assert.ok(matchesSignature("application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes(0x50, 0x4b, 0x03, 0x04)));
  assert.ok(!matchesSignature("application/zip", asciiBytes("not a zip")));
  assert.ok(matchesSignature("text/plain", asciiBytes("bất kỳ")), "txt không có chữ ký");
  assert.ok(matchesSignature(CHAT_GENERIC_MIME, asciiBytes("<html><script>")), "đuôi lạ không kiểm chữ ký (luôn tải về)");
});

test("sniffMismatch chỉ đọc đầu tệp khi kiểu có chữ ký", async () => {
  let reads = 0;
  const read = async () => {
    reads++;
    return asciiBytes("hello");
  };
  assert.equal(await sniffMismatch("text/csv", read), null);
  assert.equal(reads, 0);
  assert.equal(await sniffMismatch("image/png", read), "Nội dung tệp không khớp với định dạng");
  assert.equal(reads, 1);
});
