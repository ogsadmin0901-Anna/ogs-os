import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APPROVE_TYPES,
  ASSIGN_TYPES,
  assignNotice,
  assignRecipient,
  CHAT_TYPES,
  chunkIds,
  combineItemFilters,
  DUE_TYPES,
  groupEnabled,
  groupNotificationsByDay,
  isSameOrigin,
  itemVisibleWhere,
  notificationContext,
  notificationGroupOf,
  notificationItemWhere,
  notificationItemsInWhere,
  NOTIFICATION_SETTINGS_MSG,
  parseGroupParam,
  parseLimitParam,
  parsePageFilter,
  parseSettingsPatch,
  reviewNotice,
  reviewRecipient,
  toNotificationApi,
  toSettingsApi,
  workItemIdFromLink,
  type NotificationViewer,
} from "./notification-model";

test("nhóm theo loại chi tiết (spec mục 6)", () => {
  assert.equal(notificationGroupOf("workitem_comment"), "chat");
  assert.equal(notificationGroupOf("mention"), "chat");
  assert.equal(notificationGroupOf("bug_assigned"), "assign");
  assert.equal(notificationGroupOf("task_assigned"), "assign");
  assert.equal(notificationGroupOf("task_review_request"), "approve");
  assert.equal(notificationGroupOf("intake_declined"), "approve");
  assert.equal(notificationGroupOf("deadline_reminder"), "due");
  assert.equal(notificationGroupOf("task_reminder"), "due");
  assert.equal(notificationGroupOf("admin_message"), "system");
  assert.equal(notificationGroupOf("status_changed"), "system");
  assert.equal(notificationGroupOf("loai_moi_chua_biet"), "system");
});

test("file SQL đổi dữ liệu cũ dùng đúng bảng loại → nhóm như code", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "..", "prisma", "sql", "2026-12-19-ogs180-notifications.sql"), "utf8");
  const typesOf = (group: string) => {
    const m = new RegExp(`SET "category" = '${group}'[\\s\\S]*?"type" IN \\(([^)]*)\\)`).exec(sql);
    assert.ok(m, `thiếu câu UPDATE nhóm ${group}`);
    return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]).sort();
  };
  assert.deepEqual(typesOf("chat"), [...CHAT_TYPES].sort());
  assert.deepEqual(typesOf("assign"), [...ASSIGN_TYPES].sort());
  assert.deepEqual(typesOf("approve"), [...APPROVE_TYPES].sort());
  assert.deepEqual(typesOf("due"), [...DUE_TYPES].sort());
  assert.ok(!/\bBEGIN\s*;|\bCOMMIT\b|^\\/m.test(sql), "file SQL không tự BEGIN / COMMIT, không lệnh psql");
});

test("?type= lọc nhóm: trống / all = mọi nhóm, nhóm lạ = lỗi", () => {
  assert.deepEqual(parseGroupParam(null), { ok: true, group: null });
  assert.deepEqual(parseGroupParam(""), { ok: true, group: null });
  assert.deepEqual(parseGroupParam("all"), { ok: true, group: null });
  assert.deepEqual(parseGroupParam("assign"), { ok: true, group: "assign" });
  assert.deepEqual(parseGroupParam(" due "), { ok: true, group: "due" });
  assert.deepEqual(parseGroupParam("ASSIGN"), { ok: false });
  assert.deepEqual(parseGroupParam("bug_assigned"), { ok: false });
});

test("?limit=: mặc định 50, 1..100, sai → null", () => {
  assert.equal(parseLimitParam(null), 50);
  assert.equal(parseLimitParam("10"), 10);
  assert.equal(parseLimitParam("100"), 100);
  assert.equal(parseLimitParam("0"), null);
  assert.equal(parseLimitParam("101"), null);
  assert.equal(parseLimitParam("abc"), null);
  assert.equal(parseLimitParam("-1"), null);
});

