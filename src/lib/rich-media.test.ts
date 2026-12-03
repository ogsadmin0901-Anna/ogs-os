// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/rich-media.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EDITOR_IMAGE_MAX_BYTES,
  commentUploadTarget,
  editorMediaType,
  editorUploadLimit,
  fileChipText,
  formatFileSize,
  hasRichContent,
  isAllowedMediaUrl,
} from "./rich-media";

const ORIGIN = "https://files.example.com";

test("isAllowedMediaUrl chỉ nhận file dưới origin R2 của app", () => {
  assert.equal(isAllowedMediaUrl(`${ORIGIN}/tasks/abc-1-anh.png`, ORIGIN), true);
  assert.equal(isAllowedMediaUrl(`${ORIGIN}/goals/g1/1-a.mp4`, `${ORIGIN}/`), true); // origin có "/" cuối
  for (const bad of [
    "https://evil.example/x.png",
    `${ORIGIN}.evil.example/x.png`, // tiền tố trùng nhưng khác host
    `${ORIGIN}`, // không có file
    `${ORIGIN}/`, // không có file
    "data:image/png;base64,iVBORw0KGgo=",
    "javascript:alert(1)",
    `${ORIGIN}/x.png" onerror="alert(1)`,
    `//files.example.com/x.png`,
    null,
    42,
  ]) {
    assert.equal(isAllowedMediaUrl(bad, ORIGIN), false, String(bad));
  }
  assert.equal(isAllowedMediaUrl(`${ORIGIN}/tasks/a.png`, ""), false); // chưa cấu hình origin → chặn hết
});

test("editorMediaType: ảnh / video phát được inline, còn lại là chip", () => {
  assert.equal(editorMediaType("Ảnh.PNG"), "image");
  assert.equal(editorMediaType("clip.webm"), "video");
  assert.equal(editorMediaType("clip.mov"), "file");
  assert.equal(editorMediaType("anh.heic"), "file");
  assert.equal(editorMediaType("bao-cao.pdf"), "file");
  assert.equal(editorMediaType("khong-duoi"), "file");
});

test("editorUploadLimit: ảnh 10MB, tệp theo route của thực thể", () => {
  assert.equal(editorUploadLimit("workItem", "a.png"), EDITOR_IMAGE_MAX_BYTES);
  assert.equal(editorUploadLimit("workItem", "a.mp4"), 25 * 1024 * 1024);
  assert.equal(editorUploadLimit("goal", "a.zip"), 20 * 1024 * 1024);
});

test("formatFileSize / fileChipText theo kiểu Việt Nam", () => {
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(1536), "1,5 KB");
  assert.equal(formatFileSize(1.2 * 1024 * 1024), "1,2 MB");
  assert.equal(fileChipText("bao-cao.pdf", 1.2 * 1024 * 1024), "📎 bao-cao.pdf · 1,2 MB");
});

test("hasRichContent: chữ hoặc ảnh / video đều là có nội dung", () => {
  assert.equal(hasRichContent("<p></p>"), false);
  assert.equal(hasRichContent("<p>&nbsp; </p>"), false);
  assert.equal(hasRichContent("<p>ok</p>"), true);
  assert.equal(hasRichContent(`<img src="${ORIGIN}/tasks/a-1-b.png">`), true);
});

test("commentUploadTarget theo đối tượng cha", () => {
  assert.deepEqual(commentUploadTarget({ workItemId: "w1" }), { kind: "workItem", entityId: "w1" });
  assert.deepEqual(commentUploadTarget({ bugId: "b1" }), { kind: "bug", entityId: "b1" });
  assert.deepEqual(commentUploadTarget({ testCaseId: "t1" }), { kind: "testCase", entityId: "t1" });
  assert.deepEqual(commentUploadTarget({ goalId: "g1" }), { kind: "goal", entityId: "g1" });
  assert.equal(commentUploadTarget({}), undefined);
});
