import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FAB_EDGE,
  FAB_SIZE,
  PANEL_DEFAULT_WIDTH,
  PANEL_MIN_WIDTH,
  clampPanelWidth,
  feedbackFabRight,
  isWideContentPath,
  isTypingTarget,
  mobileTabs,
  nextRowIndex,
  nextSort,
  parseHiddenColumns,
  parsePanelWidth,
  parseSidebarCollapsed,
  pullDistance,
  shortcutAction,
  sortRows,
} from "./shell-ux-model";

const NAV = [
  { key: "my-work" as const, href: "/calendar?view=tasks" },
  { key: "crm" as const, href: "/spaces/s1/customers" },
  { key: "projects" as const, href: "/spaces/s2/projects" },
  { key: "chat" as const, href: "/chat" },
];

test("mobileTabs (OGS-113): đủ 5 mục theo thứ tự Trang chủ · Việc của tôi · Dự án · Khách hàng · Thông báo", () => {
  const tabs = mobileTabs(NAV, "crm", "/spaces/s1/customers");
  assert.deepEqual(tabs.map((t) => t.key), ["home", "my-work", "projects", "crm", "notifications"]);
  assert.equal(tabs[0].href, null);
  assert.equal(tabs[2].href, "/spaces/s2/projects");
  assert.equal(tabs[3].href, "/spaces/s1/customers");
  assert.deepEqual(tabs.filter((t) => t.active).map((t) => t.key), ["crm"]);
});

test("mobileTabs: trang thông báo sáng Thông báo; trang khác (09 Chat) sáng Trang chủ; menu chính mở → chỉ Trang chủ sáng", () => {
  assert.deepEqual(mobileTabs(NAV, null, "/notifications").filter((t) => t.active).map((t) => t.key), ["notifications"]);
  assert.deepEqual(mobileTabs(NAV, "chat", "/chat").filter((t) => t.active).map((t) => t.key), ["home"]);
  assert.deepEqual(mobileTabs(NAV, null, "/calendar").filter((t) => t.active).map((t) => t.key), ["home"]);
  assert.deepEqual(mobileTabs(NAV, "my-work", "/calendar", true).filter((t) => t.active).map((t) => t.key), ["home"]);
  assert.deepEqual(mobileTabs(NAV, "projects", "/spaces/s2/projects").filter((t) => t.active).map((t) => t.key), ["projects"]);
});

test("mobileTabs: Khách hàng luôn mở danh sách khách — trong space CRM khác thì danh sách của space đó; Pipeline không làm sáng", () => {
  const onPipeline = mobileTabs(NAV, "crm", "/spaces/s9/pipeline");
  const crm = onPipeline.find((t) => t.key === "crm")!;
  assert.equal(crm.href, "/spaces/s9/customers");
  assert.equal(crm.active, false);
  assert.deepEqual(onPipeline.filter((t) => t.active).map((t) => t.key), ["home"]);
  const onProfile = mobileTabs(NAV, "crm", "/spaces/s9/customers/c1");
  assert.equal(onProfile.find((t) => t.key === "crm")!.active, true);
  assert.equal(mobileTabs(NAV, "crm", "/crm").find((t) => t.key === "crm")!.active, true);
  // Trang ngoài CRM → link mặc định của sidebar.
  assert.equal(mobileTabs(NAV, "projects", "/spaces/s2/board").find((t) => t.key === "crm")!.href, "/spaces/s1/customers");
});

test("mobileTabs: không thấy 01 trên sidebar → thanh đáy không có Khách hàng; không thấy 02 → không có Dự án (OGS-294: không còn Lịch)", () => {
  const tabs = mobileTabs([{ key: "my-work", href: "/calendar?view=tasks" }], "my-work", "/calendar");
  assert.deepEqual(tabs.map((t) => t.key), ["home", "my-work", "notifications"]);
});

test("mobileTabs (OGS-294): nhân viên (không có quyền Xem Dự án) → 4 mục Trang chủ · Việc của tôi · Khách hàng · Thông báo, không còn Lịch", () => {
  const staffNav = NAV.filter((i) => i.key !== "projects");
  const tabs = mobileTabs(staffNav, "crm", "/spaces/s1/customers");
  assert.deepEqual(tabs.map((t) => t.key), ["home", "my-work", "crm", "notifications"]);
  assert.deepEqual(tabs.map((t) => t.label), ["Trang chủ", "Việc của tôi", "Khách hàng", "Thông báo"]);
  // Tab Lịch của Việc của tôi (/calendar) → sáng Việc của tôi (activeAppNavKey trả my-work cho mọi /calendar).
  const onCalendar = mobileTabs(staffNav, "my-work", "/calendar", false);
  assert.deepEqual(onCalendar.filter((t) => t.active).map((t) => t.key), ["my-work"]);
  // Menu chính mở → chỉ Trang chủ sáng.
  assert.deepEqual(mobileTabs(staffNav, "my-work", "/calendar", true).filter((t) => t.active).map((t) => t.key), ["home"]);
  // Người có quyền Xem Dự án: 5 mục, không có Lịch.
  assert.equal(mobileTabs(NAV, null, "/calendar").some((t) => (t.key as string) === "calendar"), false);
});

