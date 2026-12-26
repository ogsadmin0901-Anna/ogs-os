import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import type { HubViewer } from "@/lib/company-hub/hub-model";
import {
  DEFAULT_ONBOARDING_STEPS,
  HOME_FIELDS,
  HOME_LIST_LIMIT,
  SECTION_ERROR,
  canOpenManagerStaffHome,
  homeApiDto,
  homeCustomersWhere,
  homeHubWhere,
  homeOnboarding,
  mergeHomeNotices,
  pickTodayTasks,
  rankHomeCustomers,
  sectionOk,
  showBrandNmvCard,
  type HomeNotice,
  type ManagerStaffHome,
  type TaskEntryLike,
} from "./manager-staff-home-model";

// OGS-196 — Trang chủ Manager / Staff (W02).

const staffTeamA: WorkViewScope = { kind: "limited", userId: "u-staff", groups: ["staff"], clientTeamIds: ["team-a"], internalTeamIds: [], ownTeamId: "team-a" };
const noTeamStaff: WorkViewScope = { kind: "limited", userId: "u-new", groups: ["staff"], clientTeamIds: [], internalTeamIds: [], ownTeamId: null };
const financeOnly: WorkViewScope = { kind: "limited", userId: "u-fin", groups: ["finance"], clientTeamIds: [], internalTeamIds: [], ownTeamId: null };
const peopleOnly: WorkViewScope = { kind: "limited", userId: "u-ppl", groups: ["people"], clientTeamIds: [], internalTeamIds: [], ownTeamId: null };
const ALL: WorkViewScope = { kind: "all" };

// ---------- Quyền vào trang (AC3) ----------

test("canOpenManagerStaffHome: Manager / Staff / CEO / Admin được; Finance / People / bot không", () => {
  const base = { isAdmin: false, isSystem: false, scope: staffTeamA };
  assert.equal(canOpenManagerStaffHome({ ...base, v63Role: "mgr" }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, v63Role: "staff" }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, v63Role: "ceo", scope: ALL }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, isAdmin: true, v63Role: null, scope: ALL }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, v63Role: "fin", scope: financeOnly }), false);
  assert.equal(canOpenManagerStaffHome({ ...base, v63Role: "ppl", scope: peopleOnly }), false);
  assert.equal(canOpenManagerStaffHome({ ...base, isSystem: true, v63Role: null, scope: ALL }), false);
  assert.equal(canOpenManagerStaffHome({ ...base, isAdmin: true, isSystem: true, v63Role: null, scope: ALL }), false);
});

test("canOpenManagerStaffHome: người dùng cũ (chưa có vai trò V6.3) xét theo nhóm vai trò OGS-174", () => {
  const base = { isAdmin: false, isSystem: false, v63Role: null };
  assert.equal(canOpenManagerStaffHome({ ...base, scope: staffTeamA }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, scope: ALL }), true);
  assert.equal(canOpenManagerStaffHome({ ...base, scope: financeOnly }), false);
  assert.equal(canOpenManagerStaffHome({ ...base, scope: peopleOnly }), false);
});

// ---------- Lọc khách theo team (AC1) ----------

test("homeCustomersWhere: Staff team A chỉ khách team A hoặc mình phụ trách, luôn AND với space CRM", () => {
  const where = homeCustomersWhere(staffTeamA, { members: { some: { userId: "u-staff" } } });
  assert.deepEqual(where, {
    AND: [
      { space: { AND: [{ type: "CRM" }, { members: { some: { userId: "u-staff" } } }] } },
      { AND: [{ OR: [{ ownerId: "u-staff" }, { teamId: { in: ["team-a"] } }] }] },
    ],
  });
  assert.ok(!JSON.stringify(where).includes("team-b"));
});

test("homeCustomersWhere: chưa thuộc team nào → chỉ khách mình phụ trách (thường rỗng); People → không khách nào", () => {
  const noTeam = homeCustomersWhere(noTeamStaff, {});
  assert.deepEqual((noTeam.AND as object[])[1], { AND: [{ OR: [{ ownerId: "u-new" }] }] });
  const ppl = homeCustomersWhere(peopleOnly, {});
  assert.deepEqual((ppl.AND as object[])[1], { AND: [{ id: { in: [] } }] });
});

