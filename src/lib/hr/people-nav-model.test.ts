import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_ROLE_GRANTS, V63_ACCOUNT_GRANTS, V63_ROLE_GRANTS, type PermissionKey } from "@/lib/rbac/catalog";
import type { UserGrants } from "@/lib/rbac/permission-model";
import type { V63Role } from "@/lib/rbac/v63-model";
import { attendanceTabAllowed } from "@/lib/app-shell/v63-frame-model";
import {
  activeHrSub,
  activeHrTab,
  canEnterPeopleArea,
  canManageHr,
  canSeeSalary,
  defaultHrHref,
  HR_ATTENDANCE_TABS,
  HR_HREF,
  HR_TAB_ORDER,
  hrAttendanceHref,
  hrAttendanceTabs,
  hrNavTabs,
  parseHrAttendanceTab,
  peopleAreaBlocked,
  type HrNavAccess,
} from "./people-nav-model";

// OGS-204 — People gom 5 tab (W10); OGS-416 — khung 8 tab People Studio V1. Test tự động cho AC (bản chạy thử chưa dựng được tài khoản V6.3).

const root = join(__dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

function grants(keys: readonly string[], extra: Partial<UserGrants> = {}): UserGrants {
  return { isAdmin: false, isSystem: false, keys: new Set(keys), v63Role: null, ...extra };
}

/** Quyền thực tế của 1 vai V6.3 (bảng quyền OGS-166 + quyền tài khoản OGS-168). */
function v63(role: V63Role, more: readonly PermissionKey[] = []): UserGrants {
  const key = `v63_${role}` as const;
  const account = (V63_ACCOUNT_GRANTS as Partial<Record<string, PermissionKey[]>>)[key] ?? [];
  return grants([...V63_ROLE_GRANTS[key], ...account, ...more], { v63Role: role });
}

const legacy = (role: keyof typeof DEFAULT_ROLE_GRANTS) => grants(DEFAULT_ROLE_GRANTS[role] ?? []);

test("AC1: vai V6.3 không có people.view bị chặn khỏi khu People; CEO / People vào được", () => {
  for (const role of ["mgr", "staff", "fin"] as const) {
    assert.equal(peopleAreaBlocked(v63(role)), true, role);
    assert.equal(canEnterPeopleArea(v63(role)), false, role);
  }
  for (const role of ["ceo", "ppl"] as const) {
    assert.equal(peopleAreaBlocked(v63(role)), false, role);
    assert.equal(canEnterPeopleArea(v63(role)), true, role);
    assert.equal(canManageHr(v63(role)), true, role);
  }
});

test("AC1: vai V6.3 thiếu people.view mà có role cũ mang hr.manage / hr.salary vẫn bị chặn (cả quản lý hồ sơ lẫn lương)", () => {
  const staffWithHr = v63("staff", ["hr.view", "hr.manage", "hr.salary"]);
  assert.equal(canEnterPeopleArea(staffWithHr), false);
  assert.equal(canManageHr(staffWithHr), false);
  assert.equal(canSeeSalary(staffWithHr), false);
});

test("AC1: người dùng cũ (không có vai V6.3) giữ quyền như trước", () => {
  // HR / HR Admin (hr.manage), CEO cũ (hr.view) vào được; nhân viên thường không — như OGS-146.
  assert.equal(canEnterPeopleArea(legacy("hr")), true);
  assert.equal(canEnterPeopleArea(legacy("hr_admin")), true);
  assert.equal(canManageHr(legacy("hr_admin")), true);
  assert.equal(canSeeSalary(legacy("hr")), true);
  assert.equal(canEnterPeopleArea(grants(["companyHub.view"])), false);
  assert.equal(peopleAreaBlocked(grants([])), false);
  // Admin: vào được (bypass), không tự có lương (quyền chỉ gán).
  const admin = grants([], { isAdmin: true });
  assert.equal(canEnterPeopleArea(admin), true);
  assert.equal(canManageHr(admin), true);
  assert.equal(canSeeSalary(admin), false);
  // Admin có vai V6.3: people.view qua bypass → không bị chặn. Bot không bao giờ có vai V6.3.
  assert.equal(canEnterPeopleArea(grants([], { isAdmin: true, v63Role: "staff" })), true);
  assert.equal(canEnterPeopleArea(grants([], { isSystem: true })), true);
  // Giá trị v63_role lạ = người dùng cũ.
  assert.equal(peopleAreaBlocked(grants(["hr.manage"], { v63Role: "xyz" })), false);
});

test("AC2: lương chỉ người có hr.salary (CEO V6.3 có, People V6.3 không)", () => {
  assert.equal(canSeeSalary(v63("ceo")), true);
  assert.equal(canSeeSalary(v63("ppl")), false);
  assert.equal(canSeeSalary(v63("ppl", ["hr.salary"])), true);
});

const FULL: HrNavAccess = { canManage: true, canViewRoles: true, canViewUsers: true, canReassign: true, canSalary: true, canFiles: true, canOverview: true };

test("OGS-416 AC1: 8 tab đúng thứ tự; mục con / nút phụ đúng chỗ", () => {
  const tabs = hrNavTabs(FULL);
  assert.deepEqual(
    tabs.map((t) => t.key),
    ["overview", "work", "staff", "org", "accounts", "salary", "attendance", "files"],
  );
  assert.deepEqual([...HR_TAB_ORDER], ["overview", "work", "staff", "org", "accounts", "salary", "attendance", "files"]);
  assert.equal(tabs.find((t) => t.key === "overview")?.href, "/hr/overview");
  assert.equal(tabs.find((t) => t.key === "work")?.href, "/hr/work");
  assert.equal(tabs.find((t) => t.key === "staff")?.href, "/hr/employees");
  assert.ok(tabs.every((t) => !t.locked));
  const org = tabs.find((t) => t.key === "org");
  assert.deepEqual(org?.extra, { key: "catalog", href: HR_HREF.catalog });
  const accounts = tabs.find((t) => t.key === "accounts");
  assert.equal(accounts?.href, HR_HREF.accounts);
  assert.deepEqual(
    accounts?.subs.map((s) => s.key),
    ["accounts", "system", "roles", "reassign"],
  );
  assert.equal(accounts?.subs.find((s) => s.key === "system")?.href, "/hr/accounts/system");
});

test("OGS-416 AC3: không có hr.salary → tab Lương vẫn hiện nhưng khoá (không tô sáng); không hr.manage → không có nút Danh mục", () => {
  const tabs = hrNavTabs({ ...FULL, canSalary: false, canManage: false });
  const salary = tabs.find((t) => t.key === "salary");
  assert.equal(salary?.locked, true);
  assert.deepEqual(salary?.paths, []);
  assert.equal(activeHrTab(tabs, "/hr/salary"), null);
  assert.equal(tabs.find((t) => t.key === "org")?.extra, null);
  // Có quyền → tab thường.
  assert.equal(hrNavTabs(FULL).find((t) => t.key === "salary")?.locked, undefined);
});

test("OGS-416 G4: tab ngoài quyền khác vẫn ẩn (Tổng quan, Tài khoản & quyền, Working File); Công việc luôn có", () => {
  const hr = hrNavTabs({ canManage: true, canViewRoles: true, canViewUsers: false, canReassign: false, canSalary: true });
  const accounts = hr.find((t) => t.key === "accounts");
  assert.equal(accounts?.href, HR_HREF.roles);
  assert.deepEqual(
    accounts?.subs.map((s) => s.key),
    ["roles"],
  );
  const none = hrNavTabs({ canManage: false, canViewRoles: false, canViewUsers: false, canReassign: false, canSalary: false });
  assert.deepEqual(
    none.map((t) => t.key),
    ["work", "staff", "org", "salary", "attendance"],
  );
  assert.equal(none.find((t) => t.key === "salary")?.locked, true);
});

test("OGS-416 G2: tab mặc định = Tổng quan nếu xem được Trang chủ People, không thì Nhân viên (bỏ qua ô Công việc)", () => {
  assert.equal(defaultHrHref(FULL), "/hr/overview");
  assert.equal(defaultHrHref({ ...FULL, canOverview: false }), "/hr/employees");
  assert.equal(defaultHrHref({ ...FULL, canOverview: undefined }), "/hr/employees");
});

test("OGS-416 AC2: link cũ /hr/… tô sáng đúng tab", () => {
  const tabs = hrNavTabs(FULL);
  assert.equal(activeHrTab(tabs, "/hr/overview"), "overview");
  assert.equal(activeHrTab(tabs, "/hr/work"), "work");
  assert.equal(activeHrTab(tabs, "/hr/employees"), "staff");
  assert.equal(activeHrTab(tabs, "/hr/employees/e1"), "staff");
  assert.equal(activeHrTab(tabs, "/hr/employees/new"), "staff");
  assert.equal(activeHrTab(tabs, "/hr/org"), "org");
  assert.equal(activeHrTab(tabs, "/hr/catalog"), "org");
  assert.equal(activeHrTab(tabs, "/hr/roles"), "accounts");
  assert.equal(activeHrTab(tabs, "/hr/reassign"), "accounts");
  assert.equal(activeHrTab(tabs, "/hr/accounts"), "accounts");
  assert.equal(activeHrTab(tabs, "/hr/salary?employee=e1"), "salary");
  assert.equal(activeHrTab(tabs, "/hr/attendance"), "attendance");
  assert.equal(activeHrTab(tabs, "/hr/attendance?tab=settings"), "attendance");
  assert.equal(activeHrTab(tabs, "/hr/files"), "files");
  assert.equal(activeHrTab(tabs, "/hr/organization"), null);
  const accounts = tabs.find((t) => t.key === "accounts");
  assert.equal(activeHrSub(accounts?.subs ?? [], "/hr/reassign"), "reassign");
  assert.equal(activeHrSub(accounts?.subs ?? [], "/hr/roles"), "roles");
  // OGS-421: /hr/accounts/system nằm dưới /hr/accounts — mục dài nhất thắng.
  assert.equal(activeHrTab(tabs, "/hr/accounts/system"), "accounts");
  assert.equal(activeHrSub(accounts?.subs ?? [], "/hr/accounts/system"), "system");
  assert.equal(activeHrSub(accounts?.subs ?? [], "/hr/accounts"), "accounts");
});

test("OGS-416 AC4: tab 7 chỉ có Báo cáo · Duyệt OT · Cài đặt chấm công — không có Chấm công của tôi / OT của tôi", () => {
  assert.deepEqual([...HR_ATTENDANCE_TABS], ["report", "ot-approve", "settings"]);
  assert.ok(!(HR_ATTENDANCE_TABS as readonly string[]).includes("mine"));
  assert.ok(!(HR_ATTENDANCE_TABS as readonly string[]).includes("my-ot"));
  // Vai thấy mục nào theo đúng luật /attendance (attendanceTabAllowed).
  const of = (role: V63Role | null) => hrAttendanceTabs((tab) => attendanceTabAllowed(tab, role));
  assert.deepEqual(of("ceo"), ["report", "ot-approve", "settings"]);
  assert.deepEqual(of("ppl"), ["report", "ot-approve", "settings"]);
  assert.deepEqual(of(null), []);
  // ?tab= trống / lạ / mine → mục đầu tiên; mục có thật ngoài quyền → forbidden; không mục nào → null (ô trống).
  const all = of("ceo");
  assert.equal(parseHrAttendanceTab(undefined, all), "report");
  assert.equal(parseHrAttendanceTab("mine", all), "report");
  assert.equal(parseHrAttendanceTab("settings", all), "settings");
  assert.equal(parseHrAttendanceTab(["ot-approve"], all), "ot-approve");
  assert.equal(parseHrAttendanceTab("settings", ["ot-approve"]), "forbidden");
  assert.equal(parseHrAttendanceTab(undefined, []), null);
  assert.equal(hrAttendanceHref("settings"), "/hr/attendance?tab=settings");
  // Trang tab 7 vẽ thẳng 3 khối quản lý, không còn khối Chấm công của tôi.
  const page = read("src/app/(dashboard)/hr/attendance/page.tsx");
  assert.match(page, /if \(tab === "forbidden"\) forbidden\(\);/);
  assert.doesNotMatch(page, /AttendancePanel\b|OtMinePanel/);
});

test("OGS-416 AC3: thử đủ vai — CEO, People, Tài chính & Nhân sự, Staff, người dùng cũ", () => {
  // Trang con tự tính cờ lương bằng canSeeSalary (canAccessSalary); ở đây mô phỏng thanh tab của từng vai.
  const navOf = (g: UserGrants): HrNavAccess | null =>
    canEnterPeopleArea(g)
      ? { canManage: canManageHr(g), canViewRoles: false, canViewUsers: false, canReassign: false, canSalary: canSeeSalary(g) }
      : null;
  // CEO: tab Lương mở được.
  assert.equal(hrNavTabs(navOf(v63("ceo"))!).find((t) => t.key === "salary")?.locked, undefined);
  // People: vào khu được, tab Lương khoá.
  assert.equal(hrNavTabs(navOf(v63("ppl"))!).find((t) => t.key === "salary")?.locked, true);
  // Tài chính & Nhân sự (không có hr.salary): vào khu được, tab Lương khoá. Staff: không vào được khu People (chặn như hiện nay).
  assert.equal(hrNavTabs(navOf(v63("finppl"))!).find((t) => t.key === "salary")?.locked, true);
  assert.equal(navOf(v63("staff")), null);
  // Người dùng cũ: HR có hr.salary → mở; người dùng thường không vào được khu.
  assert.equal(hrNavTabs(navOf(legacy("hr"))!).find((t) => t.key === "salary")?.locked, undefined);
  assert.equal(navOf(grants(["companyHub.view"])), null);
});

test("OGS-416: trang /hr chuyển về tab mặc định, tab Lương khoá vẫn bị máy chủ chặn khi mở thẳng link", () => {
  const hr = read("src/app/(dashboard)/hr/page.tsx");
  assert.match(hr, /requireHrDirectoryPage\(\)/);
  assert.match(hr, /redirect\(defaultHrHref\(await loadHrNavAccess\(session, viewer\)\)\)/);
  // Tab Công việc: OGS-418 thay ô trống "Đang làm" bằng màn việc thật — cổng vào giữ requireHrDirectoryPage (chi tiết: people-work-wiring.test.ts).
  const work = read("src/app/(dashboard)/hr/work/page.tsx");
  assert.match(work, /requireHrDirectoryPage\(\)/);
  assert.match(work, /<PeopleWorkTab /);
  assert.doesNotMatch(work, /db\./);
  // Thanh tab: tab khoá là nút (không phải link), có biểu tượng khoá + chữ "Chỉ CEO và người được CEO cấp quyền".
  const ui = read("src/components/hr/hr-ui.tsx");
  assert.match(ui, /if \(tab\.locked\) \{\s*return \(\s*<button/);
  assert.match(ui, /<Lock className/);
  const vi = JSON.parse(read("messages/vi.json")).components.hr.hrUi;
  const en = JSON.parse(read("messages/en.json")).components.hr.hrUi;
  assert.equal(vi.khoaLuong, "Chỉ CEO và người được CEO cấp quyền");
  assert.equal(typeof en.khoaLuong, "string");
  assert.deepEqual(
    HR_TAB_ORDER.map((k) => vi.tab[k]),
    ["Tổng quan", "Công việc", "Nhân viên", "Tổ chức", "Tài khoản & quyền", "Lương & phúc lợi", "Chấm công & OT", "Working File"],
  );
  assert.ok(HR_TAB_ORDER.every((k) => typeof en.tab[k] === "string"));
});

test("máy chủ: cổng khu Nhân sự / People, lương, tải hợp đồng đều qua luật V6.3 (AC1, AC2, AC5)", () => {
  const access = read("src/lib/hr/access.ts");
  // Trang + action danh sách / sơ đồ: requireHrDirectory(Page) → canViewHrDirectory → canEnterPeopleArea.
  assert.match(access, /return canEnterPeopleArea\(await getUserGrants\(userId\)\)/);
  // hr.manage (thêm / sửa hồ sơ, danh mục, ngày sinh, hợp đồng) đi qua canManageHr.
  assert.match(access, /canManage: canManageHr\(await getUserGrants\(session\.user\.id\)\)/);
  // Lương: canAccessSalary → canSeeSalary; action getEmployeeSalary vẫn ghi log XEM.
  const salary = read("src/lib/hr/salary-server.ts");
  assert.match(salary, /return canSeeSalary\(await getUserGrants\(userId\)\)/);
  const salaryActions = read("src/actions/hr-salary.ts");
  assert.match(salaryActions, /requireSalaryAccess\(\{ action: "VIEW", section: "SALARY", employeeId: id \}\)/);
  assert.match(salaryActions, /logHrAccess\(\{ actorUserId: session\.user\.id, action: "VIEW", section: "SALARY", employeeId: id, result: "ALLOWED" \}\)/);
  // Tab Lương: chặn + log "bị từ chối" khi thiếu quyền; dữ liệu lương chỉ tải qua SalaryTab (action có log).
  const page = read("src/app/(dashboard)/hr/salary/page.tsx");
  assert.match(page, /if \(!nav\.canSalary\) \{\s*await logHrAccess\([^)]*result: "DENIED"/);
  assert.match(read("src/components/hr/salary-history-view.tsx"), /<SalaryTab key=\{selectedId\} employeeId=\{selectedId\} \/>/);
  // Tải file hợp đồng lên: hr.manage theo luật V6.3.
  assert.match(read("src/app/api/upload-hr-contract/route.ts"), /canManageHr\(await getUserGrants\(session\.user\.id\)\)/);
  // Luật đường dẫn /hr (scope v63) vẫn còn — trang mới dưới /hr cũng được chặn ở layout.
  assert.match(read("src/lib/app-shell/v63-nav-model.ts"), /\["\/hr", \["people\.view"\], "v63"\]/);
});

test("AC2: Ngày sinh chỉ đọc / trả về cho hr.manage (lọc ở máy chủ)", () => {
  const queries = read("src/lib/hr/queries.ts");
  assert.match(queries, /viewer\.canManage\s*\? db\.employeePersonal\.findMany/);
  assert.match(queries, /birthDate: viewer\.canManage \? birthDateOf\(birthBy\.get\(r\.id\)\) : null/);
});
