// node:test — chạy: node --import tsx --test src/lib/app-shell/single-page-title.test.ts
// OGS-231: mỗi trang trong menu V6.3 chỉ có 1 tiêu đề trang. Nguồn DUY NHẤT là khung chung (src/components/main-content.tsx →
// RouteBanner / StaticBanner, chữ lấy theo đường dẫn ở bannerFor — app-nav-model.ts). Trang không tự in thêm tiêu đề (<h1>, PageBanner,
// tiêu đề trong CeoHeader…) — chỉ giữ dòng mô tả và tab. Test đọc mã nguồn (không dựng giao diện) nên kiểm được mọi vai trò kể cả vai
// không có tài khoản thử.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { V63_ROLES } from "@/lib/rbac/v63-model";
import { activeV63NavKey, v63Menu, type V63NavKey } from "@/lib/app-shell/v63-nav-model";
import { ACCOUNT_HREF, COMPANY_SETTINGS_LINKS } from "@/lib/app-shell/v63-frame-model";
import { bannerFor } from "@/lib/app-shell/app-nav-model";
import { PATH_LABEL_KEYS } from "@/components/breadcrumb-labels";

const root = process.cwd();
const APP = "src/app/(dashboard)";
const APP_NAME = "Ogs OS";

/** Mọi page.tsx dưới 1 thư mục route, bỏ đường dẫn động ([id] — trang chi tiết in tên bản ghi, không phải tiêu đề trang). */
function staticPages(dir: string): string[] {
  const out: string[] = [];
  const walk = (abs: string) => {
    for (const name of readdirSync(abs)) {
      const full = join(abs, name);
      if (statSync(full).isDirectory()) {
        if (!name.startsWith("[")) walk(full);
      } else if (name === "page.tsx" || name === "loading.tsx") out.push(relative(root, full));
    }
  };
  walk(join(root, dir));
  return out;
}

/** Mọi .tsx trong 1 thư mục component (không đi sâu). */
function componentFiles(dir: string): string[] {
  return readdirSync(join(root, dir))
    .filter((n) => n.endsWith(".tsx"))
    .map((n) => `${dir}/${n}`);
}

/** File dựng phần đầu trang của từng mục menu (trang + component đầu trang). */
const MENU_PAGE_FILES: Readonly<Record<V63NavKey, readonly string[]>> = {
  "ceo-overview": [...staticPages(`${APP}/ceo`), ...componentFiles("src/components/ceo")],
  home: staticPages(`${APP}/overview/home`),
  "finance-home": staticPages(`${APP}/overview/finance`),
  "people-home": staticPages(`${APP}/overview/people`),
  // OGS-294: tab "Lịch" (W14) nằm trong trang Công việc.
  tasks: [...staticPages(`${APP}/calendar`), "src/components/my-tasks/my-tasks-view.tsx", ...componentFiles("src/components/calendar/w14")],
  attendance: staticPages(`${APP}/attendance`),
  // OGS-384: space General (mẫu Đơn giản) — tab Danh sách (trang gốc space) + Bảng.
  general: [`${APP}/spaces/[spaceId]/page.tsx`, `${APP}/spaces/[spaceId]/board/page.tsx`],
  clients: [
    `${APP}/crm/page.tsx`,
    `${APP}/spaces/[spaceId]/customers/page.tsx`,
    "src/components/spaces/customer-list.tsx",
    "src/components/os/space-entry.tsx",
    // OGS-247: màn Khách hàng V6.3 (6 tab) + màn Tạo khách hàng / Tạo Nhãn hàng — tiêu đề do khung in.
    `${APP}/spaces/[spaceId]/customers/new/page.tsx`,
    `${APP}/spaces/[spaceId]/customers/brands/new/page.tsx`,
    "src/components/clients/clients-list-tab.tsx",
    "src/components/clients/clients-overview-tab.tsx",
    "src/components/clients/create-client-form.tsx",
    "src/components/clients/create-brand-form.tsx",
  ],
  commerce: [`${APP}/commerce/page.tsx`],
  goals: [`${APP}/goals/page.tsx`, "src/components/goals/goal-list.tsx"],
  products: [`${APP}/products/page.tsx`],
  finance: [`${APP}/finance/page.tsx`, "src/components/finance/finance-frame.tsx"],
  people: staticPages(`${APP}/hr`),
  "data-hub": staticPages(`${APP}/data-hub`),
  "company-hub": [`${APP}/company-hub/page.tsx`],
  chat: [`${APP}/chat/page.tsx`, `${APP}/chat/layout.tsx`],
  notifications: staticPages(`${APP}/notifications`),
  feedback: staticPages(`${APP}/feedback`),
};