const k = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

test("shortcutAction: / và Ctrl/Cmd+K mở tìm; C tạo nhanh; ? bảng phím tắt", () => {
  assert.equal(shortcutAction(k("/"), false), "search");
  assert.equal(shortcutAction(k("k", { ctrlKey: true }), false), "search");
  assert.equal(shortcutAction(k("K", { metaKey: true }), false), "search");
  assert.equal(shortcutAction(k("c"), false), "quick-create");
  assert.equal(shortcutAction(k("C"), false), "quick-create");
  assert.equal(shortcutAction(k("?"), false), "help");
});

test("shortcutAction: đang gõ trong ô nhập hoặc có phím bổ trợ → không bắt", () => {
  assert.equal(shortcutAction(k("/"), true), null);
  assert.equal(shortcutAction(k("k", { ctrlKey: true }), true), null);
  assert.equal(shortcutAction(k("c", { ctrlKey: true }), false), null);
  assert.equal(shortcutAction(k("c", { metaKey: true }), false), null);
  assert.equal(shortcutAction(k("k", { ctrlKey: true, altKey: true }), false), null);
  assert.equal(shortcutAction(k("x"), false), null);
});

test("isTypingTarget: ô chữ, textarea, select, ô soạn thảo, combobox → true; nút, checkbox, body → false", () => {
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "text" }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "search" }), true);
  assert.equal(isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTypingTarget({ tagName: "SELECT" }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", getAttribute: (n) => (n === "role" ? "combobox" : null) }), true);
  assert.equal(isTypingTarget({ tagName: "BUTTON", type: "button" }), false);
  assert.equal(isTypingTarget({ tagName: "BODY" }), false);
  assert.equal(isTypingTarget(null), false);
});

test("nextRowIndex: chưa chọn → ↓ dòng đầu / ↑ dòng cuối; không vượt 2 đầu; bảng rỗng → -1", () => {
  assert.equal(nextRowIndex(-1, 1, 5), 0);
  assert.equal(nextRowIndex(-1, -1, 5), 4);
  assert.equal(nextRowIndex(2, 1, 5), 3);
  assert.equal(nextRowIndex(4, 1, 5), 4);
  assert.equal(nextRowIndex(0, -1, 5), 0);
  assert.equal(nextRowIndex(9, 1, 5), 0);
  assert.equal(nextRowIndex(0, 1, 0), -1);
});

test("parseSidebarCollapsed: chỉ '1' là thu gọn", () => {
  assert.equal(parseSidebarCollapsed("1"), true);
  assert.equal(parseSidebarCollapsed("0"), false);
  assert.equal(parseSidebarCollapsed(null), false);
});

test("clampPanelWidth / parsePanelWidth: giữ trong khoảng, bảng trái còn chỗ, giá trị lạ → mặc định", () => {
  assert.equal(clampPanelWidth(100, 1400), PANEL_MIN_WIDTH);
  assert.equal(clampPanelWidth(5000, 1400), 900);
  assert.equal(clampPanelWidth(700, 1000), 580);
  assert.equal(clampPanelWidth(500, 600), PANEL_MIN_WIDTH);
  assert.equal(clampPanelWidth(Number.NaN, 1400), PANEL_DEFAULT_WIDTH);
  assert.equal(parsePanelWidth("520"), 520);
  assert.equal(parsePanelWidth("abc"), PANEL_DEFAULT_WIDTH);
  assert.equal(parsePanelWidth(null), PANEL_DEFAULT_WIDTH);
});

test("nextSort: tăng → giảm → bỏ; đổi cột → tăng", () => {
  assert.deepEqual(nextSort(null, "a"), { key: "a", dir: "asc" });
  assert.deepEqual(nextSort({ key: "a", dir: "asc" }, "a"), { key: "a", dir: "desc" });
  assert.equal(nextSort({ key: "a", dir: "desc" }, "a"), null);
  assert.deepEqual(nextSort({ key: "a", dir: "desc" }, "b"), { key: "b", dir: "asc" });
});

