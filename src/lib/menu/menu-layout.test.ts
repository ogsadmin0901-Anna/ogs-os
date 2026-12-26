import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ADMIN_ONLY_PERM,
  BUILTIN_MENU,
  GOALS_VIEWER_PERM,
  activeMenuHref,
  builtinKeyForPath,
  defaultLayout,
  guessLinkLabel,
  moveItem,
  moveSection,
  normalizeMenuLink,
  pickLayout,
  resolveMenu,
  sanitizeLayout,
  visibleLayout,
  type MenuLayout,
} from "./menu-layout";

const keysOf = (layout: MenuLayout) => layout.map((s) => s.items.map((i) => (i.kind === "builtin" ? i.key : i.url)));
const all = () => true;

test("bố cục mặc định chứa đủ mọi trang built-in, chia nhóm chính + Admin", () => {
  const d = defaultLayout();
  assert.deepEqual(d.map((s) => s.id), ["main", "admin"]);
  assert.equal(d.flatMap((s) => s.items).length, BUILTIN_MENU.length);
});

test("sanitize: rỗng / sai kiểu → mặc định", () => {
  assert.deepEqual(keysOf(sanitizeLayout(null)), keysOf(defaultLayout()));
  assert.deepEqual(keysOf(sanitizeLayout([])), keysOf(defaultLayout()));
  assert.deepEqual(keysOf(sanitizeLayout([{ nope: 1 }])), keysOf(defaultLayout()));
});

test("sanitize: giữ thứ tự đã lưu, bỏ key lạ / trùng / link nguy hiểm, thêm trang còn thiếu vào cuối nhóm mặc định", () => {
  const saved = [
    { id: "main", label: "", items: [
      { id: "a", kind: "builtin", key: "goals" },
      { id: "b", kind: "builtin", key: "workflow", hidden: true },
      { id: "c", kind: "builtin", key: "goals" },
      { id: "d", kind: "builtin", key: "khong-ton-tai" },
      { id: "e", kind: "link", url: "javascript:alert(1)", label: "x" },
      { id: "f", kind: "link", url: "/spaces/abc", label: "Space ABC" },
    ] },
    { id: "s_tools", label: "Công cụ", items: [{ id: "g", kind: "link", url: "https://docs.google.com/x", label: "Sheet" }] },
  ];
  const out = sanitizeLayout(saved);
  assert.deepEqual(out.map((s) => s.id), ["main", "s_tools"]);
  assert.deepEqual(keysOf(out)[0].slice(0, 3), ["goals", "workflow", "/spaces/abc"]);
  // workflow vẫn ẩn, không bị thêm lại
  assert.equal(out[0].items[1].hidden, true);
  // trang main còn thiếu → cuối nhóm main; trang admin (không có nhóm "admin") → cuối nhóm cuối
  assert.ok(keysOf(out)[0].includes("quality"));
  assert.ok(keysOf(out)[1].includes("users"));
  assert.equal(out.flatMap((s) => s.items).filter((i) => i.kind === "builtin").length, BUILTIN_MENU.length);
});

test("sanitize: bố cục đã lưu còn mục Dashboard / My Tasks (nay gộp vào Calendar) → bỏ, không lỗi", () => {
  const saved = [{ id: "main", label: "", items: [
    { id: "b_dashboard", kind: "builtin", key: "dashboard" },
    { id: "b_my-tasks", kind: "builtin", key: "my-tasks", label: "Việc của tôi" },
    { id: "b_workflow", kind: "builtin", key: "workflow" },
  ] }];
  const out = sanitizeLayout(saved);
  assert.equal(keysOf(out)[0][0], "workflow");
  assert.ok(!keysOf(out).flat().some((k) => k === "my-tasks" || k === "dashboard"));
  assert.equal(builtinKeyForPath("/my-tasks"), null);
  assert.equal(builtinKeyForPath("/"), null);
  // resolveMenu cũng bỏ qua key lạ nếu bố cục chưa qua sanitize
  assert.deepEqual(resolveMenu(saved as MenuLayout, all)[0].items.map((i) => i.href), ["/workflow"]);
});