// ---------- Việc hôm nay ----------

const entry = (over: Partial<TaskEntryLike>): TaskEntryLike => ({
  key: "OGS-1",
  title: "Việc",
  status: "TODO",
  deadline: "2026-12-22",
  space: { id: "s1" },
  workItemId: "w1",
  ...over,
});

test("pickTodayTasks: chưa xong, hạn ≤ hôm nay; quá hạn trước rồi hạn tăng dần; tối đa 5", () => {
  const today = "2026-12-22";
  const rows = pickTodayTasks(
    [
      entry({ workItemId: "today", title: "Hôm nay", deadline: today }),
      entry({ workItemId: "late2", title: "Trễ 2", deadline: "2026-12-20" }),
      entry({ workItemId: "late1", title: "Trễ 1", deadline: "2026-12-21" }),
      entry({ workItemId: "future", title: "Mai", deadline: "2026-12-23" }),
      entry({ workItemId: "nodl", title: "Không hạn", deadline: null }),
      entry({ workItemId: "done", title: "Xong", deadline: "2026-12-01", status: "DONE" }),
      entry({ workItemId: "cancel", title: "Huỷ", deadline: "2026-12-01", status: "CANCELLED" }),
    ],
    today,
    (s, w) => `/spaces/${s}/work-items/${w}`,
  );
  assert.deepEqual(
    rows.map((r) => [r.title, r.overdue]),
    [
      ["Trễ 2", true],
      ["Trễ 1", true],
      ["Hôm nay", false],
    ],
  );
  assert.equal(rows[0].href, "/spaces/s1/work-items/late2");
  const many = Array.from({ length: 9 }, (_, i) => entry({ workItemId: `w${i}`, deadline: "2026-12-01" }));
  assert.equal(pickTodayTasks(many, today, () => "#").length, HOME_LIST_LIMIT);
});

// ---------- Khách và Giá trị HĐ ----------

test("rankHomeCustomers: Giá trị HĐ = tổng HĐ + phụ lục đang hiệu lực (bỏ nháp / huỷ), xếp giảm dần, tối đa 5", () => {
  const customers = [
    { id: "c1", name: "An Phát", spaceId: "s" },
    { id: "c2", name: "Bình Minh", spaceId: "s" },
    { id: "c3", name: "Cát Tường", spaceId: "s" },
  ];
  const links = [
    { customerId: "c1", projectId: "p1" },
    { customerId: "c1", projectId: "p2" },
    { customerId: "c2", projectId: "p3" },
    { customerId: "c2", projectId: "p3" },
  ];
  const contracts = [
    { projectId: "p1", status: "Đang thực hiện", valueExVat: 100 },
    { projectId: "p1", status: "Đang nghiệm thu", valueExVat: 7 }, // OGS-240: cùng nhóm Đang thực hiện → tính
    { projectId: "p1", status: "Tạm dừng", valueExVat: 3 }, // chữ cũ, HĐ cũ còn → vẫn tính
    { projectId: "p2", status: "Đã ký", valueExVat: 50 },
    { projectId: "p2", status: "Hủy", valueExVat: 9_000 },
    { projectId: "p2", status: "Chờ ký", valueExVat: 9_000 },
    { projectId: "p3", status: "Hoàn thành", valueExVat: 500 },
    { projectId: null, status: "Đã ký", valueExVat: 9_000 },
  ];
  const rows = rankHomeCustomers({ customers, links, contracts, hrefOf: (s, c) => `/spaces/${s}/customers/${c}` });
  assert.deepEqual(
    rows.map((r) => [r.id, r.projectCount, r.contractValue]),
    [
      ["c2", 1, 500],
      ["c1", 2, 160],
      ["c3", 0, 0],
    ],
  );
  const noMoney = rankHomeCustomers({ customers: [...customers].reverse(), links, contracts: null, hrefOf: () => "#" });
  assert.deepEqual(noMoney.map((r) => [r.name, r.contractValue]), [["An Phát", null], ["Bình Minh", null], ["Cát Tường", null]]);
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, name: `Khách ${i}`, spaceId: "s" }));
  assert.equal(rankHomeCustomers({ customers: many, links: [], contracts: [], hrefOf: () => "#" }).length, HOME_LIST_LIMIT);
});

