// node:test — chạy: npx tsx --test src/lib/projects/project-chat-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANNEL_NAME_MAX,
  canManageChannelProject,
  filterChannels,
  projectChatHref,
  projectChannelMemberIds,
  projectChatMemberIds,
  projectChatName,
} from "@/lib/projects/project-chat-model";

test("projectChatName: = tên dự án, cắt còn 100 ký tự", () => {
  assert.equal(projectChatName("  Ogs OS  "), "Ogs OS");
  const long = "a".repeat(160);
  assert.equal(projectChatName(long).length, CHANNEL_NAME_MAX);
});

test("projectChatMemberIds: người tạo + PIC, trùng thì 1 người, bỏ trống", () => {
  assert.deepEqual(projectChatMemberIds("u1", "u2"), ["u1", "u2"]);
  assert.deepEqual(projectChatMemberIds("u1", "u1"), ["u1"]);
  assert.deepEqual(projectChatMemberIds("u1", null), ["u1"]);
  assert.deepEqual(projectChatMemberIds("u1", undefined, ""), ["u1"]);
});

test("canManageChannelProject: người tạo kênh hoặc người quản lý Chat; DM không bao giờ", () => {
  assert.equal(canManageChannelProject({ type: "PRIVATE", createdById: "u1", me: "u1", moderator: false }), true);
  assert.equal(canManageChannelProject({ type: "PUBLIC", createdById: "u1", me: "u2", moderator: false }), false);
  assert.equal(canManageChannelProject({ type: "PUBLIC", createdById: "u1", me: "u2", moderator: true }), true);
  assert.equal(canManageChannelProject({ type: "PRIVATE", createdById: null, me: "u2", moderator: false }), false);
  assert.equal(canManageChannelProject({ type: "DM", createdById: "u1", me: "u1", moderator: true }), false);
});

test("filterChannels: tìm không dấu, chữ trống giữ nguyên", () => {
  const list = [{ name: "Dự án Đại lý" }, { name: "Ogs OS" }];
  assert.deepEqual(filterChannels(list, ""), list);
  assert.deepEqual(filterChannels(list, "dai ly"), [{ name: "Dự án Đại lý" }]);
  assert.deepEqual(filterChannels(list, "OGS"), [{ name: "Ogs OS" }]);
  assert.deepEqual(filterChannels(list, "xyz"), []);
});

test("projectChatHref: mở thẳng tab Chat của dự án", () => {
  assert.equal(projectChatHref("s1", "p1"), "/spaces/s1/projects/p1?tab=chat");
});

test("projectChannelMemberIds (OGS-37): người tạo luôn có, chỉ bỏ bớt người gợi ý, người ngoài bị từ chối", () => {
  const suggestions = ["me", "owner", "a", "b"];
  assert.deepEqual(projectChannelMemberIds("me", suggestions, suggestions), { ids: ["me", "owner", "a", "b"], rejected: [] });
  assert.deepEqual(projectChannelMemberIds("me", suggestions, ["b", "owner"]), { ids: ["me", "owner", "b"], rejected: [] });
  // Bỏ hết vẫn còn người tạo; người tạo không nằm trong gợi ý vẫn vào.
  assert.deepEqual(projectChannelMemberIds("me", suggestions, []), { ids: ["me"], rejected: [] });
  assert.deepEqual(projectChannelMemberIds("x", ["a"], ["a"]), { ids: ["x", "a"], rejected: [] });
  assert.deepEqual(projectChannelMemberIds("me", suggestions, ["a", "outsider"]), { ids: ["me", "a"], rejected: ["outsider"] });
});
