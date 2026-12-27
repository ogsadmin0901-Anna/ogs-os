import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUIET_HOURS_MSG,
  UNSUPPORTED_PUSH_SERVICE,
  base64UrlToBytes,
  isAllowedPushEndpoint,
  webPushDeviceStatus,
  SENSITIVE_CHAT_TITLE,
  SENSITIVE_WORK_TITLE,
  buildChatWebPush,
  buildNotificationWebPush,
  cleanUserAgent,
  inQuietHours,
  isAgentRole,
  isGoneStatus,
  isSensitiveSpace,
  isWebPushNotificationType,
  normalizeQuietTime,
  parseQuietHours,
  parseVapidConfig,
  planChatWebPush,
  pushLine,
  pushUrlOf,
  redactMoney,
  vnMinuteOfDay,
  webPushSubscriptionSchema,
  type ChatWebPushCandidate,
} from "./web-push-model";
import type { ChatPushMessage } from "./chat-push-model";

// ---------- VAPID ----------

test("VAPID: đủ 3 biến đúng dạng → dùng; thiếu / sai → null (bỏ qua push)", () => {
  const ok = { VAPID_PUBLIC_KEY: "BPub_key-1", VAPID_PRIVATE_KEY: "priv_KEY-2", VAPID_SUBJECT: "mailto:ops@example.com" };
  assert.deepEqual(parseVapidConfig(ok), { publicKey: "BPub_key-1", privateKey: "priv_KEY-2", subject: "mailto:ops@example.com" });
  assert.equal(parseVapidConfig({ ...ok, VAPID_SUBJECT: "https://os.example.com" })?.subject, "https://os.example.com");
  assert.equal(parseVapidConfig({ ...ok, VAPID_PRIVATE_KEY: "" }), null);
  assert.equal(parseVapidConfig({ ...ok, VAPID_PUBLIC_KEY: undefined }), null);
  assert.equal(parseVapidConfig({ ...ok, VAPID_SUBJECT: "ops@example.com" }), null);
  assert.equal(parseVapidConfig({ ...ok, VAPID_PUBLIC_KEY: "abc=+/" }), null);
});

// ---------- Đăng ký ----------

test("đăng ký: cần endpoint https + 2 khoá base64url", () => {
  const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "BNc-x_1", auth: "a_b-C" } };
  assert.equal(webPushSubscriptionSchema.safeParse(sub).success, true);
  assert.equal(webPushSubscriptionSchema.safeParse({ ...sub, endpoint: "http://fcm.googleapis.com/x" }).success, false);
  assert.equal(webPushSubscriptionSchema.safeParse({ ...sub, endpoint: "javascript:alert(1)" }).success, false);
  assert.equal(webPushSubscriptionSchema.safeParse({ ...sub, keys: { p256dh: "", auth: "x" } }).success, false);
  assert.equal(webPushSubscriptionSchema.safeParse({ ...sub, keys: { p256dh: "a b", auth: "x" } }).success, false);
  assert.equal(webPushSubscriptionSchema.safeParse({ endpoint: `https://x.com/${"a".repeat(3000)}`, keys: sub.keys }).success, false);
});

test("đăng ký: chỉ nhận máy chủ push Google (fcm.googleapis.com) và Apple (*.push.apple.com)", () => {
  const keys = { p256dh: "BNc-x_1", auth: "a_b-C" };
  for (const ok of [
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://FCM.googleapis.com/wp/abc",
    "https://web.push.apple.com/QGx2abc",
    "https://api.push.apple.com/3/device/abc",
  ]) {
    assert.equal(isAllowedPushEndpoint(ok), true, ok);
    assert.equal(webPushSubscriptionSchema.safeParse({ endpoint: ok, keys }).success, true, ok);
  }
  for (const bad of [
    "https://updates.push.services.mozilla.com/wpush/v2/abc", // Firefox
    "https://wns2-par02p.notify.windows.com/w/?token=abc", // Edge
    "https://evil.com/fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.com/x",
    "https://evilfcm.googleapis.com/x",
    "https://push.apple.com/x",
    "https://evilpush.apple.com/x",
    "https://web.push.apple.com.evil.com/x",
    "https://fcm.googleapis.com:8443/x",
    "https://user:pw@fcm.googleapis.com/x",
    "https://fcm.googleapis.com@169.254.169.254/x",
    "https://127.0.0.1/x",
    "https://localhost/x",
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com/a b",
    "",
  ]) {
    assert.equal(isAllowedPushEndpoint(bad), false, bad);
    assert.equal(webPushSubscriptionSchema.safeParse({ endpoint: bad, keys }).success, false, bad);
  }
  const r = webPushSubscriptionSchema.safeParse({ endpoint: "https://updates.push.services.mozilla.com/x", keys });
  assert.equal(r.success ? null : r.error.issues[0]?.message, UNSUPPORTED_PUSH_SERVICE);
});