// ---------- Company Hub (AC6, AC7) ----------

test("mergeHomeNotices: mới nhất trước, gộp 2 tab, tối đa 5", () => {
  const n = (id: string, updatedAt: string, tab: HomeNotice["tab"] = "info"): HomeNotice => ({ id, title: id, tab, updatedAt, href: "#" });
  const rows = mergeHomeNotices([
    n("a", "2026-12-01T00:00:00.000Z"),
    n("b", "2026-12-05T00:00:00.000Z", "market"),
    n("c", "2026-12-03T00:00:00.000Z"),
    n("d", "2026-12-04T00:00:00.000Z", "market"),
    n("e", "2026-12-02T00:00:00.000Z"),
    n("f", "2026-11-01T00:00:00.000Z"),
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["b", "d", "c", "e", "a"]);
});

test("homeHubWhere: dùng đúng điều kiện quyền + mức chia sẻ của Company Hub", () => {
  const noView: HubViewer = { userId: "u", canView: false, canManage: false, canViewCore: false, canDelete: false };
  const viewer: HubViewer = { userId: "u", canView: true, canManage: false, canViewCore: false, canDelete: false };
  const core: HubViewer = { userId: "u", canView: true, canManage: false, canViewCore: true, canDelete: false };
  // Không có quyền Xem Hub → điều kiện không khớp dòng nào.
  for (const tab of ["info", "market", "training"] as const) assert.match(JSON.stringify(homeHubWhere(noView, tab)), /"id":\{"in":\[\]\}/);
  // Không có quyền xem Nội bộ cốt lõi → điều kiện mức chia sẻ khác người có quyền.
  assert.notDeepEqual(homeHubWhere(viewer, "info"), homeHubWhere(core, "info"));
  // Market Update: người không quản lý chỉ thấy bản Đã duyệt.
  assert.match(JSON.stringify(homeHubWhere(viewer, "market")), /"status":"APPROVED"/);
  // Onboarding: chỉ bài trong gói onboarding.
  assert.match(JSON.stringify(homeHubWhere(viewer, "training")), /"inOnboarding":true/);
});

test("homeOnboarding: có bài Onboarding → danh sách bài; không có → 3 bước cố định", () => {
  const hrefs = { myWork: "/calendar?view=tasks", clients: "/crm" };
  const fallback = homeOnboarding([], hrefs);
  assert.deepEqual(fallback, {
    kind: "default",
    steps: [
      { key: "findTasks", href: "/calendar?view=tasks" },
      { key: "openClients", href: "/crm" },
      { key: "submitResult", href: "/calendar?view=tasks" },
    ],
  });
  assert.deepEqual(DEFAULT_ONBOARDING_STEPS, ["findTasks", "openClients", "submitResult"]);
  const hub = homeOnboarding([{ id: "t1", title: "Làm quen", href: "/company-hub/training/t1" }], hrefs);
  assert.deepEqual(hub, { kind: "hub", items: [{ id: "t1", title: "Làm quen", href: "/company-hub/training/t1" }] });
});

// ---------- Danh sách trường trả về (AC2) ----------

const FORBIDDEN_FIELD = /paid|collected|receivable|outstanding|remaining|budget|annex_?file|file|attachment|total_company|company_total|revenue|invoice|debt/i;

function sampleHome(): ManagerStaffHome {
  return {
    today: "2026-12-22",
    tasks: sectionOk([{ code: "OGS-1", title: "Việc", deadline: "2026-12-22", status: "TODO", overdue: false, href: "/x" }]),
    customers: sectionOk([{ id: "c1", name: "Khách", projectCount: 2, contractValue: 150, href: "/y" }]),
    notices: sectionOk({ canOpenHub: true, items: [{ id: "n1", title: "Tin", tab: "info", updatedAt: "2026-12-01T00:00:00.000Z", href: "/z" }] }),
    onboarding: sectionOk(homeOnboarding([], { myWork: "/a", clients: "/b" })),
    brandNmv: sectionOk([
      { brandId: "b1", brandName: "Nhãn", customerName: "Khách", target: 100, actual: 80, monthPct: 80, ytdPct: 100, href: "/w" },
    ]),
  };
}

test("homeApiDto: mỗi thẻ chỉ có đúng trường cho phép — không Đã thu / Còn phải thu / ngân sách / file phụ lục / số toàn công ty", () => {
  const dto = homeApiDto(sampleHome());
  assert.deepEqual(Object.keys(dto).sort(), ["brand_nmv", "customers", "notices", "onboarding", "tasks", "today"]);
  const data = <T>(s: { status: string; data?: unknown }) => {
    assert.equal(s.status, "ok");
    return s.data as T;
  };
  assert.deepEqual(Object.keys(data<object[]>(dto.tasks)[0]).sort(), [...HOME_FIELDS.task].sort());
  assert.deepEqual(Object.keys(data<object[]>(dto.customers)[0]).sort(), [...HOME_FIELDS.customer].sort());
  const notices = data<{ items: object[] }>(dto.notices);
  assert.deepEqual(Object.keys(notices).sort(), ["can_open_hub", "items"]);
  assert.deepEqual(Object.keys(notices.items[0]).sort(), [...HOME_FIELDS.notice].sort());
  const onboarding = data<{ kind: string; steps: object[] }>(dto.onboarding);
  assert.deepEqual(Object.keys(onboarding).sort(), ["kind", "steps"]);
  assert.deepEqual(Object.keys(onboarding.steps[0]).sort(), [...HOME_FIELDS.onboardingStep].sort());
  assert.deepEqual(Object.keys(data<object[]>(dto.brand_nmv)[0]).sort(), [...HOME_FIELDS.brandNmv].sort());
  assert.deepEqual(data<object[]>(dto.brand_nmv)[0], {
    brand_id: "b1",
    brand_name: "Nhãn",
    customer_name: "Khách",
    target: 100,
    actual: 80,
    month_pct: 80,
    ytd_pct: 100,
    href: "/w",
  });

  // Quét MỌI khoá ở mọi tầng: không khoá nào là trường tiền / file bị cấm.
  const keys = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        keys.add(k);
        walk(x);
      }
  };
  walk(dto);
  for (const k of keys) assert.doesNotMatch(k, FORBIDDEN_FIELD, `khoá ${k} không được có trong API Trang chủ`);
  for (const fields of Object.values(HOME_FIELDS)) for (const k of fields) assert.doesNotMatch(k, FORBIDDEN_FIELD);
});

