import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAT_PUSH_TYPE, planChatPush, type ChatPushCandidate, type ChatPushMessage } from "./chat-push-model";

const lan = { id: "u_lan", name: "Lan" };
const msg = (over: Partial<ChatPushMessage>): ChatPushMessage => ({
  id: "m1",
  channelId: "c1",
  channelName: "kho",
  channelType: "PRIVATE",
  parentId: null,
  content: "Chào cả nhà",
  author: lan,
  attachments: [],
  ...over,
});
const member = (userId: string, name: string): ChatPushCandidate => ({ userId, name, isMember: true });
const outsider = (userId: string, name: string): ChatPushCandidate => ({ userId, name, isMember: false });

test("tin riêng → đẩy cho người kia, không đẩy cho người gửi; bấm vào mở đúng hội thoại", () => {
  const plan = planChatPush(msg({ channelType: "DM", channelName: null }), [member("u_lan", "Lan"), member("u_an", "An")]);
  assert.deepEqual(plan.map((p) => p.userId), ["u_an"]);
  assert.equal(plan[0].push.title, "Lan");
  assert.equal(plan[0].push.body, "Chào cả nhà");
  assert.deepEqual(plan[0].push.data, { type: CHAT_PUSH_TYPE, conversationId: "c1", messageId: "m1", parentId: "", reason: "dm" });
});

test("tin nhóm → mọi thành viên trừ người gửi; tiêu đề có tên kênh", () => {
  const plan = planChatPush(msg({}), [member("u_an", "An"), member("u_binh", "Bình"), member("u_an", "An")]);
  assert.deepEqual(plan.map((p) => p.userId), ["u_an", "u_binh"]);
  assert.equal(plan[0].push.title, "Lan · #kho");
  assert.equal(plan[0].push.data.reason, "group");
  assert.equal(plan[0].push.tag, "chat:c1");
});

test("kênh công khai chưa tham gia: chỉ đẩy khi @nhắc đúng tên", () => {
  const candidates = [outsider("u_an", "An"), outsider("u_anh", "Anh")];
  assert.deepEqual(planChatPush(msg({ channelType: "PUBLIC" }), candidates), []);
  const plan = planChatPush(msg({ channelType: "PUBLIC", content: "@An xem giúp" }), candidates);
  assert.deepEqual(plan.map((p) => [p.userId, p.push.data.reason]), [["u_an", "mention"]]);
  // @all chỉ cho thành viên
  assert.deepEqual(planChatPush(msg({ channelType: "PUBLIC", content: "@all họp" }), candidates), []);
});

test("trả lời trong luồng: chỉ người đã ở trong luồng hoặc bị @nhắc", () => {
  const reply = msg({ parentId: "m0", threadUserIds: ["u_an", "u_lan"], content: "ok" });
  const plan = planChatPush(reply, [member("u_an", "An"), member("u_binh", "Bình")]);
  assert.deepEqual(plan.map((p) => p.userId), ["u_an"]);
  assert.equal(plan[0].push.body, "Trả lời chủ đề: ok");
  assert.equal(plan[0].push.data.parentId, "m0");
});

test("tin chỉ có ảnh → nội dung 'đã gửi ảnh'", () => {
  const plan = planChatPush(msg({ channelType: "DM", content: "", attachments: [{ kind: "IMAGE" }] }), [member("u_an", "An")]);
  assert.equal(plan[0].push.body, "đã gửi ảnh");
});

test("ảnh thông báo = avatar người gửi (link https, ảnh thường); avatar SVG / đường dẫn tương đối / không có → không kèm ảnh", () => {
  const withAvatar = (avatarUrl: string | null) =>
    planChatPush(msg({ author: { ...lan, avatarUrl } }), [member("u_an", "An")])[0].push.image;
  assert.equal(withAvatar("https://cdn.example.com/avatars/u_lan-1.webp"), "https://cdn.example.com/avatars/u_lan-1.webp");
  assert.equal(withAvatar("https://cdn.example.com/avatars/u_lan.JPG"), "https://cdn.example.com/avatars/u_lan.JPG");
  assert.equal(withAvatar("/agents/marketing.svg"), undefined);
  assert.equal(withAvatar("https://cdn.example.com/a/bot.svg"), undefined);
  assert.equal(withAvatar("http://cdn.example.com/avatars/u_lan.webp"), undefined);
  assert.equal(withAvatar(null), undefined);
});
