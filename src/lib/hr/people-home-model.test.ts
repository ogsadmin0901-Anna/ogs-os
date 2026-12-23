import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ROLE_GRANTS, V63_ACCOUNT_GRANTS, V63_ROLE_GRANTS } from "@/lib/rbac/catalog";
import type { UserGrants } from "@/lib/rbac/permission-model";
import {
  PEOPLE_HOME_FIELDS,
  PEOPLE_SECTION_ERROR,
  RECRUIT_FUNNEL_STEPS,
  RESIGNED_HISTORY,
  activeEmployees,
  canOpenPeopleHome,
  contractTypeBreakdown,
  countMissingProfiles,
  countResigned,
  currentContracts,
  departmentBreakdown,
  nextBirthday,
  peopleHomeApiDto,
  peopleOk,
  upcomingMilestones,
  windowStart,
  type PeopleContractInput,
  type PeopleEmployeeInput,
  type PeopleHome,
  type ProfileFlags,
} from "./people-home-model";
import { vnInstant } from "@/lib/calendar-time";

// OGS-198 — Trang chủ People (W35). Dữ liệu giả.

const grantsOf = (keys: readonly string[], extra: Partial<UserGrants> = {}): UserGrants => ({
  isAdmin: false,
  isSystem: false,
  keys: new Set(keys),
  v63Role: null,
  ...extra,
});

// ---------- AC1: quyền ----------

test("AC1 canOpenPeopleHome: V6.3 CEO / People / Admin được; vai khác (kể cả CEO / HR cũ), bot → không", () => {
  assert.equal(canOpenPeopleHome(grantsOf([...V63_ROLE_GRANTS.v63_ppl, ...V63_ACCOUNT_GRANTS.v63_ppl], { v63Role: "ppl" })), true);
  assert.equal(canOpenPeopleHome(grantsOf([...V63_ROLE_GRANTS.v63_ceo, ...V63_ACCOUNT_GRANTS.v63_ceo], { v63Role: "ceo" })), true);
  assert.equal(canOpenPeopleHome(grantsOf([], { isAdmin: true })), true, "Admin hệ thống qua bypass");
  for (const role of ["v63_mgr", "v63_staff", "v63_fin"] as const) {
    assert.equal(canOpenPeopleHome(grantsOf(V63_ROLE_GRANTS[role], { v63Role: role.slice(4) })), false, role);
  }
  // Vai cũ: CEO / HR / HR Admin không có people.view → 403.
  for (const role of ["ceo", "hr", "hr_admin"]) assert.equal(canOpenPeopleHome(grantsOf(DEFAULT_ROLE_GRANTS[role] ?? [])), false, role);
  // Bot (kể cả bot quyền Admin) → không.
  assert.equal(canOpenPeopleHome(grantsOf([], { isAdmin: true, isSystem: true })), false);
  // Có people.view nhưng thiếu hr.manage (không thấy người nghỉ / ngày sinh / hợp đồng ở trang Nhân sự) → không.
  assert.equal(canOpenPeopleHome(grantsOf(["people.view", "hr.view"], { v63Role: "ppl" })), false);
});

// ---------- Ngày ----------

test("windowStart: 12 tháng tính lùi, kể cả hôm nay (giờ VN)", () => {
  assert.equal(windowStart("2026-12-23"), "2025-12-24");
  assert.equal(windowStart("2026-01-01"), "2025-01-02");
  assert.equal(windowStart("2028-02-29"), "2027-03-01", "29/02 lùi về năm không nhuận → 28/02 + 1 ngày");
  assert.equal(windowStart("2026-03-31", 1), "2026-03-01");
});

test("nextBirthday: lấy ngày / tháng, đã qua thì sang năm sau; 29/02 năm không nhuận → 28/02", () => {
  assert.equal(nextBirthday("1990-12-30", "2026-12-23"), "2026-12-30");
  assert.equal(nextBirthday("1990-12-23", "2026-12-23"), "2026-12-23", "hôm nay vẫn tính");
  assert.equal(nextBirthday("1990-01-05", "2026-12-23"), "2027-01-05");
  assert.equal(nextBirthday("1992-02-29", "2027-02-10"), "2027-02-28");
  assert.equal(nextBirthday("1992-02-29", "2028-02-10"), "2028-02-29");
});

