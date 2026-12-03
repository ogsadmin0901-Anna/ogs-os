// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/desktop-notify-rules.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_NOTIFY_ICON,
  DEFAULT_DESKTOP_NOTIFY_SETTINGS,
  attachmentPreview,
  badgedTitle,
  buildChatPopup,
  buildSystemPopup,
  chatChannelIdFromPath,
  chatNotifyReason,
  coalesce,
  dropCoalesce,
  mentionsAll,
  mentionsUser,
  messagePreview,
  parseDesktopNotifySettings,
  previewText,
  type ChatMessageFacts,
  type CoalesceState,
  type DesktopNotifySettings,
} from "./desktop-notify-rules";

const ME = { userId: "u-me", name: "Trần Thị Lan" };
const ON: DesktopNotifySettings = { ...DEFAULT_DESKTOP_NOTIFY_SETTINGS };
const msg = (over: Partial<ChatMessageFacts> = {}): ChatMessageFacts => ({
  authorId: "u-other",
  channelType: "PRIVATE",
  isMember: true,
  parentId: null,
  content: "Chào cả nhóm",
  ...over,
});

test("settings: mặc định bật hết; JSON lạ / thiếu field rơi về mặc định", () => {
  assert.deepEqual(parseDesktopNotifySettings(null), DEFAULT_DESKTOP_NOTIFY_SETTINGS);
  assert.deepEqual(parseDesktopNotifySettings("x"), DEFAULT_DESKTOP_NOTIFY_SETTINGS);
  const parsed = parseDesktopNotifySettings({ enabled: false, group: "no", sound: false, extra: 1 });
  assert.deepEqual(parsed, { ...DEFAULT_DESKTOP_NOTIFY_SETTINGS, enabled: false, sound: false });
  assert.equal("extra" in parsed, false);
});

test("không bao giờ báo tin của chính mình / khi kênh đang mở ở tab đang xem / khi tắt công tắc chính", () => {
  assert.equal(chatNotifyReason(msg({ authorId: ME.userId, channelType: "DM" }), ME, ON, false), null);
  assert.equal(chatNotifyReason(msg({ channelType: "DM" }), ME, ON, true), null);
  assert.equal(chatNotifyReason(msg({ channelType: "DM" }), ME, { ...ON, enabled: false }, false), null);
});

test("DM → luôn báo (nếu bật DM); tắt DM thì không rơi sang luật khác", () => {
  assert.equal(chatNotifyReason(msg({ channelType: "DM" }), ME, ON, false), "dm");
  assert.equal(chatNotifyReason(msg({ channelType: "DM", content: "@Trần Thị Lan ơi" }), ME, { ...ON, dm: false }, false), null);
});

test("@mention → báo cả ở kênh công khai chưa tham gia; tắt mention thì theo luật nhóm", () => {
  const mention = msg({ content: "Nhờ @Trần Thị Lan xem giúp" });
  assert.equal(chatNotifyReason(mention, ME, { ...ON, group: false }, false), "mention");
  assert.equal(chatNotifyReason({ ...mention, channelType: "PUBLIC", isMember: false }, ME, ON, false), "mention");
  assert.equal(chatNotifyReason(mention, ME, { ...ON, mention: false }, false), "group");
  assert.equal(chatNotifyReason(mention, ME, { ...ON, mention: false, group: false }, false), null);
});

test("nhóm / kênh: chỉ khi là thành viên + bật; kênh công khai chưa tham gia thì không bao giờ", () => {
  assert.equal(chatNotifyReason(msg(), ME, ON, false), "group");
  assert.equal(chatNotifyReason(msg({ channelType: "PUBLIC" }), ME, ON, false), "group");
  assert.equal(chatNotifyReason(msg({ channelType: "PUBLIC", isMember: false }), ME, ON, false), null);
  assert.equal(chatNotifyReason(msg(), ME, { ...ON, group: false }, false), null);
});

test("trả lời chủ đề: chỉ báo khi mình đã tham gia chủ đề (theo công tắc mention)", () => {
  const reply = msg({ parentId: "m-1", threadUserIds: ["u-other", ME.userId] });
  assert.equal(chatNotifyReason(reply, ME, ON, false), "thread");
  assert.equal(chatNotifyReason(reply, ME, { ...ON, mention: false }, false), null);
  assert.equal(chatNotifyReason(msg({ parentId: "m-1", threadUserIds: ["u-x"] }), ME, ON, false), null);
  assert.equal(chatNotifyReason(msg({ parentId: "m-1" }), ME, ON, false), null);
});

