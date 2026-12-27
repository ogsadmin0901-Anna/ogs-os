// node:test — OGS-296: ô soạn thảo chạy trên trình duyệt → không được dùng next-intl/server; câu báo lỗi lấy đúng từ messages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";
import { testTranslator } from "@/i18n/test-translator";
import { editorFileProblemMessage } from "./editor-uploads";

const DIR = __dirname;

test("rich-text (ô soạn thảo, chạy trên trình duyệt) không import next-intl/server", () => {
  const files = readdirSync(DIR).filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name));
  assert.ok(files.includes("editor-uploads.ts"));
  for (const name of [...files.map((f) => join(DIR, f)), join(DIR, "..", "rich-text-editor.tsx")]) {
    assert.doesNotMatch(readFileSync(name, "utf8"), /from\s+["']next-intl\/server["']/, `${name} dùng next-intl/server`);
  }
});

test("câu báo sai loại / rỗng / quá lớn / HEIC rõ ràng, có tên file", () => {
  const t = testTranslator("components.richText.editorUploads");
  assert.equal(editorFileProblemMessage(t, "IMG_1.jpg", { code: "imageTooLarge", maxMb: 10 }), "IMG_1.jpg: Ảnh quá lớn (tối đa 10MB)");
  assert.equal(editorFileProblemMessage(t, "clip.mp4", { code: "fileTooLarge", maxMb: 25 }), "clip.mp4: Tệp quá lớn (tối đa 25MB)");
  assert.match(editorFileProblemMessage(t, "a.exe", { code: "unsupportedType", ext: "exe" }), /^a\.exe: Không hỗ trợ loại tệp này \(\.exe\)/);
  assert.match(editorFileProblemMessage(t, "abc", { code: "unsupportedType", ext: "" }), /\(\.\?\)/);
  assert.equal(editorFileProblemMessage(t, "a.png", { code: "empty" }), "a.png: Tệp rỗng, hãy chọn tệp khác");
  assert.equal(t("heicNotShown", { name: "IMG_1.HEIC" }), "IMG_1.HEIC: Ảnh HEIC chưa hiển thị được, hãy chọn ảnh JPEG/PNG");
  assert.equal(t("needsSave"), "Lưu trước rồi mới chèn ảnh/tệp");
});

test("bản tiếng Anh có đủ khoá như bản tiếng Việt", () => {
  assert.deepEqual(Object.keys(en.components.richText.editorUploads).sort(), Object.keys(vi.components.richText.editorUploads).sort());
});
