"use server";

import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { computeGross, SALARY_MSG, type SalaryPanel } from "@/lib/hr/salary-model";
import {
  insuranceRateSchema,
  salaryAddSchema,
  salaryPolicySchema,
  taxInsuranceSchema,
  type InsuranceRateInput,
  type SalaryAddInput,
  type SalaryPolicyInput,
  type TaxInsuranceInput,
} from "@/lib/hr/salary-schema";
import {
  isSalaryApprover,
  loadInsuranceRates,
  loadSalaryBoard,
  loadSalaryBoardExport,
  loadSalaryPanel,
  loadSalaryPolicies,
  logHrAccess,
  requireSalaryAccess,
  type SalaryBoardEmployee,
} from "@/lib/hr/salary-server";
import type { InsuranceRateView, SalaryBoardData, SalaryBoardRow, SalaryPolicyView } from "@/lib/hr/salary-board-model";
import { viewerOf } from "@/lib/hr/access";
import { loadEmployeeRows } from "@/lib/hr/queries";
import type { AuthSession } from "@/lib/require-auth";

// Lương nhân viên (OGS-68): tab "Lương" của hồ sơ NV. Chỉ người có quyền hr.salary (role "HR" / "CEO" — Admin không tự có).
// Không có quyền → ghi log "bị từ chối" + ActionError. Mỗi lần xem / sửa ghi HrAccessLog (không ghi số tiền / MST).
// Nhóm action "hr-*" bị chặn với bot / MCP (src/lib/agent/os-actions-model.ts) — lương không mở qua API.
// KHÔNG ghi EmployeeHistory (tab Lịch sử hồ sơ chính chủ / HR Admin xem được → sẽ lộ lương).

const rawId = (value: unknown): string | null => (isId(value) ? value : null);

/** Tải tab Lương (giá trị hiện hành, lịch sử, thuế / BH) — ghi 1 dòng log XEM. */
export async function getEmployeeSalary(employeeId: string): Promise<SalaryPanel> {
  const id = rawId(employeeId);
  const session = await requireSalaryAccess({ action: "VIEW", section: "SALARY", employeeId: id });
  if (!id) throw new ActionError(SALARY_MSG.employeeNotFound);
  const panel = await loadSalaryPanel(id);
  if (!panel) throw new ActionError(SALARY_MSG.employeeNotFound);
  await logHrAccess({ actorUserId: session.user.id, action: "VIEW", section: "SALARY", employeeId: id, result: "ALLOWED" });
  return panel;
}

/** Thêm mức lương mới = thêm 1 dòng hiệu lực (không sửa / xoá dòng cũ). Gross server tự tính. Ghi log SỬA. Trả dữ liệu tab mới. */
export async function addEmployeeSalary(input: SalaryAddInput): Promise<SalaryPanel> {
  const id = rawId((input as { employeeId?: unknown } | null)?.employeeId);
  const session = await requireSalaryAccess({ action: "EDIT", section: "SALARY", employeeId: id });
  const data = parseInput(salaryAddSchema, input);
  // Người duyệt: chỉ để ghi lại (không có bước duyệt) — phải là tài khoản người thật, chưa khoá.
  if (data.approvedById && !(await isSalaryApprover(data.approvedById))) throw new ActionError(SALARY_MSG.approverNotFound);
  await db.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: data.employeeId }, select: { id: true } });
    if (!employee) throw new ActionError(SALARY_MSG.employeeNotFound);
    await tx.employeeSalary.create({
      data: {
        employeeId: employee.id,
        effectiveFrom: data.effectiveFrom,
        baseSalary: BigInt(data.baseSalary),
        phoneAllowance: BigInt(data.phoneAllowance),
        travelAllowance: BigInt(data.travelAllowance),
        mealAllowance: BigInt(data.mealAllowance),
        gross: BigInt(computeGross(data)),
        reason: data.reason,
        bonusAmount: data.bonusAmount == null ? null : BigInt(data.bonusAmount),
        bonusNote: data.bonusNote,
        approvedById: data.approvedById,
        createdById: session.user.id,
      },
    });
    await tx.hrAccessLog.create({
      data: { actorUserId: session.user.id, action: "EDIT", section: "SALARY", employeeId: employee.id, result: "ALLOWED" },
    });
  });
  const panel = await loadSalaryPanel(data.employeeId);
  if (!panel) throw new ActionError(SALARY_MSG.employeeNotFound);
  return panel;
}

