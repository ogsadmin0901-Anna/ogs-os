// Bộ nhập nguồn HR (OGS-70): sheet "Nhân sự" → hồ sơ nhân viên (phòng ban CÓ SẴN trong OS) + 1 hợp đồng / người.
// planHr THUẦN (test: hr.test.ts). Đổi giá trị cũ theo mapping.ts: Leave → Nghỉ việc, Freelancer + Internship → Thực tập,
// Ban điều hành / Kế toán / Kinh doanh → BOD / FIN / Commercial Operation. Phòng ban không có → quan hệ thiếu (không tự tạo).

import { catalogKey } from "@/lib/crm/customer-catalog-model";
import { parseDateCell } from "@/lib/crm/customer-excel";
import {
  CODE_RULES,
  HR_CONTRACT_RULES,
  HR_DEPARTMENT_VALUES,
  HR_EMPLOYEE_SHEET,
  HR_EMPLOYMENT_TYPE_VALUES,
  HR_STATUS_VALUES,
  type ContractTypeValue,
  type HrEmployeeField,
} from "@/lib/import/mapping";
import {
  duplicatesIn,
  lookupValue,
  otherRows,
  reportRows,
  sheetStats,
  valueKey,
  type PlannedRow,
  type SheetRow,
  type SourceRunInput,
} from "@/lib/import/import-model";
import type { EmployeeInput, HrContext, ImportTx, NewRecord } from "@/lib/import/store";
import type { SourceResult } from "@/lib/import/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PlannedEmployee extends EmployeeInput {
  contract: { type: ContractTypeValue; number: string | null; startDate: string; endDate: string | null };
}

/** Loại hợp đồng từ Loại nhân sự + Chức vụ: luật 2 cột (Freelancer + Internship → Thực tập) thắng bảng 1 cột. */
export function contractTypeOf(employmentType: string, jobTitle: string): ContractTypeValue | undefined {
  const rule = HR_CONTRACT_RULES.find((r) => valueKey(r.employmentType) === valueKey(employmentType) && valueKey(r.jobTitle) === valueKey(jobTitle));
  return rule?.contractType ?? lookupValue(HR_EMPLOYMENT_TYPE_VALUES, employmentType);
}

/** Tên phòng ban trong OS sau khi đổi tên cũ (không có trong bảng đổi → giữ nguyên). */
export const departmentNameOf = (raw: string) => lookupValue(HR_DEPARTMENT_VALUES, raw) ?? raw;

export interface HrPlanInput {
  employees: SheetRow<HrEmployeeField>[];
  ctx: HrContext;
  importedEmployees: ReadonlyMap<string, string>;
}

