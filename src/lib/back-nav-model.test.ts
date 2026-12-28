import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { backFallbacks, hasBackButton, isSafeInternalPath, isSubPage, sanitizeBackCandidates } from "./back-nav-model";
import { EMPTY_TRAIL, backAction, restartTrail, visitUrl, type NavTrail } from "./nav-trail-model";

// OGS-241: nút "← Quay lại" dùng chung cho mọi trang (Anna 24/12 15:29: cả trang gốc menu và mọi tab).

test("Mở rộng 24/12 — mọi trang và mọi tab đều có nút (trừ '/' — chuyển thẳng sang Việc của tôi)", () => {
  for (const path of [
    "/calendar",
    "/calendar?view=tasks",
    "/all-work",
    "/spaces/s1/customers",
    "/finance",
    "/hr",
    "/hr/employees",
    "/ceo",
    "/overview/home",
    "/data-hub",
    "/spaces",
    "/spaces/s1",
    "/spaces/s1/board",
    "/chat",
    "/chat/c1",
    "/my-work/w1",
    "/spaces/s1/work-items/w1",
    "/hr/org",
  ]) {
    assert.equal(hasBackButton(path), true, path);
  }
  assert.equal(hasBackButton("/"), false);
});

test("Mở rộng 24/12 — trang gốc menu / tab, chưa có trang trước → Trang chủ", () => {
  for (const [path, search] of [
    ["/calendar", ""],
    ["/calendar", "view=tasks"],
    ["/finance", "tab=revenue&sub=contracts"],
    ["/ceo", "tab=ops&month=2026-12"],
    ["/data-hub", "tab=roles"],
    ["/hr/employees", ""],
    ["/spaces/s1/board", ""],
    ["/chat/c1", ""],
  ] as const) {
    assert.deepEqual(backFallbacks(path, search), ["/"], `${path}?${search}`);
  }
  // Màn việc gọn (OGS-242) → Việc của tôi.
  assert.deepEqual(backFallbacks("/my-work/w1"), ["/calendar?view=tasks", "/"]);
});

const root = join(__dirname, "..", "..");

test("trang gốc của menu không phải trang con (chưa có trang trước → Trang chủ)", () => {
  for (const path of [
    "/",
    "/finance",
    "/goals",
    "/bugs",
    "/products",
    "/commerce",
    "/hr",
    "/hr/employees",
    "/overview/home",
    "/overview/finance",
    "/overview/people",
    "/users/agents",
    "/agents/live",
    "/settings",
    "/notifications",
    "/spaces",
    "/spaces/s1",
    "/spaces/s1/board",
    "/spaces/s1/customers",
    "/spaces/s1/projects",
    "/chat",
    "/chat/c1",
  ]) {
    assert.equal(isSubPage(path), false, path);
  }
});

test("đổi tab trong cùng trang không phải trang con", () => {
  assert.equal(isSubPage("/ceo", "tab=ops"), false);
  assert.equal(isSubPage("/ceo", "tab=ops&month=2026-12"), false);
  assert.equal(isSubPage("/data-hub", "tab=roles"), false);
  assert.equal(isSubPage("/finance", "tab=revenue&sub=contracts"), false);
  assert.equal(isSubPage("/calendar", "view=tasks"), false);
});

test("AC1 / AC5 — trang con trong bảng 'chưa có' và 'khác kiểu' về trang cha khi mở thẳng link", () => {
  const sub: [string, string?][] = [
    ["/ceo", "tab=ops&card=value"],
    ["/ceo/process-templates"],
    ["/commerce/ads"],
    ["/commerce/ads/a1"],
    ["/products/p1/edit"],
    ["/spaces/s1/sprints/sp1"],
    ["/spaces/s1/work-items/w1/spec"],
    ["/spaces/new"],
    ["/bugs/new"],
    ["/test-cases/new"],
    ["/spaces/s1/test-cases/new"],
    ["/notifications/send"],
    ["/settings/appearance"],
    ["/users/agents/memory"],
    ["/hr/org"],
    ["/hr/salary"],
    ["/hr/attendance"],
    ["/hr/accounts"],
    ["/finance/contracts/c1"],
    ["/finance/invoices/i1"],
    ["/finance/annexes/a1"],
    ["/hr/employees/e1"],
    ["/hr/employees/new"],
    ["/hr/employees/e1/edit"],
    ["/spaces/s1/settings"],
    ["/spaces/s1/settings/fields"],
    ["/all-work/w1"],
    // Đã có nút OGS-63 — vẫn có.
    ["/spaces/s1/work-items/w1"],
    ["/spaces/s1/customers/c1"],
    ["/spaces/s1/customers/c1/brands/b1"],
    ["/goals/g1"],
    ["/company-hub/info/x1"],
  ];
  for (const [path, search] of sub) assert.equal(isSubPage(path, search), true, `${path}?${search ?? ""}`);
  // Thẻ lạ → không phải danh sách thẻ.
  assert.equal(isSubPage("/ceo", "tab=ops&card=bogus"), false);
});