// ---------- AC5: Nghỉ việc 12 tháng ----------

test("AC5 countResigned: 3 tháng trước được đếm, 13 tháng trước không; mỗi người 1 lần", () => {
  const today = "2026-12-23";
  const from = vnInstant(windowStart(today), 0);
  const now = new Date("2026-12-23T08:00:00Z");
  const entries = [
    { employeeId: "a", createdAt: new Date("2026-09-23T03:00:00Z") }, // 3 tháng trước
    { employeeId: "b", createdAt: new Date("2025-11-23T03:00:00Z") }, // 13 tháng trước
  ];
  assert.equal(countResigned(entries, from, now), 1);
  // Cùng người đổi sang Nghỉ việc 2 lần trong 12 tháng → vẫn 1.
  assert.equal(countResigned([...entries, { employeeId: "a", createdAt: new Date("2026-11-01T03:00:00Z") }], from, now), 1);
  // Biên: 00:00 giờ VN của ngày đầu cửa sổ được đếm, 1 giây trước thì không.
  assert.equal(countResigned([{ employeeId: "c", createdAt: from }], from, now), 1);
  assert.equal(countResigned([{ employeeId: "c", createdAt: new Date(from.getTime() - 1000) }], from, now), 0);
  // Dòng lịch sử ghi bằng chữ hiển thị (saveEmployee).
  assert.deepEqual({ ...RESIGNED_HISTORY }, { field: "Trạng thái", newValue: "Nghỉ việc" });
});

// ---------- AC5: Hồ sơ còn thiếu ----------

const FULL: ProfileFlags = {
  hasBirthDate: true,
  hasIdNumber: true,
  hasPersonalPhone: true,
  hasEmergencyContact: true,
  hasDepartment: true,
  hasCurrentContract: true,
};

test("AC5 countMissingProfiles: trống 1 trong 6 mục là thiếu (gồm liên hệ khẩn cấp)", () => {
  assert.equal(countMissingProfiles([FULL]), 0);
  assert.equal(countMissingProfiles([FULL, { ...FULL, hasEmergencyContact: false }]), 1);
  for (const key of Object.keys(FULL) as (keyof ProfileFlags)[]) {
    assert.equal(countMissingProfiles([{ ...FULL, [key]: false }]), 1, key);
  }
  assert.equal(countMissingProfiles([{ ...FULL, hasIdNumber: false, hasDepartment: false }]), 1, "mỗi người đếm 1 lần");
});

// ---------- AC3: đang làm + theo bộ phận ----------

const emp = (id: string, status: string, departmentId: string | null, birthDate: string | null = null): PeopleEmployeeInput => ({
  id,
  fullName: `NV ${id}`,
  status,
  departmentId,
  departmentName: departmentId ? `Phòng ${departmentId}` : null,
  birthDate,
});

test("AC3 activeEmployees + departmentBreakdown: Thử việc + Đang làm, theo phòng chính, người chưa có phòng ở nhóm cuối", () => {
  const rows = [emp("1", "ACTIVE", "d1"), emp("2", "PROBATION", "d1"), emp("3", "ACTIVE", "d2"), emp("4", "RESIGNED", "d2"), emp("5", "ACTIVE", null)];
  const active = activeEmployees(rows);
  assert.deepEqual(
    active.map((e) => e.id),
    ["1", "2", "3", "5"],
  );
  assert.deepEqual(departmentBreakdown(active), [
    { departmentId: "d1", name: "Phòng d1", count: 2 },
    { departmentId: "d2", name: "Phòng d2", count: 1 },
    { departmentId: null, name: null, count: 1 },
  ]);
  // Tổng cột = số Nhân sự đang làm.
  assert.equal(
    departmentBreakdown(active).reduce((s, d) => s + d.count, 0),
    active.length,
  );
});

