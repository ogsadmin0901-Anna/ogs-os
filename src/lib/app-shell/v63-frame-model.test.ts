import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCOUNT_COMMON,
  ACCOUNT_NOTIFY_ROWS,
  CALENDAR_TABS,
  COMPANY_SETTINGS_LINKS,
  REMOVED_CALENDAR_VIEWS,
  accountMenuItems,
  activeCalendarTab,
  attendanceTabAllowed,
  canOpenMyTeam,
  feedbackTabAllowed,
  isWorkCalendarView,
  parseAttendanceTab,
  parseCalendarView,
  parseFeedbackTab,
  visibleAttendanceTabs,
  visibleFeedbackTabs,
} from "./v63-frame-model";
import { V63_ROLES } from "@/lib/rbac/v63-model";
import { ACCOUNT_MENU_SHORTCUTS, shortcutAction } from "./shell-ux-model";

// OGS-214 — khung V6.3 · 01: menu Account, thanh tab Lịch / Chấm công & OT / Gửi góp ý.

const COMMON = ["profile", "appearance", "language", "notifications", "shortcuts", "help", "logout"];

test("AC1 (OGS-373: mở lại Ngôn ngữ cạnh Giao diện): menu Account có 7 mục chung đúng thứ tự; mục thêm của vai nằm sau Phím tắt, trước Trợ giúp", () => {
  assert.deepEqual([...ACCOUNT_COMMON], COMMON);
  assert.deepEqual(accountMenuItems("ceo"), ["profile", "appearance", "language", "notifications", "shortcuts", "company-settings", "help", "logout"]);
  assert.deepEqual(accountMenuItems("mgr"), ["profile", "appearance", "language", "notifications", "shortcuts", "my-team", "help", "logout"]);
  assert.deepEqual(accountMenuItems("ppl"), ["profile", "appearance", "language", "notifications", "shortcuts", "staff-accounts", "help", "logout"]);
});

test("AC5: Commercial Staff, Finance và người chưa có vai V6.3 chỉ thấy 7 mục chung", () => {
  for (const role of ["staff", "fin", null] as const) assert.deepEqual(accountMenuItems(role), COMMON, String(role));
});

test("Team của tôi: chỉ Commercial Manager mở được", () => {
  for (const role of V63_ROLES) assert.equal(canOpenMyTeam(role), role === "mgr", role);
  assert.equal(canOpenMyTeam(null), false);
});

test("Cài đặt công ty (CEO): Hệ thống · Quyền theo vai trò · Agent Control — đúng key tab của /data-hub", () => {
  assert.deepEqual(
    COMPANY_SETTINGS_LINKS.map((l) => l.href),
    ["/data-hub", "/data-hub?tab=roles", "/data-hub?tab=agents", "/deleted"],
  );
});

test("Cài đặt thông báo: Giao việc · Chờ duyệt (khoá) · Nhắc hạn · Bình luận và nhắc tên (cột chat)", () => {
  assert.deepEqual(ACCOUNT_NOTIFY_ROWS.map((r) => r.key), ["assign", "approve", "due", "chat"]);
  assert.deepEqual(ACCOUNT_NOTIFY_ROWS.filter((r) => r.locked).map((r) => r.key), ["approve"]);
});

test("OGS-294 tab Lịch của Công việc: chỉ Tháng · Tuần; link cũ Board / Việc mở Tháng; ?view= cũ khác vẫn mở được, không sáng tab nào", () => {
  assert.deepEqual([...CALENDAR_TABS], ["calendar", "week"]);
  assert.equal(parseCalendarView(undefined), "calendar");
  assert.equal(parseCalendarView("calendar"), "calendar");
  assert.equal(parseCalendarView("week"), "week");
  assert.equal(parseCalendarView("time"), "work-week");
  for (const removed of REMOVED_CALENDAR_VIEWS) {
    assert.equal(parseCalendarView(removed), "calendar", removed);
    assert.equal(activeCalendarTab(parseCalendarView(removed)), "calendar", removed);
  }
  assert.equal(parseCalendarView("la"), "calendar");
  for (const old of ["hours", "work-week", "team", "tasks", "product", "waiting", "live"]) {
    assert.equal(parseCalendarView(old), old);
    assert.equal(activeCalendarTab(parseCalendarView(old)), null, old);
    assert.equal(isWorkCalendarView(parseCalendarView(old)), false, old);
  }
  assert.equal(activeCalendarTab("week"), "week");
  assert.equal(isWorkCalendarView("calendar"), true);
  assert.equal(isWorkCalendarView("week"), true);
});