test("AC4 — mở thẳng link: trang cha theo breadcrumb, gần nhất trước, cuối cùng Trang chủ", () => {
  assert.deepEqual(backFallbacks("/spaces/s1/work-items/w1"), ["/spaces/s1", "/spaces", "/"]);
  assert.deepEqual(backFallbacks("/spaces/s1/work-items/w1/spec"), ["/spaces/s1/work-items/w1", "/spaces/s1", "/spaces", "/"]);
  assert.deepEqual(backFallbacks("/spaces/s1/customers/c1/brands/b1"), ["/spaces/s1/customers/c1", "/spaces/s1/customers", "/spaces/s1", "/spaces", "/"]);
  assert.deepEqual(backFallbacks("/hr/employees/e1/edit"), ["/hr/employees/e1", "/hr/employees", "/hr", "/"]);
  assert.deepEqual(backFallbacks("/hr/org"), ["/hr", "/"]);
  assert.deepEqual(backFallbacks("/products/p1/edit"), ["/products", "/"]);
  assert.deepEqual(backFallbacks("/test-cases/files/f1"), ["/test-cases", "/"]);
  assert.deepEqual(backFallbacks("/spaces/new"), ["/spaces", "/"]);
  assert.deepEqual(backFallbacks("/ceo/process-templates"), ["/ceo", "/"]);
  assert.deepEqual(backFallbacks("/all-work/w1"), ["/all-work", "/"]);
  assert.deepEqual(backFallbacks("/spaces/s1/settings"), ["/spaces/s1", "/spaces", "/"]);
});

test("AC2 / spec Q3 — hợp đồng / hóa đơn / phụ lục mở thẳng → danh sách tương ứng của Finance; Company Hub → đúng tab", () => {
  assert.deepEqual(backFallbacks("/finance/contracts/c1"), ["/finance?tab=revenue&sub=contracts", "/finance", "/"]);
  assert.deepEqual(backFallbacks("/finance/invoices/i1"), ["/finance?tab=revenue&sub=invoices", "/finance", "/"]);
  assert.deepEqual(backFallbacks("/finance/annexes/a1"), ["/finance?tab=revenue&sub=annexes", "/finance", "/"]);
  assert.deepEqual(backFallbacks("/company-hub/templates/x1"), ["/company-hub?tab=templates", "/company-hub", "/"]);
  assert.deepEqual(backFallbacks("/company-hub/info/x1"), ["/company-hub", "/"]);
});

test("AC1 — danh sách thẻ CEO mở thẳng → tab Dòng tiền & Công nợ (giữ kỳ + trạng thái HĐ) → Tổng quan CEO", () => {
  const [first, ...rest] = backFallbacks("/ceo", "tab=cash&month=2026-12&card=value");
  assert.match(first, /^\/ceo\?tab=cash/);
  assert.match(first, /ky=2026-12/, "OGS-340: link cũ ?month= → kỳ chung ?ky=");
  assert.doesNotMatch(first, /card=/);
  assert.deepEqual(rest, ["/ceo", "/"]);
  // OGS-337: link cũ ?tab=ops cũng về tab mới.
  assert.match(backFallbacks("/ceo", "tab=ops&month=2026-12&card=value")[0], /^\/ceo\?tab=cash&ky=2026-12/);
});

test("AC1 / AC2 / AC3 — có trang trước trong phiên → quay lại đúng trang đó (trình duyệt giữ bộ lọc, tab, thẻ trên URL)", () => {
  let trail = visitUrl(EMPTY_TRAIL, "/ceo?tab=cash&month=2026-12&card=value").trail;
  trail = visitUrl(trail, "/finance/contracts/c1").trail;
  assert.equal(backAction(trail, "/").kind, "back");
  // Mở thẳng link (trang đầu tiên của phiên) → về trang cha.
  assert.deepEqual(backAction(visitUrl(EMPTY_TRAIL, "/finance/contracts/c1").trail, "/finance"), { kind: "go", href: "/finance" });
});

test("AC4 — mở thẳng link trang con 2 cấp: Quay lại đi lên theo chuỗi trang cha, không lặp giữa con và cha", () => {
  // Giả lập nút: có trang trước → trình duyệt Back (pop); không có → restartTrail + replace sang trang cha đầu tiên.
  const press = (trail: NavTrail, here: string): { trail: NavTrail; url: string } => {
    if (backAction(trail, "/").kind === "back") {
      const url = trail.stack[trail.stack.length - 2];
      return { trail: visitUrl(trail, url).trail, url };
    }
    const [path, search = ""] = here.split("?");
    const url = backFallbacks(path, search)[0];
    return { trail: visitUrl(restartTrail(trail), url).trail, url };
  };
  for (const [start, chain] of [
    // Trang space là trang gốc → bấm tiếp về Trang chủ (mở rộng 24/12).
    ["/spaces/s1/work-items/w1/spec", ["/spaces/s1/work-items/w1", "/spaces/s1", "/"]],
    ["/hr/employees/e1/edit", ["/hr/employees/e1", "/hr/employees"]],
    ["/commerce/ads/a1", ["/commerce/ads", "/commerce"]],
    ["/spaces/s1/settings/fields", ["/spaces/s1/settings", "/spaces/s1"]],
  ] as const) {
    let state = { trail: visitUrl(EMPTY_TRAIL, start).trail, url: start as string };
    for (const expected of chain) {
      state = press(state.trail, state.url);
      assert.equal(state.url, expected, start);
      assert.deepEqual(state.trail.stack, [expected], `${start} → ${expected}: trang cha là trang đầu của phiên`);
    }
  }
  // Giữ danh sách đã lọc + nơi mở (breadcrumb vẫn trỏ đúng bộ lọc).
  const t = visitUrl(visitUrl(EMPTY_TRAIL, "/spaces/s1/customers?stage=deal").trail, "/spaces/s1/customers/c1").trail;
  const r = restartTrail(t);
  assert.deepEqual(r.stack, []);
  assert.deepEqual(r.lists, t.lists);
  assert.deepEqual(r.origins, t.origins);
});