const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const contract = (employeeId: string, type: PeopleContractInput["type"], start: string, end: string | null, created = start): PeopleContractInput => ({
  employeeId,
  type,
  startDate: day(start),
  endDate: end ? day(end) : null,
  createdAt: day(created),
});

test("contractTypeBreakdown: theo HĐ hiện hành (ngày bắt đầu mới nhất), người chưa có HĐ ở nhóm cuối", () => {
  const contracts = [
    contract("1", "PROBATION", "2026-01-01", "2026-03-01"),
    contract("1", "OFFICIAL", "2026-03-01", null),
    contract("2", "PROBATION", "2026-11-01", "2027-01-01"),
  ];
  const current = currentContracts(contracts);
  assert.equal(current.get("1")?.type, "OFFICIAL");
  assert.deepEqual(contractTypeBreakdown(["1", "2", "3"], current), [
    { type: "PROBATION", count: 1 },
    { type: "OFFICIAL", count: 1 },
    { type: null, count: 1 },
  ]);
});

// ---------- AC6: Sắp tới ----------

test("AC6 upcomingMilestones: sinh nhật sau 10 ngày có, HĐ hết sau 40 ngày không; không có năm sinh", () => {
  const today = "2026-12-23";
  const items = upcomingMilestones({
    active: [emp("1", "ACTIVE", "d1", "1990-01-02"), emp("2", "ACTIVE", "d1")],
    contracts: [contract("2", "OFFICIAL", "2025-02-01", "2027-02-01")], // hết sau 40 ngày
    today,
    hrefOf: (id) => `/hr/employees/${id}`,
  });
  assert.deepEqual(items, [
    { employeeId: "1", name: "NV 1", kind: "birthday", day: 2, month: 1, inDays: 10, href: "/hr/employees/1" },
  ]);
  assert.doesNotMatch(JSON.stringify(items), /1990/);
});

test("upcomingMilestones: hết thử việc, hết HĐ hiện hành, xếp gần nhất trước; bỏ người đã nghỉ và HĐ không còn hiện hành", () => {
  const today = "2026-12-23";
  const items = upcomingMilestones({
    active: [emp("1", "PROBATION", "d1"), emp("2", "ACTIVE", "d1", "1980-12-25"), emp("3", "ACTIVE", "d1")],
    contracts: [
      contract("1", "PROBATION", "2026-11-01", "2027-01-05"),
      contract("2", "SEASONAL", "2026-06-01", "2026-12-31"),
      // Người 3: HĐ cũ hết trong 30 ngày nhưng đã có HĐ mới (hiện hành) → không hiện "Hết hợp đồng".
      contract("3", "SEASONAL", "2026-01-01", "2026-12-30"),
      contract("3", "OFFICIAL", "2026-12-01", null),
      // Người đã nghỉ (không trong danh sách đang làm) → bỏ.
      contract("9", "OFFICIAL", "2026-01-01", "2026-12-24"),
    ],
    today,
    hrefOf: (id) => `/hr/employees/${id}`,
  });
  assert.deepEqual(
    items.map((i) => [i.employeeId, i.kind, `${i.day}/${i.month}`, i.inDays]),
    [
      ["2", "birthday", "25/12", 2],
      ["2", "contractEnd", "31/12", 8],
      ["1", "probationEnd", "5/1", 13],
    ],
  );
});

test("upcomingMilestones: 30 ngày gồm hôm nay và ngày thứ 30, không gồm ngày 31", () => {
  const items = upcomingMilestones({
    active: [emp("a", "ACTIVE", null, "1990-12-23"), emp("b", "ACTIVE", null, "1990-01-22"), emp("c", "ACTIVE", null, "1990-01-23")],
    contracts: [],
    today: "2026-12-23",
    hrefOf: (id) => id,
  });
  assert.deepEqual(
    items.map((i) => [i.employeeId, i.inDays]),
    [
      ["a", 0],
      ["b", 30],
    ],
  );
});

// ---------- AC2 / AC7: phản hồi API ----------

