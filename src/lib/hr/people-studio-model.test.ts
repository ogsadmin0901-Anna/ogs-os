import { test } from "node:test";
import assert from "node:assert/strict";
import { V63_ACCOUNT_GRANTS, V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import type { UserGrants } from "@/lib/rbac/permission-model";
import { canSeeSalary } from "@/lib/hr/people-nav-model";
import { countHeadcount } from "@/lib/hr/org-model";
import { buildPnlReport, EMPTY_FILTERS, parsePeriodKey } from "@/lib/finance/pnl-model";
import { canOpenPeopleHome, peopleOk, type PeopleContractInput } from "@/lib/hr/people-home-model";
import {
  PEOPLE_STUDIO_FIELDS,
  buildPeopleStudio,
  expiringContracts,
  headcountByDepartment,
  joinLeaveByMonth,
  monthChoices,
  parsePeopleStudioFilters,
  payrollBlockOf,
  payrollSectionIf,
  peopleTabApiDto,
  shiftMonth,
  studioKpiHrefs,
  studioQuery,
  type PeopleStudioFilters,
  type PeopleStudioInput,
  type PeopleTabHome,
  type StudioDepartmentInput,
  type StudioEmployeeInput,
} from "./people-studio-model";

// OGS-417 — People Studio V1 · Tab 1 Tổng quan. Dữ liệu giả.

const grantsOf = (keys: readonly string[], extra: Partial<UserGrants> = {}): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: new Set(keys),
  v63Role: null,
  ...extra,
});

const emp = (id: string, status: string, departmentId: string | null, extra: Partial<StudioEmployeeInput> = {}): StudioEmployeeInput => ({
  id,
  fullName: `NV ${id}`,
  status,
  departmentId,
  jobTitleId: null,
  jobTitleName: null,
  startDate: "2025-06-01",
  resignedOn: null,
  ...extra,
});

const dept = (id: string, parentId: string | null = null, isActive = true): StudioDepartmentInput => ({ id, name: `Phòng ${id}`, parentId, isActive });

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const contract = (employeeId: string, type: PeopleContractInput["type"], start: string, end: string | null): PeopleContractInput => ({
  employeeId,
  type,
  startDate: day(start),
  endDate: end ? day(end) : null,
  createdAt: day(start),
});

const TODAY = "2027-01-01";
const ALL_FILTERS: PeopleStudioFilters = { month: "2027-01", departmentId: null, status: "all" };

const baseInput = (over: Partial<PeopleStudioInput> = {}): PeopleStudioInput => ({
  employees: [],
  contracts: [],
  departments: [],
  offboarding: [],
  filters: ALL_FILTERS,
  today: TODAY,
  hrTasksOpen: 0,
  pendingOt: 0,
  pendingCorrections: 0,
  hrefOf: (id) => `/hr/employees/${id}`,
  ...over,
});

// ---------- Quyền (mục 5) ----------

test("cổng trang: giữ như cũ + vai Tài chính & Nhân sự (finppl) vào được; Tài chính (fin) không", () => {
  assert.equal(canOpenPeopleHome(grantsOf(V63_ROLE_GRANTS.v63_finppl, { v63Role: "finppl" })), true, "finppl");
  assert.equal(canOpenPeopleHome(grantsOf(V63_ROLE_GRANTS.v63_ppl, { v63Role: "ppl" })), true, "ppl giữ như cũ");
  assert.equal(canOpenPeopleHome(grantsOf(V63_ROLE_GRANTS.v63_fin, { v63Role: "fin" })), false, "fin");
});

test("AC3 quyền lương (D3): CEO có; People, Tài chính & Nhân sự, Admin không tự có — trừ khi CEO bật hr.salary", () => {
  assert.equal(canSeeSalary(grantsOf([...V63_ROLE_GRANTS.v63_ceo, ...V63_ACCOUNT_GRANTS.v63_ceo], { v63Role: "ceo" })), true);
  assert.equal(canSeeSalary(grantsOf([...V63_ROLE_GRANTS.v63_ppl, ...V63_ACCOUNT_GRANTS.v63_ppl], { v63Role: "ppl" })), false);
  assert.equal(canSeeSalary(grantsOf(V63_ROLE_GRANTS.v63_finppl, { v63Role: "finppl" })), false);
  assert.equal(canSeeSalary(grantsOf([], { isAdmin: true })), false, "Admin không tự có quyền lương");
  assert.equal(canSeeSalary(grantsOf([...V63_ROLE_GRANTS.v63_ppl, "hr.salary"], { v63Role: "ppl" })), true, "CEO bật quyền lương");
});