/** Sửa tại chỗ khối Thuế / BH (MST, người phụ thuộc, số sổ BHXH, mức lương đóng BH) — giá trị hiện tại, không lịch sử. Ghi log SỬA. */
export async function saveEmployeeTaxInsurance(input: TaxInsuranceInput): Promise<SalaryPanel> {
  const id = rawId((input as { employeeId?: unknown } | null)?.employeeId);
  const session = await requireSalaryAccess({ action: "EDIT", section: "TAX_INSURANCE", employeeId: id });
  const data = parseInput(taxInsuranceSchema, input);
  const values = {
    taxCode: data.taxCode,
    dependents: data.dependents,
    socialInsuranceNumber: data.socialInsuranceNumber,
    insuranceSalary: data.insuranceSalary == null ? null : BigInt(data.insuranceSalary),
    updatedById: session.user.id,
  };
  await db.$transaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: data.employeeId }, select: { id: true } });
    if (!employee) throw new ActionError(SALARY_MSG.employeeNotFound);
    await tx.employeeTaxInsurance.upsert({
      where: { employeeId: employee.id },
      create: { employeeId: employee.id, ...values },
      update: values,
    });
    await tx.hrAccessLog.create({
      data: { actorUserId: session.user.id, action: "EDIT", section: "TAX_INSURANCE", employeeId: employee.id, result: "ALLOWED" },
    });
  });
  const panel = await loadSalaryPanel(data.employeeId);
  if (!panel) throw new ActionError(SALARY_MSG.employeeNotFound);
  return panel;
}

// ---------- Tab 6 Lương & phúc lợi (OGS-422) ----------
// Cùng luật: requireSalaryAccess (thiếu quyền → log "bị từ chối" + ActionError), rồi hàm đọc trong salary-server.ts kiểm quyền lần nữa.
// Nhật ký chỉ ghi mã nhóm + số dòng — KHÔNG ghi số tiền / tỷ lệ / nội dung chính sách.

/** NV trong phạm vi người xem (NV nghỉ việc chỉ hr.manage thấy) — cùng nguồn với danh sách nhân viên. Role = chức danh hồ sơ. */
async function boardEmployeesOf(session: AuthSession): Promise<SalaryBoardEmployee[]> {
  const rows = await loadEmployeeRows(await viewerOf(session));
  return rows.map((e) => ({ id: e.id, code: e.code, fullName: e.fullName, jobTitleName: e.jobTitleName }));
}

/** Bảng lương toàn công ty + chính sách + tỷ lệ BH — ghi 1 dòng log XEM (số dòng). */
export async function getSalaryBoard(): Promise<SalaryBoardData> {
  const session = await requireSalaryAccess({ action: "VIEW", section: "SALARY_BOARD" });
  const data = await loadSalaryBoard(session.user.id, await boardEmployeesOf(session));
  await logHrAccess({ actorUserId: session.user.id, action: "VIEW", section: "SALARY_BOARD", rowCount: data.rows.length, result: "ALLOWED" });
  return data;
}

/** Xuất bảng lương (client ghi file .xlsx): đúng NV trong phạm vi quyền, lọc theo ô tìm. Ghi log XUẤT (số dòng). */
export async function exportSalaryBoard(input?: { q?: string | null }): Promise<{ today: string; rows: SalaryBoardRow[] }> {
  const session = await requireSalaryAccess({ action: "EXPORT", section: "SALARY_BOARD" });
  const q = typeof input?.q === "string" ? input.q.slice(0, 100) : null;
  const data = await loadSalaryBoardExport(session.user.id, await boardEmployeesOf(session), q);
  await logHrAccess({ actorUserId: session.user.id, action: "EXPORT", section: "SALARY_BOARD", rowCount: data.rows.length, result: "ALLOWED" });
  return data;
}

/** Thêm 1 bản chính sách (sửa = bản mới, bản cũ giữ nguyên). Trả lại mọi bản. Ghi log SỬA. */
export async function addSalaryPolicy(input: SalaryPolicyInput): Promise<SalaryPolicyView[]> {
  const session = await requireSalaryAccess({ action: "EDIT", section: "SALARY_POLICY" });
  const data = parseInput(salaryPolicySchema, input);
  await db.$transaction(async (tx) => {
    await tx.hrSalaryPolicy.create({
      data: { type: data.type, content: data.content, effectiveDate: data.effectiveDate, createdById: session.user.id },
    });
    await tx.hrAccessLog.create({
      data: { actorUserId: session.user.id, action: "EDIT", section: "SALARY_POLICY", result: "ALLOWED" },
    });
  });
  return loadSalaryPolicies(session.user.id);
}

/** Thêm 1 bản tỷ lệ BH (sửa = bản mới, bản cũ giữ nguyên). Trả lại mọi bản. Ghi log SỬA. */
export async function addInsuranceRate(input: InsuranceRateInput): Promise<InsuranceRateView[]> {
  const session = await requireSalaryAccess({ action: "EDIT", section: "INSURANCE_RATE" });
  const data = parseInput(insuranceRateSchema, input);
  await db.$transaction(async (tx) => {
    await tx.hrInsuranceRate.create({
      data: {
        kind: data.kind,
        employeeRate: data.employeeRate.toFixed(2),
        employerRate: data.employerRate.toFixed(2),
        effectiveDate: data.effectiveDate,
        createdById: session.user.id,
      },
    });
    await tx.hrAccessLog.create({
      data: { actorUserId: session.user.id, action: "EDIT", section: "INSURANCE_RATE", result: "ALLOWED" },
    });
  });
  return loadInsuranceRates(session.user.id);
}