test("AC8/AC9 Chấm công & OT: 4 tab đúng thứ tự, ẩn theo vai", () => {
  assert.deepEqual(visibleAttendanceTabs("staff"), ["mine", "my-ot"]);
  // OGS-272: Quản lý kinh doanh KHÔNG Gửi OT (Thiên An 26/12) — không có tab OT của tôi.
  assert.deepEqual(visibleAttendanceTabs("mgr"), ["mine", "ot-approve"]);
  assert.deepEqual(visibleAttendanceTabs("ppl"), ["mine", "ot-approve", "report", "settings"]);
  assert.deepEqual(visibleAttendanceTabs("ceo"), ["mine", "ot-approve", "report", "settings"]);
  assert.deepEqual(visibleAttendanceTabs("finppl"), ["mine", "ot-approve", "report", "settings"], "OGS-246: Tài chính & Nhân sự thấy Cài đặt chấm công");
  assert.deepEqual(visibleAttendanceTabs("fin"), ["mine"]);
  assert.deepEqual(visibleAttendanceTabs(null), ["mine"]);
  assert.equal(attendanceTabAllowed("report", "mgr"), false);
  assert.equal(attendanceTabAllowed("my-ot", "ceo"), false);
  // OGS-423 (D6): quản lý trực tiếp theo hồ sơ (không cần vai Quản lý) thấy Duyệt OT + Báo cáo team, không thấy Cài đặt.
  assert.deepEqual(visibleAttendanceTabs("staff", { directManager: true }), ["mine", "my-ot", "ot-approve", "report"]);
  assert.deepEqual(visibleAttendanceTabs("mgr", { directManager: true }), ["mine", "ot-approve", "report"]);
  assert.equal(attendanceTabAllowed("settings", "staff", { directManager: true }), false);
  assert.deepEqual(visibleAttendanceTabs("staff", { directManager: false }), ["mine", "my-ot"]);
  assert.equal(parseAttendanceTab("report"), "report");
  assert.equal(parseAttendanceTab("x"), "mine");
});

test("AC8/AC9 Gửi góp ý: 4 tab, Admin chỉ CEO; Hộp góp ý chỉ CEO/Admin (OGS-265)", () => {
  assert.deepEqual(visibleFeedbackTabs("ceo"), ["send", "mine", "inbox", "admin"]);
  for (const role of ["mgr", "staff", "fin", "ppl", "finppl", null] as const) {
    assert.deepEqual(visibleFeedbackTabs(role), ["send", "mine"], String(role));
    assert.equal(feedbackTabAllowed("inbox", role), false);
    assert.equal(feedbackTabAllowed("admin", role), false);
    // Quyền ADMIN hệ thống thấy Hộp góp ý, không thấy Quản trị (chỉ CEO).
    assert.deepEqual(visibleFeedbackTabs(role, true), ["send", "mine", "inbox"], String(role));
  }
  assert.equal(parseFeedbackTab("admin"), "admin");
  assert.equal(parseFeedbackTab(undefined), "send");
});