test("cài đặt: chưa có dòng = bật hết; approve / system luôn bật", () => {
  assert.equal(groupEnabled(null, "assign"), true);
  assert.equal(groupEnabled({ assign: false, due: true, chat: true }, "assign"), false);
  assert.equal(groupEnabled({ assign: false, due: false, chat: false }, "approve"), true);
  assert.equal(groupEnabled({ assign: false, due: false, chat: false }, "system"), true);
  assert.equal(groupEnabled({ assign: true, due: false, chat: true }, "due"), false);
  assert.deepEqual(toSettingsApi(null), { approve: true, assign: true, due: true, chat: true, system: true, updated_at: null });
});

test("PATCH cài đặt: tắt approve / system, khoá lạ, giá trị sai, thân trống → lỗi", () => {
  assert.deepEqual(parseSettingsPatch({ assign: false }), { ok: true, patch: { assign: false } });
  assert.deepEqual(parseSettingsPatch({ due: true, chat: false }), { ok: true, patch: { due: true, chat: false } });
  assert.deepEqual(parseSettingsPatch({ approve: true, assign: true }), { ok: true, patch: { assign: true } });
  assert.deepEqual(parseSettingsPatch({ approve: false }), { ok: false, error: NOTIFICATION_SETTINGS_MSG.locked });
  assert.deepEqual(parseSettingsPatch({ system: false }), { ok: false, error: NOTIFICATION_SETTINGS_MSG.locked });
  assert.deepEqual(parseSettingsPatch({ system: "false" }), { ok: false, error: NOTIFICATION_SETTINGS_MSG.locked });
  assert.deepEqual(parseSettingsPatch({ email: true }), { ok: false, error: NOTIFICATION_SETTINGS_MSG.unknownKey });
  assert.deepEqual(parseSettingsPatch({ assign: "false" }), { ok: false, error: NOTIFICATION_SETTINGS_MSG.notBoolean });
  assert.deepEqual(parseSettingsPatch({}), { ok: false, error: NOTIFICATION_SETTINGS_MSG.empty });
});

test("id việc trong link", () => {
  assert.equal(workItemIdFromLink("/spaces/sp1/work-items/abc123"), "abc123");
  assert.equal(workItemIdFromLink("/spaces/sp1/work-items/abc123?tab=comments"), "abc123");
  assert.equal(workItemIdFromLink("/spaces/sp1/work-items/abc123#c1"), "abc123");
  assert.equal(workItemIdFromLink("/my-work/abc123"), "abc123");
  assert.equal(workItemIdFromLink("/my-work/"), null);
  assert.equal(workItemIdFromLink("/spaces/sp1/bugs"), null);
  assert.equal(workItemIdFromLink("/bugs/abc"), null);
  assert.equal(workItemIdFromLink("/spaces/sp1/work-items/"), null);
  assert.equal(workItemIdFromLink(null), null);
});

test("ngữ cảnh 'Tên space · mã'", () => {
  assert.equal(notificationContext("Ogs OS", "TASK-0012"), "Ogs OS · TASK-0012");
  assert.equal(notificationContext("Ogs OS", ""), "Ogs OS");
  assert.equal(notificationContext(null, "OGS-180"), "OGS-180");
  assert.equal(notificationContext(" ", null), null);
  assert.equal(notificationContext("x".repeat(300), "A")!.length, 255);
});

test("giao việc: báo người làm mới, tự giao cho mình / không đổi người → không báo (AC1)", () => {
  assert.equal(assignRecipient({ actorId: "a", prevAssigneeId: null, nextAssigneeId: "b" }), "b");
  assert.equal(assignRecipient({ actorId: "a", prevAssigneeId: "c", nextAssigneeId: "b" }), "b");
  assert.equal(assignRecipient({ actorId: "a", prevAssigneeId: null, nextAssigneeId: "a" }), null);
  assert.equal(assignRecipient({ actorId: "a", prevAssigneeId: "b", nextAssigneeId: "b" }), null);
  assert.equal(assignRecipient({ actorId: "a", prevAssigneeId: "b", nextAssigneeId: null }), null);
});