test("sortRows: chữ tiếng Việt, số, ngày; ô trống luôn cuối; ổn định", () => {
  const rows = [
    { n: "Ánh", v: 3, d: null },
    { n: "an", v: 10, d: new Date("2026-01-02") },
    { n: "Bình", v: null, d: new Date("2026-01-01") },
    { n: "", v: 2, d: null },
  ];
  assert.deepEqual(sortRows(rows, (r) => r.n, "asc").map((r) => r.n), ["an", "Ánh", "Bình", ""]);
  assert.deepEqual(sortRows(rows, (r) => r.v, "asc").map((r) => r.v), [2, 3, 10, null]);
  assert.deepEqual(sortRows(rows, (r) => r.v, "desc").map((r) => r.v), [10, 3, 2, null]);
  assert.deepEqual(sortRows(rows, (r) => r.d, "desc").map((r) => r.n), ["an", "Bình", "Ánh", ""]);
  assert.deepEqual(sortRows(rows, (r) => r.n, "asc").length, 4);
  assert.deepEqual(sortRows(rows, (r) => String(r.v).slice(0, 0), "asc").map((r) => r.n), ["Ánh", "an", "Bình", ""]);
});

test("parseHiddenColumns: lọc cột không cho ẩn / khoá lạ; chưa lưu hoặc hỏng → mặc định", () => {
  assert.deepEqual(parseHiddenColumns(JSON.stringify(["b", "x", "a"]), ["b", "c"], []), ["b"]);
  assert.deepEqual(parseHiddenColumns(null, ["b", "c"], ["c", "z"]), ["c"]);
  assert.deepEqual(parseHiddenColumns("{bad", ["b"], ["b"]), ["b"]);
  assert.deepEqual(parseHiddenColumns(JSON.stringify([]), ["b"], ["b"]), []);
});

test("pullDistance: kéo lên → 0; giảm lực 1/2; tối đa 96px", () => {
  assert.equal(pullDistance(-20), 0);
  assert.equal(pullDistance(100), 50);
  assert.equal(pullDistance(1000), 96);
});

test("feedbackFabRight (OGS-96): không có ngăn → 24px; có ngăn ghim → ra ngoài mép ngăn rộng nhất", () => {
  assert.equal(feedbackFabRight([]), FAB_EDGE);
  assert.equal(feedbackFabRight([0]), FAB_EDGE);
  assert.equal(feedbackFabRight([480]), 504);
  assert.equal(feedbackFabRight([440, 640.4]), 664);
  assert.equal(feedbackFabRight([Number.NaN, 360]), 384);
});

test("toast nằm trên nút nổi, cách ≥ 12px (--os-toast-bottom trong globals.css)", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
  const m = css.match(/@media \(min-width: 768px\)\s*\{\s*:root\s*\{\s*--os-toast-bottom:\s*(\d+)px/);
  assert.ok(m, "thiếu --os-toast-bottom cho ≥ 768px");
  assert.ok(Number(m[1]) - (FAB_EDGE + FAB_SIZE) >= 12);
});

test("nút Chat điện thoại (OGS-353) đứng trên nút '+ Tạo nhanh' / 'Thêm tài liệu', không chồng; đáy trang chừa chỗ", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");
  const px = (re: RegExp) => {
    const m = css.match(re);
    assert.ok(m, `thiếu ${re}`);
    return Number(m[1]);
  };
  const quickCreateTop = 16 + 56; // nút "+" cách thanh đáy 16px, cao 56px (quick-create-button.tsx)
  const offset = px(/:root\s*\{[^}]*--os-chat-fab-offset:\s*(\d+)px/);
  assert.ok(offset - quickCreateTop >= 12, "nút Chat phải cách nút + ≥ 12px");
  const hubOffset = px(/:root:has\(\[data-hub-add-fab\]\)\s*\{\s*--os-chat-fab-offset:\s*(\d+)px/);
  assert.ok(hubOffset - (84 + 48) >= 12, "nút Chat phải cách nút Thêm tài liệu ≥ 12px");
  const noQuick = px(/:root:not\(:has\(\[data-quick-create-fab\]\)\)\s*\{\s*--os-chat-fab-offset:\s*(\d+)px/);
  assert.equal(noQuick, 16);
  const stack = px(/--os-chat-fab-stack:\s*(\d+)px/);
  assert.ok(stack >= offset + FAB_SIZE - quickCreateTop - 16, "đáy trang chừa đủ chỗ cho nút Chat");
});

test("isWideContentPath: trang bảng / kanban / lịch bỏ giới hạn 1160px, trang khác giữ (OGS-183)", () => {
  assert.equal(isWideContentPath("/spaces/abc/feedback"), true);
  assert.equal(isWideContentPath("/spaces/abc/board"), true);
  assert.equal(isWideContentPath("/spaces/abc/sprints/"), true);
  assert.equal(isWideContentPath("/all-work"), true);
  assert.equal(isWideContentPath("/calendar"), true);
  assert.equal(isWideContentPath("/spaces/abc/customers/123"), false);
  assert.equal(isWideContentPath("/all-work/item-1"), false);
  assert.equal(isWideContentPath("/ceo"), false);
  assert.equal(isWideContentPath("/data-hub"), false);
});