// ---------- Bộ lọc ----------

test("parsePeopleStudioFilters: mặc định tháng hiện tại / mọi phòng / tất cả; giá trị lạ bị bỏ", () => {
  const ids = new Set(["d1"]);
  assert.deepEqual(parsePeopleStudioFilters({}, TODAY, ids), ALL_FILTERS);
  assert.deepEqual(parsePeopleStudioFilters({ month: "2026-11", department: "d1", status: "PROBATION" }, TODAY, ids), {
    month: "2026-11",
    departmentId: "d1",
    status: "PROBATION",
  });
  assert.deepEqual(parsePeopleStudioFilters({ month: "2027-02", department: "x", status: "RESIGNED" }, TODAY, ids), ALL_FILTERS, "tháng tương lai / phòng lạ");
  assert.equal(parsePeopleStudioFilters({ month: "2025-12" }, TODAY, ids).month, "2027-01", "trước tháng công ty bắt đầu");
  assert.equal(parsePeopleStudioFilters({ month: ["2026-05", "2026-06"] }, TODAY, ids).month, "2026-05");
});

test("monthChoices / shiftMonth / studioQuery", () => {
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  const months = monthChoices(TODAY);
  assert.equal(months[0], "2027-01");
  assert.equal(months.at(-1), "2026-01", "không trước tháng công ty bắt đầu");
  assert.equal(studioQuery(ALL_FILTERS, TODAY), "");
  assert.equal(studioQuery({ month: "2026-12", departmentId: "d1", status: "ACTIVE" }, TODAY), "?month=2026-12&department=d1&status=ACTIVE");
});

// ---------- AC1: số KPI khớp tab 3 / 4 / 7 ----------

test("AC1 headcount = countHeadcount của tab 4 (bỏ người nghỉ, mỗi người 1 lần theo phòng chính); Active = trạng thái Đang làm", () => {
  const employees = [
    emp("1", "ACTIVE", "d1"),
    emp("2", "PROBATION", "d1"),
    emp("3", "ACTIVE", "d2"),
    emp("4", "RESIGNED", "d2", { resignedOn: "2026-12-10" }),
    emp("5", "ACTIVE", null),
  ];
  const s = buildPeopleStudio(baseInput({ employees, departments: [dept("d1"), dept("d2")] }));
  assert.equal(s.kpis.headcount.actual, countHeadcount(employees).total);
  assert.equal(s.kpis.headcount.actual, 4);
  assert.equal(s.kpis.headcount.target, null, "target chưa có nơi lưu — không tự điền");
  assert.equal(s.kpis.active, 3, "Đang làm, không tính Thử việc — khớp /hr/employees?status=ACTIVE");
  // Tổng biểu đồ theo phòng = headcount (người chưa có phòng ở dòng cuối).
  assert.equal(
    s.charts.byDepartment.reduce((n, d) => n + d.actual, 0),
    4,
  );
  assert.deepEqual(s.charts.byDepartment.at(-1), { departmentId: null, name: null, actual: 1, plan: null });
});

test("AC1 lọc phòng (gồm phòng con, theo phòng chính) và trạng thái", () => {
  const employees = [emp("1", "ACTIVE", "d1"), emp("2", "PROBATION", "d1a"), emp("3", "ACTIVE", "d2"), emp("4", "ACTIVE", null)];
  const departments = [dept("d1"), dept("d1a", "d1"), dept("d2")];
  const byDept = buildPeopleStudio(baseInput({ employees, departments, filters: { ...ALL_FILTERS, departmentId: "d1" } }));
  assert.equal(byDept.kpis.headcount.actual, 2);
  assert.equal(byDept.kpis.active, 1);
  const probation = buildPeopleStudio(baseInput({ employees, departments, filters: { ...ALL_FILTERS, status: "PROBATION" } }));
  assert.equal(probation.kpis.headcount.actual, 1);
  assert.equal(probation.kpis.active, 0);
});

test("AC1 Việc HR / OT chờ duyệt: lấy đúng số đếm truyền vào (mọi phiếu chờ ở mọi cấp)", () => {
  const s = buildPeopleStudio(baseInput({ hrTasksOpen: 7, pendingOt: 3, pendingCorrections: 2 }));
  assert.equal(s.kpis.hrTasksOpen, 7);
  assert.deepEqual(s.kpis.attendancePending, { total: 5, ot: 3, corrections: 2 });
});