test("đến lượt duyệt: vào Chờ duyệt hoặc đổi người duyệt khi đang Chờ duyệt (AC2)", () => {
  const base = { actorId: "a", prevStatus: "IN_PROGRESS", nextStatus: "IN_REVIEW", prevReviewerId: "b", nextReviewerId: "b" };
  assert.equal(reviewRecipient(base), "b");
  assert.equal(reviewRecipient({ ...base, prevStatus: null }), "b");
  assert.equal(reviewRecipient({ ...base, prevStatus: "IN_REVIEW" }), null);
  assert.equal(reviewRecipient({ ...base, prevStatus: "IN_REVIEW", nextReviewerId: "c" }), "c");
  assert.equal(reviewRecipient({ ...base, nextReviewerId: "a" }), null);
  assert.equal(reviewRecipient({ ...base, nextReviewerId: null }), null);
  assert.equal(reviewRecipient({ ...base, nextStatus: "DONE" }), null);
});

test("chữ thông báo giao việc / duyệt", () => {
  assert.deepEqual(assignNotice("An", "Làm báo cáo"), { title: "Được giao: Làm báo cáo", message: "An giao việc này cho bạn" });
  assert.deepEqual(reviewNotice("An", "Làm báo cáo"), { title: "Chờ bạn duyệt: Làm báo cáo", message: "An gửi việc này cho bạn duyệt" });
  assert.equal(assignNotice("An", "x".repeat(400)).title.length, 255);
});

const viewer = (over: Partial<NotificationViewer> = {}): NotificationViewer => ({
  userId: "u1",
  isAdmin: false,
  isBot: false,
  managedSpaceIds: [],
  ...over,
});

test("lọc quyền theo việc: Admin thấy hết; người thường lọc HR & FIN + dự án Riêng tư (AC6)", () => {
  assert.deepEqual(itemVisibleWhere(viewer({ isAdmin: true })), {});
  assert.deepEqual(notificationItemWhere(viewer({ isAdmin: true })), {});

  const where = itemVisibleWhere(viewer({ managedSpaceIds: ["sp9"] }));
  const text = JSON.stringify(where);
  // HR & FIN: không phải HR_FIN, hoặc là thành viên space.
  assert.ok(text.includes('"type":{"not":"HR_FIN"}'));
  assert.ok(text.includes('"members":{"some":{"userId":"u1"}}'));
  // Dự án Riêng tư mà người này không xem được — xét cả việc (Epic) lẫn việc cha.
  assert.ok(text.includes('"visibility":"PRIVATE"'));
  assert.ok(text.includes('"projectGroup"'));
  assert.ok(text.includes('"parent"'));
  assert.ok(text.includes('{"parentId":null}'), "việc không có cha không bị loại nhầm (NULL IN …)");
  assert.ok(text.includes('"spaceId":{"in":["sp9"]}'), "Quản lý space xem được dự án Riêng tư trong space mình");

  const notif = notificationItemWhere(viewer());
  assert.deepEqual((notif.OR as unknown[])[0], { workItemId: null }, "thông báo không gắn việc luôn hiện");
});

test("bot không bao giờ thấy việc HR & FIN, kể cả khi là thành viên", () => {
  const where = itemVisibleWhere(viewer({ isBot: true, isAdmin: true }));
  assert.deepEqual((where.AND as unknown[])[0], { OR: [{ spaceId: null }, { space: { type: { not: "HR_FIN" } } }] });
});

test("dữ liệu API: type = nhóm, kind = loại chi tiết, read_at ISO", () => {
  const createdAt = new Date("2026-12-19T02:00:00.000Z");
  const readAt = new Date("2026-12-19T03:00:00.000Z");
  const out = toNotificationApi({
    id: "n1", type: "task_assigned", category: "assign", title: "Được giao: A", message: "An giao việc này cho bạn",
    context: "Ogs OS · TASK-0001", link: "/spaces/s/work-items/w", read: true, readAt, createdAt,
  });
  assert.deepEqual(out, {
    id: "n1", type: "assign", kind: "task_assigned", title: "Được giao: A", message: "An giao việc này cho bạn",
    context: "Ogs OS · TASK-0001", link: "/spaces/s/work-items/w", read: true, read_at: readAt.toISOString(), created_at: createdAt.toISOString(),
  });
});