/** Trang của menu Account (Hồ sơ, Team của tôi) — ngoài menu trái nhưng cùng khung V6.3. */
const ACCOUNT_PAGE_FILES: readonly string[] = [...staticPages(`${APP}/profile`), ...staticPages(`${APP}/team`)];

/** Dấu hiệu trang tự in tiêu đề trang. */
const OWN_TITLE: readonly (readonly [RegExp, string])[] = [
  [/<h1[\s>]/, "<h1>"],
  [/<PageBanner\b/, "PageBanner"],
  [/<RouteBanner\b/, "RouteBanner"],
  [/<CeoBreadcrumb\b/, "CeoBreadcrumb (tiêu đề + breadcrumb riêng của CEO)"],
];

/** Mọi đường dẫn của menu V6.3 (mọi vai, đủ quyền) + link của menu Account. */
function menuHrefs(): string[] {
  const all = new Set<string>();
  for (const role of V63_ROLES) for (const item of v63Menu(role, () => true)) if (item.href) all.add(item.href);
  for (const href of Object.values(ACCOUNT_HREF)) all.add(href);
  for (const link of COMPANY_SETTINGS_LINKS) all.add(link.href);
  return [...all].sort();
}

const split = (href: string) => {
  const q = href.indexOf("?");
  return q < 0 ? { path: href, search: "" } : { path: href.slice(0, q), search: href.slice(q + 1) };
};

test("mọi đường dẫn trong menu V6.3 thuộc 1 mục đã khai file trang (thêm mục mới phải khai để test chống lặp kiểm)", () => {
  for (const href of menuHrefs()) {
    const { path, search } = split(href);
    // Gửi góp ý (/feedback) mở từ menu Account — mục menu trái là hành động (không có đường dẫn) nên activeV63NavKey không trả.
    const key = activeV63NavKey(path, search, []) ?? (path === ACCOUNT_HREF.help ? "feedback" : null);
    if (key) assert.ok(MENU_PAGE_FILES[key], `${href} → ${key} chưa khai trong MENU_PAGE_FILES`);
    else assert.ok(["/profile", "/team", "/deleted"].includes(path), `${href} không thuộc mục menu nào`);
  }
});

test("khung chung có tiêu đề cho mọi đường dẫn trong menu (nguồn tiêu đề thứ 1 và duy nhất)", () => {
  for (const href of menuHrefs()) {
    const { path, search } = split(href);
    const { title } = bannerFor(path, search, [], APP_NAME);
    assert.ok(title.trim().length > 0, href);
    assert.notEqual(title, APP_NAME, `${href}: khung chưa biết tên trang`);
  }
  // OGS-294: Lịch là tab của Công việc — cùng 1 tên trang.
  assert.equal(bannerFor("/calendar", "", [], APP_NAME).title, "Công việc");
  assert.equal(bannerFor("/calendar", "view=tasks", [], APP_NAME).title, "Công việc");
});

test("trang trong menu V6.3 không tự in thêm tiêu đề trang (chỉ giữ mô tả + tab)", () => {
  const files = [...new Set([...Object.values(MENU_PAGE_FILES).flat(), ...ACCOUNT_PAGE_FILES])];
  assert.ok(files.length > 30, "danh sách file trang quá ngắn — staticPages hỏng?");
  const bad: string[] = [];
  for (const file of files) {
    assert.ok(existsSync(join(root, file)), `thiếu file ${file}`);
    const src = readFileSync(join(root, file), "utf8");
    for (const [re, what] of OWN_TITLE) if (re.test(src)) bad.push(`${file}: ${what}`);
  }
  assert.deepEqual(bad, []);
});

/** OGS-321: trang ngoài menu V6.3 mà khung in cùng tên (cùng chữ / khác ngôn ngữ / chỉ thêm đuôi) — trang không tự in lại tiêu đề.
 *  Không gồm trang có tiêu đề khác tên khung (Tạo space, Bug mới, Test case mới…). */
const OTHER_TITLED_PAGES: Readonly<Record<string, readonly string[]>> = {
  "/spaces": [`${APP}/spaces/page.tsx`],
  "/users/agents": staticPages(`${APP}/users/agents`),
  "/activity": [`${APP}/activity/page.tsx`, `${APP}/activity/loading.tsx`],
  "/bugs": [`${APP}/bugs/page.tsx`],
  "/test-cases": [`${APP}/test-cases/page.tsx`],
  "/users": [`${APP}/users/page.tsx`, `${APP}/users/loading.tsx`],
  "/settings": [`${APP}/settings/page.tsx`],
  "/roles": [`${APP}/roles/page.tsx`],
};