test("AC9: trang có tab ẩn theo vai chặn ở máy chủ (forbidden) khi mở link trực tiếp", () => {
  const read = (p: string) => readFileSync(new URL(`../../app/(dashboard)/${p}`, import.meta.url), "utf8");
  assert.match(read("attendance/page.tsx"), /if \(!attendanceTabAllowed\(tab, role, facts\)\) forbidden\(\);/);
  assert.match(read("feedback/page.tsx"), /if \(!feedbackTabAllowed\(tab, role, systemAdmin\)\) forbidden\(\);/);
  assert.match(read("team/page.tsx"), /if \(!canOpenMyTeam\(await v63RolesOf\(session\.user\.id\)\)\) forbidden\(\);/);
});

test("AC10: chữ mới có ở cả vi.json và en.json", () => {
  const load = (l: string) => JSON.parse(readFileSync(new URL(`../../../messages/${l}.json`, import.meta.url), "utf8"));
  const [vi, en] = [load("vi"), load("en")];
  for (const m of [vi, en]) {
    const acc = m.components.accountMenu;
    for (const k of [...COMMON, "company-settings", "my-team", "staff-accounts"]) assert.ok(acc.item[k], k);
    for (const r of ACCOUNT_NOTIFY_ROWS) assert.ok(acc.thongBao[r.key], r.key);
    for (const k of ["send", "mine", "inbox", "admin"]) assert.ok(m.app.dashboard.feedback.page[`tab${k[0].toUpperCase()}${k.slice(1)}`], k);
    for (const k of ["thang", "tuan"]) assert.ok(m.components.calendar.workWeek.calendarViewTabs[k], k);
    for (const k of ["tabMine", "tabMyOt", "tabOtApprove", "tabReport"]) assert.ok(m.components.attendance[k], k);
    assert.ok(m.components.dataHub.tabImport);
    assert.ok(m.components.mobileNav.taiKhoan);
  }
  assert.equal(vi.components.accountMenu.thongBao.chat, "Bình luận và nhắc tên");
  assert.equal(vi.components.accountMenu.thongBao.approve, "Chờ duyệt");
});

test("OGS-224 AC4: Phím tắt trong menu Account = 4 dòng lấy từ shell-ux-model, khớp phím app đang chạy, không còn \"Chưa chốt\"", () => {
  assert.deepEqual(
    ACCOUNT_MENU_SHORTCUTS.map((r) => [r.key, r.combos.map((c) => c.join(" "))]),
    [
      ["search", ["Ctrl K", "/"]],
      ["quickCreate", ["C"]],
      ["help", ["?"]],
      ["close", ["Esc"]],
    ],
  );
  const press = (key: string, ctrlKey = false) => shortcutAction({ key, ctrlKey, metaKey: false, altKey: false }, false);
  assert.equal(press("k", true), "search");
  assert.equal(press("/"), "search");
  assert.equal(press("c"), "quick-create");
  assert.equal(press("?"), "help");
  const menu = readFileSync(new URL("../../components/account/account-menu.tsx", import.meta.url), "utf8");
  assert.ok(menu.includes("ACCOUNT_MENU_SHORTCUTS.map("), "menu phải đọc danh sách từ shell-ux-model");
  assert.ok(!menu.includes("chuaChot"));
  const load = (l: string) => JSON.parse(readFileSync(new URL(`../../../messages/${l}.json`, import.meta.url), "utf8"));
  for (const l of ["vi", "en"]) {
    const phim = load(l).components.accountMenu.phim;
    for (const r of ACCOUNT_MENU_SHORTCUTS) assert.ok(phim[r.key], `${l}: ${r.key}`);
    assert.ok(phim.hoac);
    assert.equal(phim.chuaChot, undefined);
  }
});

test("OGS-224 AC2: chỉ Manager mở /team và gọi được API team (vai khác → 403)", () => {
  for (const role of V63_ROLES) assert.equal(canOpenMyTeam(role), role === "mgr", role);
  assert.equal(canOpenMyTeam(null), false);
  const api = readFileSync(new URL("../../app/api/team/route.ts", import.meta.url), "utf8");
  assert.match(api, /if \(!canOpenMyTeam\(await v63RolesOf\(session\.user\.id\)\)\) return NextResponse\.json\(\{ error: "Forbidden" \}, \{ status: 403/);
});