test("user agent: bỏ ký tự điều khiển, cắt 500 ký tự", () => {
  assert.equal(cleanUserAgent("Mozilla\n/5.0 "), "Mozilla /5.0");
  assert.equal(cleanUserAgent(""), null);
  assert.equal(cleanUserAgent(42), null);
  assert.equal(cleanUserAgent("a".repeat(900))?.length, 500);
});

test("404 / 410 → xoá đăng ký; lỗi khác giữ", () => {
  assert.equal(isGoneStatus(404), true);
  assert.equal(isGoneStatus(410), true);
  assert.equal(isGoneStatus(500), false);
  assert.equal(isGoneStatus(429), false);
  assert.equal(isGoneStatus(undefined), false);
});

test("không gửi cho tài khoản Agent (vai trò SYSTEM)", () => {
  assert.equal(isAgentRole("SYSTEM"), true);
  assert.equal(isAgentRole("ADMIN"), false);
  assert.equal(isAgentRole(null), false);
});

// ---------- Giờ yên lặng ----------

test("giờ yên lặng: chuẩn hoá HH:mm", () => {
  assert.equal(normalizeQuietTime("7:05"), "07:05");
  assert.equal(normalizeQuietTime(" 22:00 "), "22:00");
  assert.equal(normalizeQuietTime(""), null);
  assert.equal(normalizeQuietTime(null), null);
  assert.equal(normalizeQuietTime("24:00"), undefined);
  assert.equal(normalizeQuietTime("12:60"), undefined);
  assert.equal(normalizeQuietTime("1200"), undefined);
  assert.equal(normalizeQuietTime(12), undefined);
});

test("giờ yên lặng: cả hai trống = tắt; thiếu 1 / bằng nhau / sai → lỗi", () => {
  assert.deepEqual(parseQuietHours("22:00", "7:00"), { ok: true, start: "22:00", end: "07:00" });
  assert.deepEqual(parseQuietHours("", ""), { ok: true, start: null, end: null });
  assert.deepEqual(parseQuietHours(null, undefined), { ok: true, start: null, end: null });
  assert.deepEqual(parseQuietHours("22:00", ""), { ok: false, error: QUIET_HOURS_MSG.both });
  assert.deepEqual(parseQuietHours("08:00", "08:00"), { ok: false, error: QUIET_HOURS_MSG.same });
  assert.deepEqual(parseQuietHours("25:00", "07:00"), { ok: false, error: QUIET_HOURS_MSG.invalid });
});

/** Giờ Việt Nam hh:mm ngày 25/12/2026 → thời điểm UTC. */
const vn = (hhmm: string) => new Date(Date.UTC(2026, 11, 25, Number(hhmm.slice(0, 2)) - 7, Number(hhmm.slice(3))));

test("giờ yên lặng tính theo giờ Việt Nam", () => {
  assert.equal(vnMinuteOfDay(vn("00:30")), 30);
  assert.equal(vnMinuteOfDay(new Date("2026-12-25T17:00:00Z")), 0); // 00:00 ngày 26 giờ VN
  assert.equal(vnMinuteOfDay(new Date("2026-12-25T01:15:00Z")), 8 * 60 + 15);
});

test("giờ yên lặng qua đêm 22:00 → 07:00: tính 22:00, không tính 07:00", () => {
  for (const t of ["22:00", "23:59", "00:00", "03:00", "06:59"]) assert.equal(inQuietHours("22:00", "07:00", vn(t)), true, t);
  for (const t of ["07:00", "12:00", "21:59"]) assert.equal(inQuietHours("22:00", "07:00", vn(t)), false, t);
});

test("giờ yên lặng trong ngày 12:00 → 13:30", () => {
  assert.equal(inQuietHours("12:00", "13:30", vn("12:00")), true);
  assert.equal(inQuietHours("12:00", "13:30", vn("13:29")), true);
  assert.equal(inQuietHours("12:00", "13:30", vn("13:30")), false);
  assert.equal(inQuietHours("12:00", "13:30", vn("11:59")), false);
});

test("giờ yên lặng không đặt / bằng nhau / sai dạng → không chặn", () => {
  assert.equal(inQuietHours(null, null, vn("23:00")), false);
  assert.equal(inQuietHours("22:00", null, vn("23:00")), false);
  assert.equal(inQuietHours("22:00", "22:00", vn("22:00")), false);
  assert.equal(inQuietHours("abc", "07:00", vn("03:00")), false);
});

// ---------- Loại được đẩy ----------