test("OGS-321: Không gian, Agent AI, Hoạt động, Bugs, Test Cases, Người dùng, Cài đặt, Roles chỉ có 1 tiêu đề (của khung)", () => {
  assert.ok(OTHER_TITLED_PAGES["/users/agents"].length >= 8, "thiếu trang Agent AI — staticPages hỏng?");
  const bad: string[] = [];
  for (const [path, files] of Object.entries(OTHER_TITLED_PAGES)) {
    const { title } = bannerFor(path, "", [], APP_NAME);
    assert.notEqual(title, APP_NAME, `${path}: khung chưa biết tên trang`);
    for (const file of files) {
      assert.ok(existsSync(join(root, file)), `thiếu file ${file}`);
      const src = readFileSync(join(root, file), "utf8");
      for (const [re, what] of OWN_TITLE) if (re.test(src)) bad.push(`${file}: ${what}`);
      // Dòng mô tả vẫn còn ngay dưới tiêu đề khung (trang chuyển hướng không có giao diện thì bỏ qua).
      if (file.endsWith("page.tsx") && /return \(/.test(src)) assert.match(src, /data-page-subtitle/, `${file}: mất dòng mô tả`);
      // Khung tải không còn ô giả tiêu đề lớn (h-7) — tránh nhảy bố cục khi trang tải xong.
      if (file.endsWith("loading.tsx")) assert.doesNotMatch(src, /\bh-7 w-(32|52)\b/, `${file}: còn ô giả tiêu đề`);
    }
  }
  assert.deepEqual(bad, []);
});

test("OGS-321: trang Không gian giữ dòng \"Không gian làm việc bạn tham gia.\" + nút Tạo space; thẻ space trống mô tả thì ẩn hẳn dòng mô tả", () => {
  const page = readFileSync(join(root, `${APP}/spaces/page.tsx`), "utf8");
  assert.match(page, /t\("khongGianLamViecBan"\)/);
  assert.match(page, /t\("taoSpace"\)/);
  const card = readFileSync(join(root, "src/components/spaces/space-card.tsx"), "utf8");
  assert.doesNotMatch(card, /chuaCoMoTa/);
  assert.match(card, /const description = space\.description\?\.trim\(\) \|\| null/);
  assert.match(card, /\{description && \(/);
  // Thẻ cùng hàng cao bằng nhau, chân thẻ dính đáy.
  assert.match(card, /flex h-full flex-col/);
  assert.match(card, /mt-auto/);
});

test("khung chung in tiêu đề đúng 1 lần; Chat trên điện thoại ẩn tiêu đề khung (AC4)", () => {
  const src = readFileSync(join(root, "src/components/main-content.tsx"), "utf8");
  // 2 nhánh: Chat (bọc hidden md:block) và mọi trang khác — mỗi nhánh 1 lần.
  assert.equal(src.match(/<Banner spaces=\{spaces\} \/>/g)?.length, 2);
  assert.match(src, /<div className="hidden md:block">\s*<Banner spaces=\{spaces\} \/>\s*<\/div>/);
  // Thanh trên điện thoại không lặp tiêu đề trang.
  const header = readFileSync(join(root, "src/components/os/app-header.tsx"), "utf8");
  assert.doesNotMatch(header, /<PageBanner\b|<RouteBanner\b|<h1[\s>]/);
});

test("Góp ý (/feedback): tiêu đề khung và breadcrumb cùng 1 chữ tiếng Việt \"Góp ý\" (không còn \"Phản hồi\" rồi \"Gửi góp ý\")", () => {
  assert.equal(bannerFor("/feedback", "", [], APP_NAME).title, "Góp ý");
  assert.equal(PATH_LABEL_KEYS.feedback, "gopY");
  const vi = JSON.parse(readFileSync(join(root, "messages", "vi.json"), "utf8"));
  assert.equal(vi.common.nav.page.feedback, "Góp ý");
  assert.equal(vi.components.breadcrumb.gopY, "Góp ý");
  // Tab giữ nguyên.
  const tabs = vi.app.dashboard.feedback.page;
  assert.deepEqual([tabs.tabSend, tabs.tabMine, tabs.tabInbox, tabs.tabAdmin], ["Gửi góp ý", "Góp ý của tôi", "Hộp góp ý", "Quản trị"]);
});

test("Tổng quan CEO: dòng mô tả theo tab nằm ngay dưới tiêu đề của khung (không còn tiêu đề / breadcrumb riêng ở giữa)", () => {
  const ui = readFileSync(join(root, "src/components/ceo/ceo-ui.tsx"), "utf8");
  assert.doesNotMatch(ui, /header\.title/);
  assert.match(ui, /data-page-subtitle/);
  // Breadcrumb của /ceo do khung vẽ (Tổng quan CEO › tab › thẻ).
  const crumb = readFileSync(join(root, "src/components/breadcrumb.tsx"), "utf8");
  assert.match(crumb, /ceoCrumbSteps/);
  assert.doesNotMatch(crumb, /pathname === "\/ceo" \|\|/);
});