export function planHr(input: HrPlanInput): PlannedRow<PlannedEmployee>[] {
  const { ctx } = input;
  const deptByName = new Map(ctx.departments.map((d) => [catalogKey(d.name), d]));
  const titleByName = new Map(ctx.jobTitles.map((t) => [catalogKey(t.name), t.id]));
  const osCodes = new Set(ctx.employees.map((e) => e.code).filter((c): c is string => !!c));
  const osEmails = new Set(ctx.employees.map((e) => e.workEmail?.toLowerCase()).filter((e): e is string => !!e));
  const rows = input.employees;
  const dupCode = duplicatesIn(rows, (r) => r.get("code"), (r) => r.rowNumber);
  const dupEmail = duplicatesIn(rows, (r) => r.get("workEmail").toLowerCase(), (r) => r.rowNumber);

  return rows.map((r): PlannedRow<PlannedEmployee> => {
    const code = r.get("code");
    const fullName = r.get("fullName");
    const base: PlannedRow<PlannedEmployee> = { rowNumber: r.rowNumber, code: code || null, name: fullName || null, outcome: "IMPORT", issues: [], data: null };
    if (code && input.importedEmployees.has(code)) return { ...base, outcome: "ALREADY" };
    const issues = base.issues;

    if (!code) issues.push({ kind: "INVALID", reason: "Thiếu mã nhân viên" });
    else {
      if (!CODE_RULES.EMPLOYEE.pattern.test(code) || code.length > 30) {
        issues.push({ kind: "NONSTANDARD", reason: `Mã nhân viên “${code}” lệch chuẩn (đúng dạng: ${CODE_RULES.EMPLOYEE.example}) — không tự sửa` });
      }
      if (dupCode.has(code)) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} trùng trong file (${otherRows(dupCode.get(code)!, r.rowNumber)})` });
      if (osCodes.has(code)) issues.push({ kind: "DUPLICATE", reason: `Mã ${code} đã có hồ sơ nhân viên trong OS — không ghép` });
    }
    if (!fullName) issues.push({ kind: "INVALID", reason: "Thiếu họ tên" });
    else if (fullName.length > 120) issues.push({ kind: "INVALID", reason: "Họ tên tối đa 120 ký tự" });

    const email = r.get("workEmail").toLowerCase();
    if (email) {
      if (!EMAIL_RE.test(email) || email.length > 255) issues.push({ kind: "INVALID", reason: `Email công ty “${email}” không hợp lệ` });
      if (dupEmail.has(email)) issues.push({ kind: "DUPLICATE", reason: `Email ${email} trùng trong file (${otherRows(dupEmail.get(email)!, r.rowNumber)})` });
      if (osEmails.has(email)) issues.push({ kind: "DUPLICATE", reason: `Email ${email} đã có hồ sơ nhân viên trong OS — không ghép` });
    }

    const deptRaw = r.get("department");
    const deptName = departmentNameOf(deptRaw);
    const dept = deptRaw ? deptByName.get(catalogKey(deptName)) : undefined;
    if (!deptRaw) issues.push({ kind: "MISSING_RELATION", reason: "Thiếu phòng ban" });
    else if (!dept) {
      const mapped = deptName !== deptRaw ? ` (đổi thành “${deptName}”)` : "";
      issues.push({ kind: "MISSING_RELATION", reason: `Phòng ban “${deptRaw}”${mapped} chưa có trong OS — không tự tạo` });
    }

    const statusRaw = r.get("status");
    const status = lookupValue(HR_STATUS_VALUES, statusRaw);
    if (!statusRaw) issues.push({ kind: "INVALID", reason: "Thiếu trạng thái nhân sự" });
    else if (!status) issues.push({ kind: "INVALID", reason: `Trạng thái “${statusRaw}” không có trong bảng đổi giá trị` });

    const typeRaw = r.get("employmentType");
    const jobTitle = r.get("jobTitle");
    const contractType = typeRaw ? contractTypeOf(typeRaw, jobTitle) : undefined;
    if (!typeRaw) issues.push({ kind: "INVALID", reason: "Thiếu loại nhân sự" });
    else if (!contractType) issues.push({ kind: "INVALID", reason: `Loại nhân sự “${typeRaw}” không có trong bảng đổi giá trị` });

    const date = (field: HrEmployeeField, label: string) => {
      const raw = r.get(field);
      if (!raw) return null;
      const d = parseDateCell(raw);
      if (!d) issues.push({ kind: "INVALID", reason: `${label} “${raw.slice(0, 30)}” không phải ngày` });
      return d;
    };
    const startDate = date("startDate", "Ngày vào làm");
    const contractStart = date("contractStart", "Ngày bắt đầu HĐ") ?? startDate;
    const contractEnd = date("contractEnd", "Ngày kết thúc HĐ");
    if (!contractStart && !r.get("contractStart") && !r.get("startDate")) {
      issues.push({ kind: "INVALID", reason: "Thiếu ngày bắt đầu hợp đồng (hoặc ngày vào làm)" });
    }
    if (contractStart && contractEnd && contractEnd < contractStart) issues.push({ kind: "INVALID", reason: "Ngày kết thúc HĐ trước ngày bắt đầu" });
    const number = r.get("contractNumber");
    if (number.length > 60) issues.push({ kind: "INVALID", reason: "Số HĐ tối đa 60 ký tự" });

    if (issues.length) return { ...base, outcome: "REJECTED" };
    return {
      ...base,
      data: {
        code,
        fullName,
        workEmail: email || null,
        departmentId: dept!.id,
        jobTitleId: titleByName.get(catalogKey(jobTitle)) ?? null,
        status: status!,
        startDate,
        contract: { type: contractType!, number: number || null, startDate: contractStart!, endDate: contractEnd },
      },
    };
  });
}

/** Ghi nguồn HR trong transaction `tx`. */
export async function importHr(tx: ImportTx, input: SourceRunInput): Promise<SourceResult> {
  const sheet = HR_EMPLOYEE_SHEET.sheet;
  const [ctx, importedEmployees] = await Promise.all([tx.hrContext(), tx.activeKeys("HR", sheet, "EMPLOYEE")]);
  const plan = planHr({ employees: (input.tables.get(sheet) ?? []) as SheetRow<HrEmployeeField>[], ctx, importedEmployees });
  const records: NewRecord[] = [];
  let employees = 0;
  for (const row of plan) {
    if (row.outcome !== "IMPORT" || !row.data) continue;
    const { contract, ...emp } = row.data;
    const employeeId = await tx.createEmployee(emp);
    const contractId = await tx.createContract({ employeeId, ...contract, note: `Nhập từ Sheet HR — lô ${input.batchCode}` });
    records.push(
      { source: "HR", sheet, sourceKey: emp.code, entityType: "EMPLOYEE", entityId: employeeId },
      { source: "HR", sheet, sourceKey: emp.code, entityType: "EMPLOYEE_CONTRACT", entityId: contractId },
    );
    employees++;
  }
  await tx.addRecords(input.batchId, records);
  await tx.sealRecords(input.batchId, "HR");
  return {
    source: "HR",
    status: "DONE",
    sheets: [sheetStats("HR", sheet, plan)],
    money: [],
    rows: reportRows("HR", sheet, plan),
    created: { EMPLOYEE: employees, EMPLOYEE_CONTRACT: employees },
    error: null,
  };
}