test("loại đẩy: giao việc, hạn việc, gửi duyệt, yêu cầu sửa, góp ý; còn lại không", () => {
  for (const t of ["task_assigned", "bug_assigned", "goal_action_assigned", "deadline_reminder", "task_reminder", "task_review_request", "task_review_changes", "feedback_submitted", "feedback_reply", "feedback_status"]) {
    assert.equal(isWebPushNotificationType(t), true, t);
  }
  for (const t of ["workitem_comment", "mention", "task_review_approved", "admin_message", "intake_accepted", "xyz"]) {
    assert.equal(isWebPushNotificationType(t), false, t);
  }
});

test("space HR / FIN: loại HR_FIN hoặc mã HR / FIN", () => {
  assert.equal(isSensitiveSpace({ type: "HR_FIN", key: "OPS" }), true);
  assert.equal(isSensitiveSpace({ type: "SCRUM", key: "FIN" }), true);
  assert.equal(isSensitiveSpace({ type: "SCRUM", key: "hr" }), true);
  assert.equal(isSensitiveSpace({ type: "SCRUM", key: "OGS" }), false);
  assert.equal(isSensitiveSpace(null), false);
});

// ---------- Nội dung ----------

test("không bao giờ có số tiền", () => {
  assert.equal(redactMoney("Thanh toán 1.500.000đ cho NCC"), "Thanh toán ••• cho NCC");
  assert.equal(redactMoney("Lương 15 triệu, thưởng 2,5tr"), "Lương •••, thưởng •••");
  assert.equal(redactMoney("Chi $1,200 và 300k"), "Chi ••• và •••");
  assert.equal(redactMoney("Tổng 2,000,000 VND"), "Tổng •••");
  assert.equal(redactMoney("Chuyển 1500000 hôm nay"), "Chuyển ••• hôm nay");
  assert.equal(redactMoney("Giá 50 USD"), "Giá •••");
  // Không đụng mã việc, ngày, giờ, số nhỏ.
  assert.equal(redactMoney("TASK-0012 hạn 25/12 lúc 10:30, còn 3 việc"), "TASK-0012 hạn 25/12 lúc 10:30, còn 3 việc");
  assert.equal(redactMoney("Đi họp 2 đi"), "Đi họp 2 đi");
});

test("1 dòng ≤ 80 ký tự, bỏ HTML / markdown", () => {
  const line = pushLine(`<p>**Chào** ${"a".repeat(200)}</p>`);
  assert.equal(Array.from(line).length, 80);
  assert.ok(line.startsWith("Chào a"));
  assert.ok(line.endsWith("…"));
  assert.equal(pushLine(null), "");
});

test("link: chỉ đường dẫn nội bộ, còn lại → trang Thông báo", () => {
  assert.equal(pushUrlOf("/spaces/OGS/work-items/abc"), "/spaces/OGS/work-items/abc");
  assert.equal(pushUrlOf("//evil.com"), "/notifications");
  assert.equal(pushUrlOf("/\\evil.com"), "/notifications");
  assert.equal(pushUrlOf("https://evil.com"), "/notifications");
  assert.equal(pushUrlOf(null), "/notifications");
});

test("push việc: tiêu đề + 1 dòng; bấm mở đúng việc; tag theo thông báo", () => {
  const p = buildNotificationWebPush({
    id: "n1",
    type: "task_assigned",
    title: "Được giao: Lập báo giá 12.000.000đ",
    message: "An giao việc này cho bạn",
    link: "/spaces/OGS/work-items/w1",
    workItemId: "w1",
    sensitive: false,
  });
  assert.deepEqual(p, {
    title: "Được giao: Lập báo giá •••",
    body: "An giao việc này cho bạn",
    url: "/spaces/OGS/work-items/w1",
    tag: "notif:n1",
    icon: "/pwa-192.png",
  });
  assert.equal(buildNotificationWebPush({ type: "task_assigned", title: "A", message: "", workItemId: "w1", sensitive: false }).tag, "notif:task_assigned:w1");
});

test("push việc space HR / FIN: chỉ 'Bạn có việc mới', không có dòng nội dung", () => {
  const p = buildNotificationWebPush({ id: "n1", type: "task_assigned", title: "Được giao: Lương tháng 12", message: "An giao việc", link: "/spaces/HR/work-items/w1", sensitive: true });
  assert.equal(p.title, SENSITIVE_WORK_TITLE);
  assert.equal(p.body, "");
  assert.equal(p.url, "/spaces/HR/work-items/w1");
});

