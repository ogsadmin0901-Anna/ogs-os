// node:test — chạy: npx tsx --test src/lib/chat/chat-i18n.test.ts
// Bộ chữ phần Chat mới (OGS-37): khoá vi ↔ en khớp; mọi khoá t("…") code dùng đều có; EXTERNAL_PLATFORMS / mã lỗi đều có chữ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHAT_MESSAGES, chatTranslator, flattenChatKeys, normalizeChatLocale } from "@/lib/chat/chat-i18n";
import { EXTERNAL_PLATFORMS, validateExternalLink } from "@/lib/chat/external-channel-model";

const ROOT = join(__dirname, "..", "..", "..");
const FILES = [
  "src/components/chat/chat-channel-nav.tsx",
  "src/components/chat/create-channel-dialog.tsx",
  "src/components/chat/channel-note-fields.tsx",
  "src/components/chat/channel-info-bar.tsx",
  "src/components/chat/chat-issue-link.tsx",
  "src/components/chat/chat-no-access.tsx",
  "src/components/chat/chat-locale.tsx",
  "src/components/projects/project-chat-tab.tsx",
  "src/app/(dashboard)/chat/item/[code]/page.tsx",
  "src/actions/chat.ts",
  "src/actions/project-chat.ts",
];

test("khoá vi ↔ en khớp nhau, không chữ rỗng", () => {
  const vi = flattenChatKeys(CHAT_MESSAGES.vi).sort();
  const en = flattenChatKeys(CHAT_MESSAGES.en).sort();
  assert.deepEqual(en, vi);
  for (const locale of ["vi", "en"] as const) {
    const t = chatTranslator(locale);
    for (const key of vi) assert.ok(t(key).trim().length > 0 && t(key) !== key, `${locale}:${key}`);
  }
});

test("mọi khoá t(\"…\") trong code đều có trong bộ chữ", () => {
  const keys = new Set(flattenChatKeys(CHAT_MESSAGES.vi));
  const missing: string[] = [];
  for (const file of FILES) {
    const src = readFileSync(join(ROOT, file), "utf8");
    for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z0-9_.]+)"/g)) if (!keys.has(m[1])) missing.push(`${file}: ${m[1]}`);
    // t(cond ? "a" : "b") — kiểm cả hai nhánh.
    for (const m of src.matchAll(/\bt\([^()"]*\?\s*"([a-zA-Z0-9_.]+)"\s*:\s*"([a-zA-Z0-9_.]+)"/g)) {
      for (const k of [m[1], m[2]]) if (!keys.has(k)) missing.push(`${file}: ${k}`);
    }
  }
  assert.deepEqual(missing, []);
});

test("khoá ghép động có đủ: nền tảng, mã lỗi kiểm link / mục đích", () => {
  const keys = new Set(flattenChatKeys(CHAT_MESSAGES.vi));
  for (const p of EXTERNAL_PLATFORMS) assert.ok(keys.has(`external.platforms.${p}`), p);
  for (const code of ["purposeTooLong", "retentionTooLong", "labelRequired", "labelTooLong", "urlRequired", "urlInvalid", "urlTooLong"]) {
    assert.ok(keys.has(`errors.${code}`), code);
  }
  const bad = validateExternalLink({ label: "x", url: "abc" });
  assert.ok(!bad.ok && keys.has(`errors.${bad.error}`));
});

test("chatTranslator: thay {biến}, EN khác VI, ngôn ngữ lạ → VI", () => {
  assert.equal(chatTranslator("vi")("project.members", { n: 3 }), "3 thành viên");
  assert.equal(chatTranslator("en")("project.members", { n: 3 }), "3 members");
  assert.equal(chatTranslator("vi")("issue.forbidden"), "Không có quyền xem việc này");
  assert.equal(chatTranslator("vi")("issue.notFound"), "Không tìm thấy việc");
  assert.equal(chatTranslator("vi")("external.empty"), "Chưa gắn kênh ngoài");
  assert.equal(chatTranslator("vi")("khong.co"), "khong.co");
  assert.equal(normalizeChatLocale("en"), "en");
  assert.equal(normalizeChatLocale("fr"), "vi");
  assert.equal(normalizeChatLocale(undefined), "vi");
});