test("cùng nguồn cho POST / PATCH", () => {
  assert.equal(isSameOrigin(null, "os.ogs.vn"), true);
  assert.equal(isSameOrigin("https://os.ogs.vn", "os.ogs.vn"), true);
  assert.equal(isSameOrigin("https://evil.example", "os.ogs.vn"), false);
  assert.equal(isSameOrigin("https://os.ogs.vn", null), false);
  assert.equal(isSameOrigin("không phải url", "os.ogs.vn"), false);
});

// ---------- OGS-254: trang Thông báo theo Mockup V6.3 ----------

test("OGS-254 AC2: ?type=unread chỉ trang dùng — lọc chưa đọc; giá trị lạ trên trang → Tất cả", () => {
  assert.deepEqual(parsePageFilter("unread"), { filter: "unread", group: null, unreadOnly: true });
  assert.deepEqual(parsePageFilter("approve"), { filter: "approve", group: "approve", unreadOnly: false });
  assert.deepEqual(parsePageFilter(null), { filter: "all", group: null, unreadOnly: false });
  assert.deepEqual(parsePageFilter("all"), { filter: "all", group: null, unreadOnly: false });
  assert.deepEqual(parsePageFilter("lung-tung"), { filter: "all", group: null, unreadOnly: false });
});

test("OGS-254 AC5: API vẫn từ chối type lạ, kể cả unread (chip Chưa đọc chỉ của trang)", () => {
  assert.deepEqual(parseGroupParam("unread"), { ok: false });
  assert.deepEqual(parseGroupParam("lung-tung"), { ok: false });
  assert.deepEqual(parseGroupParam("chat"), { ok: true, group: "chat" });
});

test("OGS-254 AC3: chia theo ngày giờ VN — Hôm nay, Hôm qua, rồi dd/mm/yyyy", () => {
  // now = 24/12/2026 08:00 giờ VN (01:00 UTC).
  const now = new Date("2026-12-24T01:00:00Z");
  const rows = [
    { id: "a", createdAt: new Date("2026-12-24T00:30:00Z") }, // 24/12 07:30 VN
    { id: "b", createdAt: new Date("2026-12-23T17:05:00Z") }, // 24/12 00:05 VN — vẫn hôm nay dù UTC là 23/12
    { id: "c", createdAt: new Date("2026-12-23T16:55:00Z") }, // 23/12 23:55 VN
    { id: "d", createdAt: new Date("2026-12-22T03:00:00Z") }, // 22/12 VN
    { id: "e", createdAt: new Date("2026-01-05T10:00:00Z") }, // 05/01/2026 VN
  ];
  const sections = groupNotificationsByDay(rows, now);
  assert.deepEqual(
    sections.map((s) => [s.kind, s.date, s.items.map((r) => r.id).join("")]),
    [
      ["today", "24/12/2026", "ab"],
      ["yesterday", "23/12/2026", "c"],
      ["date", "22/12/2026", "d"],
      ["date", "05/01/2026", "e"],
    ],
  );
  assert.deepEqual(groupNotificationsByDay([], now), []);
});

test("OGS-254: ngày tạo dạng chuỗi ISO (dữ liệu qua mạng) vẫn chia đúng; qua năm mới vẫn nhận Hôm qua", () => {
  const now = new Date("2027-01-01T02:00:00Z"); // 01/01/2027 09:00 VN
  const sections = groupNotificationsByDay([{ createdAt: "2026-12-31T10:00:00Z" }], now);
  assert.equal(sections[0].kind, "yesterday");
  assert.equal(sections[0].date, "31/12/2026");
});