test("push chat: 'Thu Trang nhắn bạn' + đầu tin; nhóm: 'nhắc bạn · #kênh'; HR / FIN: câu chung", () => {
  const base = { channelId: "c 1", channelName: "kho", content: "Gửi anh 2 triệu nhé", authorName: "Thu Trang", reason: "dm" as const, sensitive: false };
  const dm = buildChatWebPush({ ...base, channelType: "DM" });
  assert.equal(dm.title, "Thu Trang nhắn bạn");
  assert.equal(dm.body, "Gửi anh ••• nhé");
  assert.equal(dm.url, "/chat/c%201");
  assert.equal(dm.tag, "chat:c 1");
  const group = buildChatWebPush({ ...base, channelType: "PRIVATE", reason: "mention", content: "@An xem giúp" });
  assert.equal(group.title, "Thu Trang nhắc bạn · #kho");
  assert.equal(group.body, "@An xem giúp");
  const hr = buildChatWebPush({ ...base, channelType: "PRIVATE", reason: "mention", sensitive: true });
  assert.equal(hr.title, SENSITIVE_CHAT_TITLE);
  assert.equal(hr.body, "");
  assert.equal(buildChatWebPush({ ...base, channelType: "DM", content: "", attachments: [{ kind: "IMAGE" }] }).body.length > 0, true);
});

// ---------- Ai nhận push Chat ----------

const msg = (over: Partial<ChatPushMessage>): ChatPushMessage => ({
  id: "m1",
  channelId: "c1",
  channelName: "kho",
  channelType: "PRIVATE",
  parentId: null,
  content: "Chào cả nhà",
  author: { id: "u_lan", name: "Lan" },
  attachments: [],
  ...over,
});
const cand = (userId: string, name: string, over: Partial<ChatWebPushCandidate> = {}): ChatWebPushCandidate => ({
  userId,
  name,
  isMember: true,
  chatEnabled: true,
  ...over,
});

test("chat: tin riêng → người kia; không gửi cho người gửi", () => {
  const plan = planChatWebPush(msg({ channelType: "DM", channelName: null }), [cand("u_lan", "Lan"), cand("u_an", "An")], false);
  assert.deepEqual(plan.map((p) => p.userId), ["u_an"]);
  assert.equal(plan[0].payload.title, "Lan nhắn bạn");
});

test("chat: tin nhóm thường không đẩy; nhóm có nhắc tên → chỉ người được nhắc", () => {
  assert.deepEqual(planChatWebPush(msg({}), [cand("u_an", "An"), cand("u_binh", "Bình")], false), []);
  const plan = planChatWebPush(msg({ content: "@An xem giúp" }), [cand("u_an", "An"), cand("u_binh", "Bình"), cand("u_an", "An")], false);
  assert.deepEqual(plan.map((p) => p.userId), ["u_an"]);
});

test("chat: @all → mọi thành viên; trả lời luồng không nhắc tên → không đẩy", () => {
  const all = planChatWebPush(msg({ content: "@all họp nhé" }), [cand("u_an", "An"), cand("u_binh", "Bình")], false);
  assert.deepEqual(all.map((p) => p.userId), ["u_an", "u_binh"]);
  const thread = planChatWebPush(msg({ parentId: "m0", threadUserIds: ["u_an"] }), [cand("u_an", "An")], false);
  assert.deepEqual(thread, []);
});

test("chat: tắt công tắc 'Chat' → không đẩy", () => {
  const plan = planChatWebPush(msg({ channelType: "DM" }), [cand("u_an", "An", { chatEnabled: false })], false);
  assert.deepEqual(plan, []);
});

test("chat: kênh HR / FIN → câu chung", () => {
  const plan = planChatWebPush(msg({ channelType: "DM" }), [cand("u_an", "An")], true);
  assert.equal(plan[0].payload.title, SENSITIVE_CHAT_TITLE);
  assert.equal(plan[0].payload.body, "");
});

// ---------- Trạng thái máy ----------

const facts = { configured: true, ios: false, standalone: false, hasPush: true, permission: "default" as const, subscribed: false };

test("trạng thái máy: chưa cấu hình / iPhone chưa cài / không hỗ trợ / bị chặn / đã bật / chưa bật", () => {
  assert.equal(webPushDeviceStatus({ ...facts, configured: false }), "notConfigured");
  assert.equal(webPushDeviceStatus({ ...facts, ios: true, hasPush: false, permission: "unsupported" }), "needInstall");
  assert.equal(webPushDeviceStatus({ ...facts, ios: true, standalone: true, hasPush: false, permission: "unsupported" }), "unsupported");
  assert.equal(webPushDeviceStatus({ ...facts, ios: true, standalone: true }), "off");
  assert.equal(webPushDeviceStatus({ ...facts, hasPush: false }), "unsupported");
  assert.equal(webPushDeviceStatus({ ...facts, permission: "denied" }), "blocked");
  assert.equal(webPushDeviceStatus({ ...facts, permission: "granted", subscribed: true }), "on");
  assert.equal(webPushDeviceStatus({ ...facts, permission: "granted", subscribed: false }), "off");
  assert.equal(webPushDeviceStatus({ ...facts, permission: "default", subscribed: true }), "off");
});

test("khoá VAPID base64url → byte", () => {
  assert.deepEqual([...base64UrlToBytes("AQID_-8")], [1, 2, 3, 255, 239]);
});
