import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-422 (tab 6 Lương & phúc lợi): người không có quyền lương không thấy số ở bất cứ đường nào — mọi action mới chặn ở máy chủ
// (requireSalaryAccess ghi log "bị từ chối"), mọi hàm đọc mới trong salary-server.ts tự kiểm quyền TRƯỚC khi đọc DB. DB chỉ thêm.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** Thân hàm `export async function <name>` (tới hàm export kế tiếp). */
function fnBody(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy hàm ${name}`);
  const next = src.indexOf("\nexport ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
}

test("AC1: mọi action lương mới chặn quyền lương ĐẦU TIÊN (ghi log bị từ chối) rồi mới đọc / ghi", () => {
  const src = read("src/actions/hr-salary.ts");
  const cases: [string, string][] = [
    ["getSalaryBoard", 'requireSalaryAccess({ action: "VIEW", section: "SALARY_BOARD" })'],
    ["exportSalaryBoard", 'requireSalaryAccess({ action: "EXPORT", section: "SALARY_BOARD" })'],
    ["addSalaryPolicy", 'requireSalaryAccess({ action: "EDIT", section: "SALARY_POLICY" })'],
    ["addInsuranceRate", 'requireSalaryAccess({ action: "EDIT", section: "INSURANCE_RATE" })'],
    ["addEmployeeSalary", 'requireSalaryAccess({ action: "EDIT", section: "SALARY", employeeId: id })'],
  ];
  for (const [name, guard] of cases) {
    const body = fnBody(src, name);
    const at = body.indexOf(guard);
    assert.ok(at > 0, `${name}: thiếu ${guard}`);
    for (const read of ["db.", "load", "parseInput("]) {
      const first = body.indexOf(read, body.indexOf("{"));
      if (first >= 0) assert.ok(first > at, `${name}: ${read} đứng trước bước chặn quyền`);
    }
  }
  // Mọi action khác trong file cũng đi qua requireSalaryAccess.
  for (const m of src.matchAll(/export async function (\w+)\(/g)) {
    assert.match(fnBody(src, m[1]), /await requireSalaryAccess\(/, `${m[1]} không chặn quyền lương`);
  }
  // Nhóm action hr-* bị chặn với bot / MCP.
  assert.match(read("src/lib/agent/os-actions-model.ts"), /\/\^hr-\/,/);
});

test("AC1: hàm đọc bảng / chính sách / tỷ lệ BH / xuất file tự kiểm quyền lương trước khi đọc DB", () => {
  const src = read("src/lib/hr/salary-server.ts");
  assert.match(src, /async function assertSalaryAccess\(actorUserId: string\): Promise<void> \{\s*if \(!\(await canAccessSalary\(actorUserId\)\)\) throw new ActionError\(SALARY_MSG\.forbidden\);/);
  for (const name of ["loadSalaryPolicies", "loadInsuranceRates", "loadSalaryBoardRows", "loadSalaryBoard", "loadSalaryBoardExport"]) {
    const body = fnBody(src, name);
    const guard = body.indexOf("await assertSalaryAccess(actorUserId);");
    assert.ok(guard > 0, `${name}: thiếu kiểm quyền`);
    const firstDb = body.indexOf("db.");
    if (firstDb >= 0) assert.ok(firstDb > guard, `${name}: đọc DB trước khi kiểm quyền`);
  }
  // Bot / MCP / app: canAccessSalary luôn false.
  assert.match(fnBody(src, "canAccessSalary"), /if \(viaApiContext\(\)\) return false;/);
});

test("AC8: nhật ký truy cập không nhận số tiền / tỷ lệ / nội dung — chỉ mã nhóm + số dòng", () => {
  const src = read("src/lib/hr/salary-server.ts");
  const entry = src.slice(src.indexOf("export interface HrAccessEntry"), src.indexOf("}", src.indexOf("export interface HrAccessEntry")));
  assert.doesNotMatch(entry, /amount|salary|rate|content|bonus/i);
  const actions = read("src/actions/hr-salary.ts");
  for (const m of actions.matchAll(/hrAccessLog\.create\(\{\s*data: \{([^}]*)\}/g)) {
    assert.doesNotMatch(m[1], /amount|Salary\b|Rate\b|content|bonus/, `log có dữ liệu lương: ${m[1]}`);
  }
  assert.doesNotMatch(actions, /console\./);
  assert.doesNotMatch(src, /console\./);
});

test("trang /hr/salary: chặn + log bị từ chối trước khi dựng gì; dữ liệu chỉ tải qua action có kiểm quyền", () => {
  const page = read("src/app/(dashboard)/hr/salary/page.tsx");
  const guard = page.indexOf("if (!nav.canSalary) {");
  assert.ok(guard > 0);
  assert.ok(page.indexOf("loadEmployeeRows(") > guard, "đọc NV trước khi chặn quyền");
  assert.doesNotMatch(page, /employeeSalary|loadSalary/, "trang không đọc số lương");
  const board = read("src/components/hr/salary-board.tsx");
  assert.match(board, /await getSalaryBoard\(\)/);
  assert.match(board, /await exportSalaryBoard\(/);
});

test("DB OGS-422: file SQL chỉ thêm — không xoá / sửa / gieo dòng, không BEGIN / COMMIT", () => {
  const sql = read("prisma/sql/2027-01-01-ogs422-salary-board.sql")
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(sql, /\b(UPDATE\s+"|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|DROP\s+TABLE|DROP\s+COLUMN|ALTER\s+COLUMN)/i);
  assert.doesNotMatch(sql, /^\s*\\/m, "không lệnh psql");
  // Trigger chặn sửa dòng lương (bootstrap chạy lại mỗi lần phát hành) có cả 2 cột thưởng — thêm qua information_schema (khi đã có cột).
  const boot = read("prisma/sql/bootstrap.sql");
  assert.match(boot, /"gross", "reason", "createdAt"';/);
  assert.match(boot, /cols := cols \|\| ', "bonusAmount", "bonusNote"';/);
  assert.doesNotMatch(boot, /"hr_employee_salary_append_only"[\s\S]{0,400}"approvedById", /, "không khoá người duyệt (cần SetNull)");
});

test("AC6: Tab 6 không ghi sang P&L — chi phí lương People vẫn chỉ đọc từ FIN", () => {
  for (const file of ["src/actions/hr-salary.ts", "src/lib/hr/salary-server.ts"]) {
    assert.doesNotMatch(read(file), /finExpense|finInvoice|pnl/i, `${file} đụng tới FIN / P&L`);
  }
  assert.doesNotMatch(read("src/lib/hr/people-payroll.ts"), /employeeSalary|hrInsuranceRate|loadSalaryBoard/);
});