const sample: PeopleHome = {
  today: "2026-12-23",
  overview: peopleOk({
    stats: { activeCount: 3, openPositions: null, resigned12m: 1, missingProfiles: 2 },
    byDepartment: [{ departmentId: "d1", name: "Phòng 1", count: 3 }],
    byContractType: [{ type: "OFFICIAL", count: 2 }, { type: null, count: 1 }],
    upcoming: [{ employeeId: "1", name: "NV 1", kind: "birthday", day: 2, month: 1, inDays: 10, href: "/hr/employees/1" }],
  }),
  tasks: peopleOk(
    Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, code: `HRF-${i}`, title: `Việc ${i}`, deadline: "2026-12-30", href: `/spaces/s/work-items/w${i}` })),
  ),
};

const keysOf = (o: unknown) => Object.keys(o as object).sort();
const sorted = (a: readonly string[]) => [...a].sort();

test("AC2 peopleHomeApiDto: chỉ các trường cho phép — không lương, không CCCD, không năm sinh", () => {
  const dto = peopleHomeApiDto(sample);
  assert.deepEqual(keysOf(dto), sorted(PEOPLE_HOME_FIELDS.root));
  assert.equal(dto.overview.status, "ok");
  if (dto.overview.status !== "ok") return;
  const o = dto.overview.data;
  assert.deepEqual(keysOf(o), sorted(PEOPLE_HOME_FIELDS.overview));
  assert.deepEqual(keysOf(o.stats), sorted(PEOPLE_HOME_FIELDS.stats));
  for (const d of o.by_department) assert.deepEqual(keysOf(d), sorted(PEOPLE_HOME_FIELDS.department));
  for (const c of o.by_contract_type) assert.deepEqual(keysOf(c), sorted(PEOPLE_HOME_FIELDS.contractType));
  for (const u of o.upcoming) assert.deepEqual(keysOf(u), sorted(PEOPLE_HOME_FIELDS.upcoming));
  assert.equal(dto.tasks.status, "ok");
  if (dto.tasks.status === "ok") for (const t of dto.tasks.data) assert.deepEqual(keysOf(t), sorted(PEOPLE_HOME_FIELDS.task));
  assert.deepEqual(keysOf(dto.recruitment), sorted(PEOPLE_HOME_FIELDS.recruitment));
  for (const s of dto.recruitment.funnel) assert.deepEqual(keysOf(s), sorted(PEOPLE_HOME_FIELDS.funnelStep));

  // Không khoá nào liên quan lương / CCCD / ngày sinh / ngân hàng ở bất kỳ tầng nào.
  const allKeys: string[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        allKeys.push(k);
        walk(x);
      }
  };
  walk(dto);
  for (const k of allKeys) assert.doesNotMatch(k, /salary|luong|wage|pay|id_?number|cccd|birth|bank|phone|emergency|year/i, k);
  for (const list of Object.values(PEOPLE_HOME_FIELDS)) {
    for (const k of list) assert.doesNotMatch(k, /salary|luong|id_?number|cccd|birth|bank/i, k);
  }
});

test("AC6 / AC7: Việc People tối đa 10; tuyển dụng chưa có số, phễu đủ 5 bước", () => {
  const dto = peopleHomeApiDto(sample);
  if (dto.tasks.status === "ok") assert.equal(dto.tasks.data.length, 10);
  assert.equal(dto.recruitment.open_positions, null);
  assert.deepEqual(
    dto.recruitment.funnel.map((s) => s.step),
    ["newCv", "screening", "interview", "offer", "hired"],
  );
  assert.ok(dto.recruitment.funnel.every((s) => s.count === null));
  assert.equal(RECRUIT_FUNNEL_STEPS.length, 5);
  if (dto.overview.status === "ok") assert.equal(dto.overview.data.stats.open_positions, null);
});

test("phần lỗi trả { status: 'error' }, không kéo phần khác", () => {
  const dto = peopleHomeApiDto({ ...sample, overview: PEOPLE_SECTION_ERROR });
  assert.deepEqual(dto.overview, { status: "error" });
  assert.equal(dto.tasks.status, "ok");
});