test("mentionsUser: không phân biệt hoa thường, biên từ Unicode, không khớp email / tên dài hơn", () => {
  assert.equal(mentionsUser("@trần thị lan ok", ME.name), true);
  assert.equal(mentionsUser("hi @Trần Thị Lan", ME.name), true);
  assert.equal(mentionsUser("(@Trần Thị Lan)", ME.name), true);
  assert.equal(mentionsUser("@Trần Thị Lana", ME.name), false);
  assert.equal(mentionsUser("mail x@Trần Thị Lan", ME.name), false);
  assert.equal(mentionsUser("@Trần Thị Lan".normalize("NFD"), ME.name), true);
  assert.equal(mentionsUser("@a.b+c ok", "a.b+c"), true);
  assert.equal(mentionsUser("@axb ok", "a.b"), false);
  assert.equal(mentionsUser("@Lan", null), false);
  assert.equal(mentionsUser("@Lan", "  "), false);
});

test("@all: nhắc mọi THÀNH VIÊN kênh (không phải người chưa tham gia kênh công khai), có biên từ", () => {
  assert.equal(mentionsAll("@all họp 3h nhé"), true);
  assert.equal(mentionsAll("Họp nhé @ALL"), true);
  assert.equal(mentionsAll("(@everyone)"), true);
  assert.equal(mentionsAll("@channel"), true);
  assert.equal(mentionsAll("@allen ơi"), false);
  assert.equal(mentionsAll("mail x@all.vn"), false);
  assert.equal(mentionsAll(""), false);
  assert.equal(chatNotifyReason(msg({ content: "@all đọc nhé", isMember: true }), ME, ON, false), "mention");
  assert.equal(chatNotifyReason(msg({ content: "@all đọc nhé", isMember: true }), ME, { ...ON, group: false }, false), "mention");
  assert.equal(chatNotifyReason(msg({ content: "@all đọc nhé", isMember: false }), ME, ON, false), null);
  assert.equal(chatNotifyReason(msg({ content: "@all đọc nhé", isMember: true }), ME, { ...ON, mention: false }, false), "group");
  assert.equal(chatNotifyReason(msg({ content: "@all", isMember: true, authorId: ME.userId }), ME, ON, false), null);
});

test("previewText: bỏ HTML / markdown, gộp khoảng trắng, ≤ 120 ký tự", () => {
  assert.equal(previewText("<p>Xin <b>chào</b>&nbsp;bạn &amp; nhóm</p>"), "Xin chào bạn & nhóm");
  assert.equal(previewText("**Đậm** và _nghiêng_ với `code` [link](https://x.y) ![ảnh](a.png)"), "Đậm và nghiêng với code link ảnh");
  assert.equal(previewText("# Tiêu đề\n- mục 1\n> trích\n1. một"), "Tiêu đề mục 1 trích một");
  assert.equal(previewText("snake_case_name giữ nguyên"), "snake_case_name giữ nguyên");
  assert.equal(previewText("  nhiều\n\n  dòng  "), "nhiều dòng");
  const long = "á".repeat(200);
  const cut = previewText(long);
  assert.equal(Array.from(cut).length, 120);
  assert.ok(cut.endsWith("…"));
  assert.equal(previewText(null), "");
});

test("attachmentPreview / messagePreview: ảnh / video / tệp, nhiều tệp, ưu tiên chữ", () => {
  assert.equal(attachmentPreview([{ kind: "IMAGE" }]), "đã gửi ảnh");
  assert.equal(attachmentPreview([{ kind: "VIDEO" }]), "đã gửi video");
  assert.equal(attachmentPreview([{ kind: "FILE" }]), "đã gửi tệp");
  assert.equal(attachmentPreview([{ kind: "IMAGE" }, { kind: "IMAGE" }, { kind: "IMAGE" }]), "đã gửi 3 ảnh");
  assert.equal(attachmentPreview([{ kind: "IMAGE" }, { kind: "VIDEO" }]), "đã gửi 2 tệp");
  assert.equal(attachmentPreview([]), "");
  assert.equal(messagePreview("", [{ kind: "IMAGE" }]), "đã gửi ảnh");
  assert.equal(messagePreview("Xem nè", [{ kind: "IMAGE" }]), "Xem nè");
  assert.equal(messagePreview("", []), "Tin nhắn mới");
});

