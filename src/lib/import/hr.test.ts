// node:test — chạy: node --import tsx --test src/lib/import/hr.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchColumns, sheetRows } from "@/lib/import/import-model";
import { HR_EMPLOYEE_SHEET, type HrEmployeeField } from "@/lib/import/mapping";
import { contractTypeOf, departmentNameOf, planHr } from "@/lib/import/hr";
import type { HrContext } from "@/lib/import/store";

const HEADER = ["Mã NV", "Họ tên", "Email công ty", "Phòng ban", "Chức vụ", "Loại nhân sự", "Trạng thái", "Ngày vào làm", "Ngày bắt đầu HĐ", "Ngày kết thúc HĐ"];
const rows = (r: string[][]) => sheetRows<HrEmployeeField>([HEADER, ...r], matchColumns(HR_EMPLOYEE_SHEET, HEADER));
const ctx: HrContext = {
  departments: [{ id: "bod", name: "BOD" }, { id: "fin", name: "fin" }, { id: "co", name: "Commercial  Operation" }],
  jobTitles: [{ id: "jt", name: "Kế toán viên" }],
  employees: [{ code: "NV900", workEmail: "Old@OGS.vn" }],
};

test("đổi giá trị cũ: loại hợp đồng, phòng ban", () => {
  assert.equal(contractTypeOf("Freelancer", "Internship"), "INTERN");
  assert.equal(contractTypeOf("freelancer", " INTERNSHIP "), "INTERN");
  assert.equal(contractTypeOf("Freelancer", "Designer"), "COLLABORATOR");
  assert.equal(contractTypeOf("Full-time", "Internship"), "OFFICIAL");
  assert.equal(contractTypeOf("Part-time", ""), undefined);
  assert.equal(departmentNameOf("Kinh doanh"), "Commercial Operation");
  assert.equal(departmentNameOf("Marketing"), "Marketing");
});

test("nhân sự: tên phòng so không phân biệt hoa thường / khoảng trắng; trùng email với OS; HĐ lấy ngày vào làm khi thiếu", () => {
  const plan = planHr({
    employees: rows([
      ["NV001", "An", "AN@ogs.vn", "Kế toán", "Kế toán viên", "Full-time", "Leave", "2024-01-01", "", ""],
      ["NV002", "Bình", "old@ogs.vn", "Kinh doanh", "Internship", "Freelancer", "Active", "", "", ""],
      ["NV003", "Châu", "", "Ban điều hành", "x", "Freelancer", "Đang làm", "2024-01-01", "2024-02-01", "2024-01-15"],
      ["NV004", "Dũng", "", "Ban điều hành", "x", "Full-time", "Active", "", "", ""],
      ["NV005", "Em", "", "Ban điều hành", "x", "Full-time", "Active", "2024-01-01", "", ""],
    ]),
    ctx,
    importedEmployees: new Map([["NV005", "e5"]]),
  });
  assert.deepEqual(plan.map((p) => p.outcome), ["IMPORT", "REJECTED", "REJECTED", "REJECTED", "ALREADY"]);
  const a = plan[0].data!;
  assert.deepEqual([a.departmentId, a.status, a.workEmail, a.jobTitleId, a.contract.type, a.contract.startDate], ["fin", "RESIGNED", "an@ogs.vn", "jt", "OFFICIAL", "2024-01-01"]);
  assert.equal(plan[1].issues[0].kind, "DUPLICATE");
  assert.match(plan[2].issues[0].reason, /kết thúc HĐ trước ngày bắt đầu/);
  assert.match(plan[3].issues[0].reason, /Thiếu ngày bắt đầu hợp đồng/);
});
