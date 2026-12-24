import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildConversations,
  conversationTitle,
  filterChatUsers,
  searchKey,
  toMobileMessage,
  type ChannelRow,
  type LastMessageRow,
} from "./chat-model";

const me = { id: "u_me", name: "Thắng", avatarUrl: null };
const lan = { id: "u_lan", name: "Lan", avatarUrl: "https://cdn/lan.webp" };

const channel = (over: Partial<ChannelRow>): ChannelRow => ({
  id: "c1",
  name: "chung",
  type: "PUBLIC",
  updatedAt: new Date("2026-11-01T00:00:00Z"),
  members: [{ user: me }],
  _count: { members: 1 },
  ...over,
});

test("tên hội thoại: tin riêng = tên người kia, kênh = tên kênh", () => {
  assert.equal(conversationTitle(channel({ type: "DM", name: null, members: [{ user: me }, { user: lan }] }), me.id), "Lan");
  assert.equal(conversationTitle(channel({ name: "  Kho  " }), me.id), "Kho");
  assert.equal(conversationTitle(channel({ name: null }), me.id), "Nhóm không tên");
  assert.equal(conversationTitle(channel({ type: "DM", name: null, members: [{ user: me }] }), me.id), "Tin nhắn riêng");
});

test("danh sách: số chưa đọc, tin cuối, thành viên, mới hoạt động lên đầu", () => {
  const channels = [
    channel({ id: "c_old", name: "cũ" }),
    channel({ id: "c_dm", type: "DM", name: null, members: [{ user: me }, { user: lan }], _count: { members: 2 } }),
    channel({ id: "c_pub", name: "công khai", members: [{ user: lan }] }),
  ];
  const last: LastMessageRow[] = [
    { channelId: "c_dm", id: "m1", content: "**Chào** anh", createdAt: new Date("2026-11-18T09:00:00Z"), authorId: lan.id, authorName: "Lan", kinds: null },
    { channelId: "c_pub", id: "m2", content: "", createdAt: new Date("2026-11-10T09:00:00Z"), authorId: lan.id, authorName: "Lan", kinds: ["IMAGE", "IMAGE"] },
  ];
  const list = buildConversations(channels, { __asOf: 1_800_000_000_000, c_dm: 3, c_old: 0 }, last, me.id);
  assert.deepEqual(list.map((c) => c.id), ["c_dm", "c_pub", "c_old"]);
  assert.equal(list[0].title, "Lan");
  assert.equal(list[0].avatarUrl, lan.avatarUrl);
  assert.equal(list[0].unread, 3);
  assert.equal(list[0].lastMessage?.preview, "Chào anh");
  assert.equal(list[1].lastMessage?.preview, "đã gửi 2 ảnh");
  assert.equal(list[1].isMember, false);
  assert.equal(list[2].unread, 0);
  assert.equal(list[2].lastMessage, null);
  assert.equal(list[2].lastActivityAt, "2026-11-01T00:00:00.000Z");
});

test("tin nhắn: ngày giờ ISO, số trả lời, tệp mặc định rỗng", () => {
  const m = toMobileMessage({
    id: "m1",
    channelId: "c1",
    parentId: null,
    content: "hi",
    createdAt: new Date("2026-11-18T09:00:00Z"),
    editedAt: null,
    author: lan,
    _count: { replies: 2 },
  });
  assert.equal(m.createdAt, "2026-11-18T09:00:00.000Z");
  assert.equal(m.replyCount, 2);
  assert.deepEqual(m.attachments, []);
  assert.deepEqual(m.reactions, []);
});

test("tin nhắn: cảm xúc chỉ giữ emoji + userId (không lộ tên / id dòng)", () => {
  const m = toMobileMessage({
    id: "m1",
    channelId: "c1",
    parentId: null,
    content: "hi",
    createdAt: new Date("2026-11-18T09:00:00Z"),
    editedAt: new Date("2026-11-18T09:05:00Z"),
    author: lan,
    reactions: [{ emoji: "👍", userId: me.id, user: { name: "Thắng" } } as { emoji: string; userId: string }],
  });
  assert.deepEqual(m.reactions, [{ emoji: "👍", userId: me.id }]);
  assert.equal(m.editedAt, "2026-11-18T09:05:00.000Z");
});

test("lọc theo tên: không phân biệt hoa thường, bỏ dấu, có đ", () => {
  assert.equal(searchKey("  Đặng  Trần THẮNG "), "dang tran thang");
});

test("danh sách người nhắn riêng: bỏ chính mình, lọc tên, giữ thứ tự", () => {
  const users = [
    { id: "u_an", name: "Bùi An", avatarUrl: null },
    { id: me.id, name: me.name, avatarUrl: null },
    { id: lan.id, name: "Vũ Lan", avatarUrl: lan.avatarUrl },
    { id: "u_thanh", name: "Thành", avatarUrl: null },
  ];
  assert.deepEqual(filterChatUsers(users, null, me.id).map((u) => u.id), ["u_an", lan.id, "u_thanh"]);
  assert.deepEqual(filterChatUsers(users, "THA", me.id).map((u) => u.id), ["u_thanh"]);
  assert.deepEqual(filterChatUsers(users, "lan", me.id), [{ id: lan.id, name: "Vũ Lan", avatarUrl: lan.avatarUrl }]);
  assert.deepEqual(filterChatUsers(users, "không ai", me.id), []);
});