test("coalesce: cùng kênh trong 10s gộp, quá 10s bắt đầu lại, kênh khác tách riêng, không đổi state cũ", () => {
  const empty: CoalesceState = {};
  const first = coalesce(empty, "chat:a", "Lan", 1_000);
  assert.deepEqual(first.slot, { count: 1, lastAt: 1_000, authors: ["Lan"] });
  const second = coalesce(first.state, "chat:a", "Lan", 6_000);
  const third = coalesce(second.state, "chat:a", "Minh", 15_000); // 9s sau tin trước → vẫn cùng đợt (cửa sổ trượt)
  assert.equal(third.slot.count, 3);
  assert.deepEqual(third.slot.authors, ["Lan", "Minh"]);
  assert.equal(first.slot.count, 1, "state cũ không bị sửa");
  assert.deepEqual(empty, {});
  const later = coalesce(third.state, "chat:a", "Lan", 26_000);
  assert.equal(later.slot.count, 1);
  const other = coalesce(third.state, "chat:b", "Lan", 16_000);
  assert.equal(other.slot.count, 1);
  assert.equal(other.state["chat:a"].count, 3);
  const pruned = coalesce(third.state, "chat:b", "Lan", 40_000);
  assert.equal("chat:a" in pruned.state, false, "đợt cũ bị dọn");
  assert.equal("chat:a" in dropCoalesce(third.state, "chat:a"), false);
  assert.equal(dropCoalesce(third.state, "chat:zzz"), third.state);
});

test("buildChatPopup: DM / nhóm / gộp / chủ đề / icon", () => {
  const base = {
    channelId: "c1",
    channelName: "general",
    channelType: "PRIVATE",
    content: "Họp lúc 3h",
    author: { name: "Lan", avatarUrl: "https://cdn.example.com/a.jpg" },
    reason: "group" as const,
    slot: { count: 1, lastAt: 0, authors: ["Lan"] },
  };
  assert.deepEqual(buildChatPopup(base), {
    title: "Lan · #general",
    body: "Họp lúc 3h",
    tag: "chat:c1",
    url: "/chat/c1",
    icon: "https://cdn.example.com/a.jpg",
    renotify: true,
  });
  const dm = buildChatPopup({ ...base, channelType: "DM", channelName: null, reason: "dm", author: { name: "Lan" } });
  assert.equal(dm.title, "Lan");
  assert.equal(dm.icon, APP_NOTIFY_ICON);
  assert.equal(buildChatPopup({ ...base, slot: { count: 3, lastAt: 0, authors: ["Lan"] } }).body, "3 tin nhắn mới");
  const many = buildChatPopup({ ...base, slot: { count: 2, lastAt: 0, authors: ["Lan", "Minh"] } });
  assert.equal(many.title, "#general");
  assert.equal(many.icon, APP_NOTIFY_ICON);
  assert.equal(buildChatPopup({ ...base, reason: "thread" }).body, "Trả lời chủ đề: Họp lúc 3h");
  assert.equal(buildChatPopup({ ...base, author: { name: "Lan", avatarUrl: "javascript:alert(1)" } }).icon, APP_NOTIFY_ICON);
});

test("buildSystemPopup: tiêu đề / nội dung rút gọn, link nội bộ hoặc http(s), còn lại về /notifications", () => {
  const popup = buildSystemPopup({ notificationId: "n1", title: "Bug được giao", message: "<b>APP-12</b> cần xử lý", link: "/spaces/s1" });
  assert.deepEqual(popup, {
    title: "Bug được giao",
    body: "APP-12 cần xử lý",
    tag: "notif:n1",
    url: "/spaces/s1",
    icon: APP_NOTIFY_ICON,
    renotify: false,
  });
  assert.equal(buildSystemPopup({ notificationId: "n2", link: "//evil.example" }).url, "/notifications");
  assert.equal(buildSystemPopup({ notificationId: "n3", link: "javascript:alert(1)" }).url, "/notifications");
  assert.equal(buildSystemPopup({ notificationId: "n4", link: "https://docs.example.com" }).url, "https://docs.example.com");
  assert.equal(buildSystemPopup({ notificationId: "n5" }).title, "Thông báo mới");
});

test("badgedTitle: thêm / thay / bỏ tiền tố (N), trần 99+", () => {
  assert.equal(badgedTitle("Ogs OS", 3), "(3) Ogs OS");
  assert.equal(badgedTitle("(3) Ogs OS", 5), "(5) Ogs OS");
  assert.equal(badgedTitle("(5) Ogs OS", 0), "Ogs OS");
  assert.equal(badgedTitle("Ogs OS", 150), "(99+) Ogs OS");
  assert.equal(badgedTitle("(99+) Ogs OS", 2), "(2) Ogs OS");
  assert.equal(badgedTitle("(Nháp) Kế hoạch", 1), "(1) (Nháp) Kế hoạch");
});

test("chatChannelIdFromPath", () => {
  assert.equal(chatChannelIdFromPath("/chat/abc"), "abc");
  assert.equal(chatChannelIdFromPath("/chat/abc/x"), "abc");
  assert.equal(chatChannelIdFromPath("/chat"), null);
  assert.equal(chatChannelIdFromPath("/spaces/abc"), null);
  assert.equal(chatChannelIdFromPath(null), null);
});
