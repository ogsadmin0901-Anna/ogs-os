"use server";

import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { computeGross, SALARY_MSG, type SalaryPanel } from "@/lib/hr/salary-model";
import { salaryAddSchema, taxInsuranceSchema, type SalaryAddInput, type TaxInsuranceInput } from "@/lib/hr/salary-schema";
import { loadSalaryPanel, logHrAccess, requireSalaryAccess } from "@/lib/hr/salary-server";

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