test("OGS-254 AC1/AC4: trang bỏ khung hẹp + bỏ 'Xoá đã đọc'; chuông giữ 'Xoá đã đọc', không có chip Chưa đọc", () => {
  const root = join(__dirname, "..", "..", "..");
  const read = (rel: string) => readFileSync(join(root, rel), "utf8");
  const page = read("src/app/(dashboard)/notifications/page.tsx");
  assert.doesNotMatch(page, /max-w-2xl|mx-auto/);
  const list = read("src/components/notifications/notification-list.tsx");
  assert.doesNotMatch(list, /deleteReadNotifications|xoaDaDoc/);
  assert.match(list, /unreadCount=\{unreadCount\}/);
  const bell = read("src/components/notifications/notification-bell.tsx");
  assert.match(bell, /deleteReadNotifications/);
  assert.doesNotMatch(bell, /unreadCount=/);
  const vi = JSON.parse(read("messages/vi.json"));
  assert.equal(vi.components.notifications.notificationGroupFilter.nhom.approve, "Phê duyệt");
  assert.equal(vi.app.dashboard.notifications.page.moTa, "Chuông trong app. Push điện thoại là tùy chọn.");
});

test("OGS-291: lọc thông báo theo danh sách việc còn xem được (tìm trước id, không câu con theo từng thông báo)", () => {
  // Gộp điều kiện trên việc: bỏ phần rỗng / null; không còn gì → null (không lọc theo việc).
  assert.equal(combineItemFilters([null, {}, undefined]), null);
  assert.deepEqual(combineItemFilters([{ spaceId: { notIn: ["s1"] } }, null]), { spaceId: { notIn: ["s1"] } });
  assert.deepEqual(combineItemFilters([{ assigneeId: "u" }, { reporterId: "u" }]), { AND: [{ assigneeId: "u" }, { reporterId: "u" }] });
  // Không việc nào còn xem được → chỉ giữ thông báo không gắn việc.
  assert.deepEqual(notificationItemsInWhere([]), { workItemId: null });
  assert.deepEqual(notificationItemsInWhere(["w1", "w2"]), { OR: [{ workItemId: null }, { workItemId: { in: ["w1", "w2"] } }] });
  assert.deepEqual(chunkIds([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunkIds([], 2), []);
  // Admin thấy hết → itemVisibleWhere rỗng → không cần lọc theo việc.
  const admin: NotificationViewer = { userId: "a", isAdmin: true, isBot: false, managedSpaceIds: [] };
  assert.equal(combineItemFilters([itemVisibleWhere(admin), null]), null);
  // Luật ẩn theo quyền giữ nguyên: người thường vẫn lọc đúng điều kiện itemVisibleWhere cũ.
  const staff: NotificationViewer = { userId: "u", isAdmin: false, isBot: false, managedSpaceIds: [] };
  assert.deepEqual(combineItemFilters([itemVisibleWhere(staff)]), itemVisibleWhere(staff));
});

test("OGS-291: chuông, trang, API, cột Việc của tôi vẫn đọc qua 1 hàm lọc; trang Thông báo có giới hạn chờ + màn lỗi Thử lại", () => {
  const read = (rel: string) => readFileSync(join(__dirname, "..", "..", "..", rel), "utf8");
  const vis = read("src/lib/notification-visibility.ts");
  assert.match(vis, /notificationWorkItemWhereFor\(reader\.id, reader\.role\)/);
  assert.match(vis, /notificationItemsInWhere\(await visibleItemIdsOf\(reader\.id, itemFilter\)\)/);
  assert.match(vis, /where: \{ userId, workItemId: \{ not: null \} \}/);
  const page = read("src/app/(dashboard)/notifications/page.tsx");
  assert.match(page, /withTimeout\(/);
  assert.match(read("src/app/(dashboard)/notifications/error.tsx"), /onRetry/);
  assert.match(read("src/app/(dashboard)/notifications/loading.tsx"), /onRetry/);
});