test("AC4 — việc / dự án mở với ?from=<khách>: về cấp cha đang hiện trên breadcrumb (Dự án, Khách) trước cấp theo URL", () => {
  const out = backFallbacks("/spaces/s1/work-items/w1", "from=c1", ["/spaces/crm/projects/p1", "/spaces/crm/customers/c1"]);
  assert.deepEqual(out.slice(0, 3), ["/spaces/crm/projects/p1", "/spaces/crm/customers/c1", "/spaces/s1"]);
  assert.equal(out[out.length - 1], "/");
  assert.deepEqual(backFallbacks("/spaces/s1/projects/p1", "", ["//evil.com"]), ["/spaces/s1/projects", "/spaces/s1", "/spaces", "/"]);
});

test("đường dẫn gửi máy chủ: chỉ đường dẫn nội bộ, tối đa 8", () => {
  assert.equal(isSafeInternalPath("/finance?tab=revenue&sub=contracts"), true);
  for (const bad of ["//evil.com", "https://evil.com", "/\\evil", "/a b", "", 1, null]) assert.equal(isSafeInternalPath(bad), false, String(bad));
  assert.deepEqual(sanitizeBackCandidates(["/a", "//b", 3, "/c"]), ["/a", "/c"]);
  assert.equal(sanitizeBackCandidates(Array.from({ length: 20 }, (_, i) => `/p${i}`)).length, 8);
  assert.deepEqual(sanitizeBackCandidates("x"), []);
});

test("AC5 — 1 nút duy nhất ở đầu trang (bỏ nút cuối trang); bỏ các nút '← Danh sách …' tự làm riêng; chữ VI / EN", () => {
  const crumb = readFileSync(join(root, "src/components/breadcrumb.tsx"), "utf8");
  assert.match(crumb, /<BackButton \/>/);
  const main = readFileSync(join(root, "src/components/main-content.tsx"), "utf8");
  assert.doesNotMatch(main, /BottomBackButton|placement="bottom"/);
  assert.equal(main.match(/<BackButton \/>/g)?.length, 1, "Chat: nút cùng chỗ trong ChatCrumb");
  for (const file of [
    "src/components/finance/finance-detail.tsx",
    "src/components/finance/annex-ui.tsx",
    "src/components/hr/employee-profile.tsx",
    "src/components/hr/employee-wizard.tsx",
    "src/components/all-work/all-work-detail.tsx",
    "src/components/products/product-line-editor.tsx",
    "src/components/company-hub/hub-detail.tsx",
    "src/app/(dashboard)/spaces/[spaceId]/settings/page.tsx",
    "src/app/(dashboard)/spaces/[spaceId]/settings/layout.tsx",
    "src/components/commerce/ads-detail.tsx",
    "src/app/(dashboard)/spaces/[spaceId]/work-items/[itemId]/spec/page.tsx",
    "src/components/data-hub/agent-control.tsx",
    "src/components/data-hub/kpi-dictionary.tsx",
  ]) {
    const src = readFileSync(join(root, file), "utf8");
    assert.doesNotMatch(src, /ArrowLeft|BackLink|quayLaiKhongGian|danhSachNhanVien"\)|veHoSo|← Quay lại|danhSachKhongGian|"detail\.back"|t\("back"\)/, file);
  }
  // Chi tiết agent / KPI: không còn link "← Danh sách …" riêng ở đầu panel; link về danh sách chỉ còn ở màn "không tìm thấy".
  for (const file of ["src/components/data-hub/agent-control.tsx", "src/components/data-hub/kpi-dictionary.tsx"]) {
    const src = readFileSync(join(root, file), "utf8");
    assert.equal(src.match(/<Link href="\/data-hub\?tab=(agents|kpi)"/g)?.length, 1, file);
  }
  const vi = JSON.parse(readFileSync(join(root, "messages", "vi.json"), "utf8"));
  const en = JSON.parse(readFileSync(join(root, "messages", "en.json"), "utf8"));
  assert.equal(vi.components.backButton.quayLai, "Quay lại");
  assert.equal(en.components.backButton.quayLai, "Back");
});