test("headcountByDepartment: nhiều người trước, cùng số theo tên, plan = null", () => {
  const rows = headcountByDepartment(
    [{ status: "ACTIVE", departmentId: "b" }, { status: "ACTIVE", departmentId: "a" }, { status: "ACTIVE", departmentId: "c" }, { status: "ACTIVE", departmentId: "c" }],
    [dept("a"), dept("b"), dept("c")],
  );
  assert.deepEqual(
    rows.map((r) => [r.departmentId, r.actual, r.plan]),
    [
      ["c", 2, null],
      ["a", 1, null],
      ["b", 1, null],
    ],
  );
});

test("biểu đồ theo chức danh (Role = Chức danh): người chưa có chức danh ở cuối", () => {
  const s = buildPeopleStudio(
    baseInput({
      employees: [
        emp("1", "ACTIVE", null, { jobTitleId: "j1", jobTitleName: "Kế toán" }),
        emp("2", "ACTIVE", null, { jobTitleId: "j1", jobTitleName: "Kế toán" }),
        emp("3", "ACTIVE", null),
        emp("4", "RESIGNED", null, { jobTitleId: "j2", jobTitleName: "Sale" }),
      ],
    }),
  );
  assert.deepEqual(s.charts.byJobTitle, [
    { jobTitleId: "j1", name: "Kế toán", count: 2 },
    { jobTitleId: null, name: null, count: 1 },
  ]);
});

test("nhân sự mới / nghỉ theo tháng: 6 tháng tới tháng đang lọc, theo ngày vào làm / ngày nghỉ", () => {
  const rows = joinLeaveByMonth(
    [
      emp("1", "ACTIVE", null, { startDate: "2026-12-15" }),
      emp("2", "ACTIVE", null, { startDate: "2026-08-01" }),
      emp("3", "RESIGNED", null, { startDate: "2026-01-01", resignedOn: "2026-12-31" }),
      emp("4", "ACTIVE", null, { startDate: "2026-06-30" }), // ngoài 6 tháng
    ],
    "2026-12",
  );
  assert.deepEqual(
    rows.map((r) => r.month),
    ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"],
  );
  assert.deepEqual(rows.find((r) => r.month === "2026-12"), { month: "2026-12", joined: 1, left: 1 });
  assert.deepEqual(rows.find((r) => r.month === "2026-08"), { month: "2026-08", joined: 1, left: 0 });
});

// ---------- Cảnh báo ----------

test("HĐ sắp hết hạn: HĐ hiện hành hết trong 30 ngày tới (gồm hôm nay và ngày 30), bỏ HĐ đã có HĐ mới thay", () => {
  const people = [emp("1", "ACTIVE", null), emp("2", "ACTIVE", null), emp("3", "ACTIVE", null), emp("4", "PROBATION", null)];
  const contracts = [
    contract("1", "OFFICIAL", "2026-01-01", "2027-01-31"), // ngày thứ 30
    contract("2", "OFFICIAL", "2026-01-01", "2027-02-01"), // ngày 31 → không
    contract("3", "SEASONAL", "2026-01-01", "2027-01-05"),
    contract("3", "OFFICIAL", "2027-01-06", null), // đã có HĐ mới
    contract("4", "PROBATION", "2026-11-01", TODAY), // hôm nay
  ];
  const list = expiringContracts(people, contracts, TODAY, (id) => id);
  assert.deepEqual(
    list.map((c) => [c.employeeId, c.inDays]),
    [
      ["4", 0],
      ["1", 30],
    ],
  );
});

test("cảnh báo: quá tải / onboarding chưa có dữ liệu; thiếu nhân sự nêu phòng đang hoạt động chưa có ai; offboarding còn dở", () => {
  const s = buildPeopleStudio(
    baseInput({
      employees: [emp("1", "ACTIVE", "d1"), emp("9", "RESIGNED", "d1", { resignedOn: "2026-12-20" }), emp("8", "RESIGNED", "d1", { resignedOn: "2026-12-01" })],
      departments: [dept("d1"), dept("d2"), dept("d3", null, false)],
      offboarding: [
        { employeeId: "9", done: 2, total: 5 },
        { employeeId: "8", done: 5, total: 5 },
      ],
    }),
  );
  assert.equal(s.alerts.overload, null);
  assert.equal(s.alerts.onboarding, null);
  assert.equal(s.alerts.understaffed.target, null);
  assert.deepEqual(s.alerts.understaffed.emptyDepartments, [{ id: "d2", name: "Phòng d2" }], "phòng ngừng hoạt động không báo");
  assert.deepEqual(
    s.alerts.offboarding.map((o) => [o.employeeId, o.done, o.total]),
    [["9", 2, 5]],
  );
  assert.equal(s.charts.capacity, null);
});