test("OGS-294: không còn mục Calendar (Lịch là tab trong Công việc) — bố cục đã lưu có mục này tự bỏ, không thêm lại", () => {
  assert.ok(!BUILTIN_MENU.some((b) => b.key === "calendar" || b.href === "/calendar"));
  assert.ok(!keysOf(defaultLayout()).flat().includes("calendar"));
  const saved = [{ id: "main", label: "", items: [
    { id: "b_calendar", kind: "builtin", key: "calendar", label: "Lịch" },
    { id: "b_goals", kind: "builtin", key: "goals" },
  ] }];
  assert.ok(!keysOf(sanitizeLayout(saved)).flat().includes("calendar"));
  assert.deepEqual(resolveMenu(saved as MenuLayout, all)[0].items.map((i) => i.href), ["/goals"]);
  assert.equal(builtinKeyForPath("/calendar"), null);
});

test("sanitize: id trùng được đổi để kéo thả không lẫn mục", () => {
  const out = sanitizeLayout([{ id: "x", label: "", items: [
    { id: "dup", kind: "link", url: "/a", label: "A" },
    { id: "dup", kind: "link", url: "/b", label: "B" },
  ] }]);
  const ids = out.flatMap((s) => s.items.map((i) => i.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("pickLayout: cá nhân → profile → profile mặc định → hệ thống; profile khoá bỏ qua cá nhân", () => {
  const personal = [{ id: "p", label: "Của tôi", items: [] }];
  const profile = { items: [{ id: "pr", label: "Sale", items: [] }], locked: false };
  const def = { items: [{ id: "df", label: "Chung", items: [] }], locked: false };
  assert.equal(pickLayout({ personal, profile, defaultProfile: def }).source, "personal");
  assert.equal(pickLayout({ personal: null, profile, defaultProfile: def }).source, "profile");
  assert.equal(pickLayout({ personal: null, profile: null, defaultProfile: def }).source, "default-profile");
  assert.equal(pickLayout({ personal: null, profile: null, defaultProfile: null }).source, "system");
  const locked = pickLayout({ personal, profile: { ...profile, locked: true }, defaultProfile: def });
  assert.equal(locked.source, "profile");
  assert.equal(locked.locked, true);
  // profile mặc định khoá cũng áp dụng cho người chưa được gán profile
  assert.equal(pickLayout({ personal, profile: null, defaultProfile: { ...def, locked: true } }).source, "default-profile");
});

test("resolveMenu: lọc quyền, mục ẩn, nhóm rỗng; tên / icon tuỳ chỉnh thắng mặc định", () => {
  const layout: MenuLayout = [
    { id: "main", label: "", items: [
      { id: "1", kind: "builtin", key: "workflow", label: "Trang chủ", icon: "house" },
      { id: "2", kind: "builtin", key: "goals" },
      { id: "3", kind: "builtin", key: "quality", hidden: true },
      { id: "4", kind: "link", url: "https://example.com/a", label: "Ngoài" },
    ] },
    { id: "admin", label: "Admin", items: [{ id: "5", kind: "builtin", key: "users" }] },
  ];
  // OGS-267: mục Goals theo cổng riêng GOALS_VIEWER_PERM (chỉ CEO được xem Goals).
  const out = resolveMenu(layout, (p) => p === GOALS_VIEWER_PERM);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].items.map((i) => [i.label, i.icon, i.external, i.newTab]), [
    ["Trang chủ", "house", false, false],
    ["Goals", "target", false, false],
    ["Ngoài", "external-link", true, true],
  ]);
  assert.equal(resolveMenu(layout, all).length, 2);
});

test("OGS-18: mục Cài đặt thay Left Menu + Cài đặt giao diện, nằm cuối nhóm Admin", () => {
  const keys = BUILTIN_MENU.map((b) => b.key);
  assert.ok(!keys.includes("menus") && !keys.includes("appearance"));
  const admin = defaultLayout()[1].items;
  const last = admin[admin.length - 1];
  assert.ok(last.kind === "builtin" && last.key === "settings");
  const item = resolveMenu(defaultLayout(), all)[1].items.at(-1);
  assert.deepEqual([item?.href, item?.label, item?.icon], ["/settings", "Cài đặt", "settings"]);
});

test("OGS-18: mục Cài đặt hiện khi có menus.manage HOẶC là admin hệ thống; không quyền nào thì ẩn", () => {
  const hasSettings = (canSee: (p: string) => boolean) =>
    resolveMenu(defaultLayout(), canSee).some((s) => s.items.some((i) => i.href === "/settings"));
  assert.equal(hasSettings((p) => p === "menus.manage"), true);
  assert.equal(hasSettings((p) => p === ADMIN_ONLY_PERM), true);
  assert.equal(hasSettings((p) => p === "users.view"), false);
  assert.equal(hasSettings(() => false), false);
  const editable = (canSee: (p: string) => boolean) =>
    visibleLayout(defaultLayout(), canSee).some((s) => s.items.some((i) => i.kind === "builtin" && i.key === "settings"));
  assert.equal(editable((p) => p === "menus.manage"), true);
  assert.equal(editable(() => false), false);
});

test("OGS-18: bố cục đã lưu có 2 mục cũ → bỏ 2 mục đó, thêm Cài đặt vào cuối nhóm Admin", () => {
  const saved = [
    { id: "main", label: "", items: [{ id: "1", kind: "builtin", key: "workflow" }] },
    { id: "admin", label: "Quản trị", items: [
      { id: "2", kind: "builtin", key: "menus", label: "Menu" },
      { id: "3", kind: "builtin", key: "users" },
      { id: "4", kind: "builtin", key: "appearance" },
    ] },
  ];
  const admin = sanitizeLayout(saved)[1].items.map((i) => (i.kind === "builtin" ? i.key : i.url));
  assert.ok(!admin.includes("menus") && !admin.includes("appearance"));
  assert.equal(admin.at(-1), "settings");
  assert.equal(admin.filter((k) => k === "settings").length, 1);
});

test("visibleLayout bỏ trang không có quyền nhưng giữ link", () => {
  const v = visibleLayout(defaultLayout(), () => false);
  assert.ok(v[1].items.length === 0);
  assert.ok(v[0].items.some((i) => i.kind === "builtin" && i.key === "workflow"));
});

test("normalizeMenuLink: cùng domain → đường dẫn; trùng trang built-in; link ngoài; chặn scheme lạ", () => {
  const origin = "https://qms.arena.vn";
  assert.deepEqual(normalizeMenuLink("https://qms.arena.vn/goals/", origin), { ok: true, url: "/goals/", external: false, builtinKey: "goals" });
  assert.deepEqual(normalizeMenuLink("https://qms.arena.vn/spaces/x?tab=deal", origin), { ok: true, url: "/spaces/x?tab=deal", external: false, builtinKey: null });
  assert.deepEqual(normalizeMenuLink("/settings"), { ok: true, url: "/settings", external: false, builtinKey: "settings" });
  assert.deepEqual(normalizeMenuLink("/users/menus"), { ok: true, url: "/users/menus", external: false, builtinKey: null });
  const ext = normalizeMenuLink("docs.google.com/spreadsheets/d/1", origin);
  assert.ok(ext.ok && ext.external && ext.url === "https://docs.google.com/spreadsheets/d/1");
  assert.equal(normalizeMenuLink("javascript:alert(1)").ok, false);
  assert.equal(normalizeMenuLink("//evil.com").ok, true); // thành https://evil.com → link ngoài, không phải đường dẫn nội bộ
  assert.equal((normalizeMenuLink("//evil.com") as { external: boolean }).external, true);
  assert.equal(normalizeMenuLink("data:text/html,hi").ok, false);
  assert.equal(normalizeMenuLink("   ").ok, false);
  assert.equal(normalizeMenuLink("abc").ok, false);
});

test("builtinKeyForPath + guessLinkLabel", () => {
  assert.equal(builtinKeyForPath("/workflow"), "workflow");
  assert.equal(builtinKeyForPath("/quality?tab=1"), "quality");
  assert.equal(builtinKeyForPath("/quality/abc"), null);
  assert.equal(guessLinkLabel("/spaces/sales-hcm"), "Sales hcm");
  assert.equal(guessLinkLabel("https://www.notion.so/"), "Notion.so");
  assert.equal(guessLinkLabel("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWx"), "Docs.google.com");
});

test("activeMenuHref: khớp dài nhất, '/' chỉ khớp đúng trang chủ, bỏ link ngoài", () => {
  const hrefs = ["/", "/users", "/users/menus", "https://x.com/users"];
  assert.equal(activeMenuHref("/users/menus", hrefs), "/users/menus");
  assert.equal(activeMenuHref("/users", hrefs), "/users");
  assert.equal(activeMenuHref("/users/123", hrefs), "/users");
  assert.equal(activeMenuHref("/", hrefs), "/");
  assert.equal(activeMenuHref("/goals", hrefs), null);
  assert.equal(activeMenuHref("/usersx", hrefs), null);
});

test("moveItem / moveSection: trong nhóm, sang nhóm khác, đầu / cuối", () => {
  const l: MenuLayout = [
    { id: "a", label: "", items: [1, 2, 3].map((n) => ({ id: `a${n}`, kind: "link" as const, url: `/a${n}`, label: `a${n}` })) },
    { id: "b", label: "B", items: [{ id: "b1", kind: "link", url: "/b1", label: "b1" }] },
  ];
  const ids = (x: MenuLayout) => x.map((s) => s.items.map((i) => i.id));
  assert.deepEqual(ids(moveItem(l, { section: 0, index: 0 }, { section: 0, index: 3 })), [["a2", "a3", "a1"], ["b1"]]);
  assert.deepEqual(ids(moveItem(l, { section: 0, index: 2 }, { section: 0, index: 0 })), [["a3", "a1", "a2"], ["b1"]]);
  assert.deepEqual(ids(moveItem(l, { section: 0, index: 1 }, { section: 1, index: 0 })), [["a1", "a3"], ["a2", "b1"]]);
  assert.deepEqual(ids(moveItem(l, { section: 0, index: 9 }, { section: 1, index: 0 })), ids(l));
  assert.deepEqual(moveSection(l, 0, 2).map((s) => s.id), ["b", "a"]);
  assert.deepEqual(moveSection(l, 1, 0).map((s) => s.id), ["b", "a"]);
  // không đổi bố cục gốc
  assert.deepEqual(ids(l), [["a1", "a2", "a3"], ["b1"]]);
});

test("mở tab mới: theo cờ người setup, mặc định link ngoài = tab mới, trang trong app = tại chỗ", () => {
  const layout: MenuLayout = [{ id: "main", label: "", items: [
    { id: "1", kind: "builtin", key: "goals", newTab: true },
    { id: "2", kind: "link", url: "/spaces/x", label: "Space" },
    { id: "3", kind: "link", url: "/spaces/y", label: "Space Y", newTab: true },
    { id: "4", kind: "link", url: "https://example.com", label: "Ngoài" },
    { id: "5", kind: "link", url: "https://example.com/b", label: "Ngoài tại chỗ", newTab: false },
  ] }];
  assert.deepEqual(resolveMenu(layout, all)[0].items.map((i) => i.newTab), [true, false, true, true, false]);
  // cờ được giữ khi làm sạch
  assert.equal(sanitizeLayout(layout)[0].items[0].newTab, true);
  assert.equal(sanitizeLayout(layout)[0].items[4].newTab, false);
});
