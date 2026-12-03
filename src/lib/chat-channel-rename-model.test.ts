import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANNEL_NAME_MAX,
  CHANNEL_NAME_REQUIRED_MESSAGE,
  CHANNEL_NAME_TOO_LONG_MESSAGE,
  RENAME_DM_MESSAGE,
  RENAME_FORBIDDEN_MESSAGE,
  canRenameChannel,
  channelChangedAudience,
  channelNameError,
  channelRenameDeniedReason,
} from "./chat-channel-rename-model";

test("đổi tên: người tạo kênh được đổi kênh công khai và kênh riêng", () => {
  assert.equal(canRenameChannel({ type: "PUBLIC", createdById: "u1" }, "u1", false), true);
  assert.equal(canRenameChannel({ type: "PRIVATE", createdById: "u1" }, "u1", false), true);
});

test("đổi tên: người quản lý Chat (ADMIN) đổi được kênh của người khác", () => {
  assert.equal(canRenameChannel({ type: "PUBLIC", createdById: "u1" }, "u2", true), true);
  assert.equal(canRenameChannel({ type: "PRIVATE", createdById: null }, "u2", true), true);
});

test("đổi tên: thành viên thường không phải người tạo bị từ chối", () => {
  assert.equal(channelRenameDeniedReason({ type: "PUBLIC", createdById: "u1" }, "u2", false), RENAME_FORBIDDEN_MESSAGE);
  assert.equal(channelRenameDeniedReason({ type: "PRIVATE", createdById: "u1" }, "u2", false), RENAME_FORBIDDEN_MESSAGE);
  // Kênh mất người tạo (tài khoản đã xoá): chỉ người quản lý Chat.
  assert.equal(channelRenameDeniedReason({ type: "PUBLIC", createdById: null }, "u2", false), RENAME_FORBIDDEN_MESSAGE);
});

test("đổi tên: tin nhắn riêng 1–1 luôn bị từ chối, kể cả người tạo / ADMIN", () => {
  assert.equal(channelRenameDeniedReason({ type: "DM", createdById: "u1" }, "u1", false), RENAME_DM_MESSAGE);
  assert.equal(channelRenameDeniedReason({ type: "DM", createdById: "u1" }, "u2", true), RENAME_DM_MESSAGE);
});

test("tên kênh: bắt buộc, cắt khoảng trắng hai đầu, tối đa 100 ký tự", () => {
  assert.equal(channelNameError(""), CHANNEL_NAME_REQUIRED_MESSAGE);
  assert.equal(channelNameError("   \t "), CHANNEL_NAME_REQUIRED_MESSAGE);
  assert.equal(channelNameError("x".repeat(CHANNEL_NAME_MAX + 1)), CHANNEL_NAME_TOO_LONG_MESSAGE);
  assert.equal(channelNameError("x".repeat(CHANNEL_NAME_MAX)), null);
  assert.equal(channelNameError(`  ${"x".repeat(CHANNEL_NAME_MAX)}  `), null);
  assert.equal(channelNameError(" Team Retail "), null);
});

test("tin kênh đổi: công khai → mọi người; kênh riêng đổi tên → thành viên; kênh riêng tạo / xoá → không qua đường này", () => {
  assert.equal(channelChangedAudience({ channelType: "PUBLIC", op: "UPDATE" }), "everyone");
  assert.equal(channelChangedAudience({ channelType: "PUBLIC", op: "INSERT" }), "everyone");
  assert.equal(channelChangedAudience({ channelType: "PRIVATE", op: "UPDATE" }), "members");
  assert.equal(channelChangedAudience({ channelType: "PRIVATE", op: "INSERT" }), "none");
  assert.equal(channelChangedAudience({ channelType: "PRIVATE", op: "DELETE" }), "none");
  assert.equal(channelChangedAudience({ channelType: "DM", op: "INSERT" }), "none");
});