// ---------- AC4: link của 5 ô ----------

test("AC4 bấm ô KPI mở đúng danh sách", () => {
  assert.deepEqual(studioKpiHrefs(ALL_FILTERS), {
    headcount: "/hr/org",
    active: "/hr/employees?status=ACTIVE",
    contracts: "#people-alert-contracts",
    tasks: "#people-tasks",
    attendance: "/hr/attendance?tab=ot-approve",
  });
  assert.equal(studioKpiHrefs({ ...ALL_FILTERS, departmentId: "d1" }).active, "/hr/employees?status=ACTIVE&departmentId=d1");
});

// ---------- AC2: khối Chi phí nhân sự khớp P&L ----------

const inv = (amountExVat: number, revenueType = "REVENUE") => ({ amountExVat, revenueType });
const exp = (amountExVat: number, categoryId: string | null) => ({ amountExVat, hasContract: false, ccCode: null, categoryId });

test("AC2 Chi phí nhân sự ÷ Doanh thu = đúng dòng của P&L tháng đó", () => {
  const invoices = [inv(100_000_000), inv(50_000_000), inv(20_000_000, "DEPOSIT")];
  const expenses = [exp(30_000_000, "fincat_payroll"), exp(15_000_000, "fincat_payroll"), exp(10_000_000, "fincat_ga")];
  const block = payrollBlockOf("2026-12", invoices, expenses);
  const report = buildPnlReport({ period: parsePeriodKey("2026-12")!, filters: EMPTY_FILTERS, invoices, expenses, plan: [] });
  const staff = report.rows.find((r) => r.key === "STAFF")!;
  const revenue = report.rows.find((r) => r.key === "REVENUE")!;
  assert.deepEqual(block, { month: "2026-12", staffCost: 45_000_000, revenue: 150_000_000, ratioPct: 30 });
  assert.deepEqual(staff.actual, { t: "num", v: block.staffCost });
  assert.deepEqual(revenue.actual, { t: "num", v: block.revenue });
  assert.deepEqual(staff.actualPct, { t: "num", v: block.ratioPct });
});

test("AC2 tháng thiếu 1 trong 2 số → null (màn hình ghi Chưa có dữ liệu, không hiện 0)", () => {
  assert.deepEqual(payrollBlockOf("2026-12", [], [exp(5, "fincat_payroll")]), { month: "2026-12", staffCost: 5, revenue: null, ratioPct: null });
  assert.deepEqual(payrollBlockOf("2026-12", [inv(10)], [exp(5, "fincat_ga")]), { month: "2026-12", staffCost: null, revenue: 10, ratioPct: null });
  assert.deepEqual(payrollBlockOf("2026-12", [inv(10, "DEPOSIT")], []), { month: "2026-12", staffCost: null, revenue: null, ratioPct: null });
  assert.deepEqual(payrollBlockOf("lạ", [inv(10)], [exp(5, "fincat_payroll")]), { month: "lạ", staffCost: null, revenue: null, ratioPct: null });
});

// ---------- AC3: API không có trường lương khi không có quyền ----------

const home = (payroll?: PeopleTabHome["payroll"]): PeopleTabHome => ({
  today: TODAY,
  overview: peopleOk({ stats: { activeCount: 1, openPositions: null, resigned12m: 0, missingProfiles: 0 }, byDepartment: [], byContractType: [], upcoming: [] }),
  tasks: peopleOk([]),
  studio: peopleOk(
    buildPeopleStudio(
      baseInput({
        employees: [emp("1", "ACTIVE", "d1"), emp("2", "RESIGNED", "d1", { resignedOn: "2026-12-20" })],
        departments: [dept("d1"), dept("d2")],
        contracts: [contract("1", "OFFICIAL", "2026-01-01", "2027-01-10")],
        offboarding: [{ employeeId: "2", done: 1, total: 5 }],
        pendingOt: 1,
      }),
    ),
  ),
  ...(payroll ? { payroll } : {}),
});