test("homeApiDto: thẻ lỗi chỉ báo lỗi thẻ đó, thẻ khác vẫn có dữ liệu; thêm trường lạ vào dữ liệu nguồn cũng không lọt ra API", () => {
  const home = sampleHome();
  home.customers = SECTION_ERROR;
  const leaky = { code: "OGS-1", title: "V", deadline: "2026-12-22", status: "TODO", overdue: false, href: "/x", paidAmount: 999, budget: 1 };
  home.tasks = sectionOk([leaky]);
  const dto = homeApiDto(home);
  assert.deepEqual(dto.customers, { status: "error" });
  assert.equal(dto.notices.status, "ok");
  assert.equal(dto.onboarding.status, "ok");
  assert.ok(dto.tasks.status === "ok");
  assert.deepEqual(Object.keys(dto.tasks.data[0]).sort(), [...HOME_FIELDS.task].sort());
});

test("OGS-293: thẻ Mục tiêu NMV ẩn khi không có Nhãn và người xem không nhập được mục tiêu", () => {
  assert.equal(showBrandNmvCard(sectionOk([]), false), false);
  assert.equal(showBrandNmvCard(sectionOk([]), true), true, "Manager / Staff vẫn thấy thẻ trống");
  assert.equal(showBrandNmvCard(sectionOk([{ brandId: "b1" }]), false), true, "có Nhãn thì vẫn hiện");
  assert.equal(showBrandNmvCard(SECTION_ERROR, false), true, "thẻ lỗi vẫn hiện để Thử lại");
});
