import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RECRUIT_FUNNEL_STEPS } from "./people-home-model";

// OGS-198: Trang chủ People chặn vai ở MÁY CHỦ — trang gọi forbidden() và API trả 403 TRƯỚC khi đọc gì; API chỉ trả qua peopleHomeApiDto
// (dựng lại từng trường). Truy vấn không đọc bảng / trường lương, không đọc giá trị CCCD / SĐT / liên hệ khẩn cấp (chỉ điều kiện có / trống).

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("AC1 trang /overview/people và tab Tổng quan /hr/overview: kiểm canOpenPeopleHomeFor rồi forbidden() trước khi dựng phần nào", () => {
  // OGS-416: nội dung chung ở PeopleHomeBody — cả 2 trang chặn vai TRƯỚC khi vẽ khối này.
  for (const file of ["src/app/(dashboard)/overview/people/page.tsx", "src/app/(dashboard)/hr/overview/page.tsx"]) {
    const src = read(file);
    assert.doesNotMatch(src, /UnderConstruction/);
    const guard = src.indexOf("if (!(await canOpenPeopleHomeFor(session))) forbidden();");
    assert.ok(guard > 0, `${file}: thiếu chặn vai`);
    assert.ok(src.indexOf("<PeopleHomeBody") > guard, `${file}: PeopleHomeBody phải sau chặn vai`);
  }
  // Tab Tổng quan: thêm cổng khu People trước (requireHrDirectoryPage), như mọi trang /hr.
  const tab = read("src/app/(dashboard)/hr/overview/page.tsx");
  assert.ok(tab.indexOf("await requireHrDirectoryPage()") < tab.indexOf("if (!(await canOpenPeopleHomeFor(session))) forbidden();"));
  const body = read("src/components/people-home/people-home-body.tsx");
  // OGS-417: phần mới (thanh lọc + 5 KPI + biểu đồ + cảnh báo, khối Chi phí nhân sự) đứng trên; các khối cũ giữ lại bên dưới (G5).
  const parts = ["<PeopleStudioSection", "<PeoplePayrollCard", "<AttendanceCard", "<PeopleChartCard", "<PeopleFunnelCard", "<PeopleUpcomingCard", "<PeopleTasksCard"];
  let last = -1;
  for (const part of parts) {
    const at = body.indexOf(part);
    assert.ok(at > last, `${part} thiếu / sai thứ tự trong PeopleHomeBody`);
    last = at;
  }
});

test("AC1 GET /api/v1/people-home: 403 khi không được mở, kiểm trước khi đọc; trả qua peopleHomeApiDto", () => {
  const src = read("src/app/api/v1/people-home/route.ts");
  const guard = src.indexOf("if (!(await canOpenPeopleHomeFor(session))) throw new ApiV1Error(403");
  assert.ok(guard > 0, "thiếu 403");
  assert.ok(src.indexOf("loadPeopleHome(session") > guard);
  assert.match(src, /return peopleTabApiDto\(await loadPeopleHome\(session, params\)\)/);
});

test("OGS-417 AC3 khối Chi phí nhân sự: kiểm quyền lương ở máy chủ TRƯỚC khi đọc số FIN (trang + API)", () => {
  const payroll = read("src/lib/hr/people-payroll.ts");
  assert.match(payroll, /return canAccessSalary\(session\.user\.id\)/);
  const guard = payroll.indexOf("if (!(await canSeePeoplePayroll(session))) return null;");
  assert.ok(guard > 0, "loader thiếu chặn quyền");
  assert.ok(payroll.indexOf("db.finInvoice") > guard && payroll.indexOf("db.finExpense") > guard, "đọc FIN trước khi kiểm quyền");
  assert.doesNotMatch(payroll, /console\./, "không ghi số tiền ra log");
  // Trang: khối không vẽ gì khi không có quyền.
  const cards = read("src/components/people-home/people-studio-cards.tsx");
  const card = cards.slice(cards.indexOf("export async function PeoplePayrollCard"));
  assert.ok(card.indexOf("if (!(await canSeePeoplePayroll(props.session))) return null;") > 0);
  assert.ok(card.indexOf("canSeePeoplePayroll") < card.indexOf("loadPeoplePayroll"));
  // API: chỉ đọc khi có quyền (payrollSectionIf — không có quyền thì không gọi, phản hồi không có trường payroll).
  const home = read("src/lib/hr/people-home.ts");
  assert.match(home, /canSeePeoplePayroll\(session\)/);
  assert.match(home, /payrollSectionIf\(allowed,/);
});

test("AC2 đọc dữ liệu: select tường minh, không đọc lương, không đọc giá trị CCCD / SĐT / liên hệ khẩn cấp", () => {
  const src = read("src/lib/hr/people-home.ts");
  assert.doesNotMatch(src, /include:/, "không dùng include (trả nguyên bản ghi)");
  for (const m of src.matchAll(/db\.\w+\.findMany\(\{/g)) {
    const next = src.indexOf("findMany(", m.index + m[0].length);
    const body = src.slice(m.index, next > 0 ? next : undefined);
    assert.match(body, /select:/, `truy vấn thiếu select: ${body.slice(0, 60)}`);
  }
  // Khối Chi phí nhân sự (OGS-417) đọc ở people-payroll.ts (kiểm quyền lương trước) — file này không đọc bảng lương / ngân hàng.
  assert.doesNotMatch(src, /employeeSalary|salary|bank/i);
  // Trường nhạy cảm chỉ được dùng trong điều kiện (where), không bao giờ select.
  assert.doesNotMatch(src, /(idNumber|personalPhone|emergencyName|emergencyPhone|birthDate)\s*:\s*true/);
  const model = read("src/lib/hr/people-home-model.ts");
  assert.doesNotMatch(model, /salary/i);
});

test("AC4 chữ mới đủ ở vi.json và en.json (cùng khoá), phễu đủ 5 bước", () => {
  const vi = JSON.parse(read("messages/vi.json")).components.peopleHome;
  const en = JSON.parse(read("messages/en.json")).components.peopleHome;
  const flat = (o: Record<string, unknown>, p = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));
  assert.deepEqual(flat(vi).sort(), flat(en).sort());
  assert.deepEqual(Object.keys(vi.funnel.steps), [...RECRUIT_FUNNEL_STEPS]);
  assert.deepEqual(Object.values(vi.funnel.steps), ["CV mới", "Sàng lọc", "Phỏng vấn", "Mời nhận việc", "Nhận việc"]);
  assert.equal(vi.noRecruitData, "Chưa có dữ liệu tuyển dụng");
  assert.equal(vi.stats.resignedHint, "Tính từ lịch sử thay đổi");
});