const allKeys = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) v.forEach((x) => allKeys(x, out));
  else if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      out.push(k);
      allKeys(x, out);
    }
  return out;
};
const sorted = (a: readonly string[]) => [...a].sort();
const keysOf = (o: unknown) => Object.keys(o as object).sort();

test("AC3 người không có quyền lương: phản hồi API không có trường payroll / số tiền nào", async () => {
  let called = false;
  const payroll = await payrollSectionIf(false, async () => {
    called = true;
    return { month: "2027-01", staffCost: 1, revenue: 2, ratioPct: 50 };
  });
  assert.equal(payroll, undefined);
  assert.equal(called, false, "không có quyền → không đọc số FIN");
  const dto = peopleTabApiDto(home(payroll));
  assert.deepEqual(keysOf(dto), sorted(PEOPLE_STUDIO_FIELDS.root));
  assert.equal("payroll" in dto, false);
  for (const k of allKeys(dto)) assert.doesNotMatch(k, /payroll|salary|luong|staff_cost|revenue|ratio|wage|bank/i, k);
});

test("AC3 người có quyền lương: có payroll đúng các trường cho phép; lỗi đọc → chỉ khối này báo lỗi", async () => {
  const payroll = await payrollSectionIf(true, async () => ({ month: "2027-01", staffCost: 45, revenue: 150, ratioPct: 30 }));
  const dto = peopleTabApiDto(home(payroll));
  assert.deepEqual(keysOf(dto), sorted(PEOPLE_STUDIO_FIELDS.rootWithPayroll));
  assert.ok("payroll" in dto);
  if (!("payroll" in dto) || dto.payroll.status !== "ok") return assert.fail("thiếu payroll");
  assert.deepEqual(keysOf(dto.payroll.data), sorted(PEOPLE_STUDIO_FIELDS.payroll));
  assert.deepEqual(dto.payroll.data, { month: "2027-01", staff_cost: 45, revenue: 150, ratio_pct: 30 });
  const failed = await payrollSectionIf(true, async () => {
    throw new Error("db");
  });
  assert.deepEqual(failed, { status: "error" });
});

test("API studio: chỉ các trường cho phép, không CCCD / ngày sinh / lương", () => {
  const dto = peopleTabApiDto(home());
  assert.equal(dto.studio.status, "ok");
  if (dto.studio.status !== "ok") return;
  const s = dto.studio.data;
  assert.deepEqual(keysOf(s), sorted(PEOPLE_STUDIO_FIELDS.studio));
  assert.deepEqual(keysOf(s.filters), sorted(PEOPLE_STUDIO_FIELDS.filters));
  assert.deepEqual(keysOf(s.kpis), sorted(PEOPLE_STUDIO_FIELDS.kpis));
  assert.deepEqual(keysOf(s.charts), sorted(PEOPLE_STUDIO_FIELDS.charts));
  assert.deepEqual(keysOf(s.alerts), sorted(PEOPLE_STUDIO_FIELDS.alerts));
  for (const d of s.charts.by_department) assert.deepEqual(keysOf(d), sorted(PEOPLE_STUDIO_FIELDS.department));
  for (const j of s.charts.by_job_title) assert.deepEqual(keysOf(j), sorted(PEOPLE_STUDIO_FIELDS.jobTitle));
  for (const m of s.charts.join_leave) assert.deepEqual(keysOf(m), sorted(PEOPLE_STUDIO_FIELDS.joinLeave));
  for (const d of s.alerts.empty_departments) assert.deepEqual(keysOf(d), sorted(PEOPLE_STUDIO_FIELDS.emptyDepartment));
  assert.equal(s.alerts.contracts_expiring.length, 1);
  for (const c of s.alerts.contracts_expiring) assert.deepEqual(keysOf(c), sorted(PEOPLE_STUDIO_FIELDS.contract));
  assert.equal(s.alerts.offboarding.length, 1);
  for (const o of s.alerts.offboarding) assert.deepEqual(keysOf(o), sorted(PEOPLE_STUDIO_FIELDS.offboarding));
  assert.equal(s.kpis.headcount_target, null);
  assert.equal(s.charts.capacity, null);
  assert.equal(s.alerts.overload, null);
  assert.equal(s.alerts.onboarding, null);
  for (const k of allKeys(s)) assert.doesNotMatch(k, /salary|luong|id_?number|cccd|birth|bank|phone|emergency/i, k);
});
