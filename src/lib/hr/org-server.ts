import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { EMPLOYEE_FIELD_LABEL, HR_MSG, type HistoryEntry } from "@/lib/hr/hr-model";
import { departmentNamesText, departmentsLeft, membershipOf } from "@/lib/hr/org-model";

// Trưởng phòng + phòng kiêm nhiệm (OGS-21) — chạy TRONG transaction của action gọi (đã kiểm hr.manage). Server-only.
// Mọi thay đổi phòng kiêm nhiệm / Trưởng phòng của 1 NV ghi EmployeeHistory cùng transaction.

type Tx = Prisma.TransactionClient;

async function departmentNames(tx: Tx): Promise<Map<string, string>> {
  return new Map((await tx.hrDepartment.findMany({ select: { id: true, name: true } })).map((d) => [d.id, d.name]));
}

async function writeHistory(tx: Tx, employeeId: string, actorId: string, entries: HistoryEntry[]): Promise<void> {
  if (!entries.length) return;
  await tx.employeeHistory.createMany({ data: entries.map((e) => ({ ...e, employeeId, actorUserId: actorId })) });
}

/**
 * Đặt Trưởng phòng (null = bỏ trống). Người mới phải tồn tại và chưa nghỉ việc (giữ nguyên người cũ thì không kiểm). Người chưa
 * thuộc phòng (chính / kiêm nhiệm) → tự thêm phòng kiêm nhiệm. Không đụng "Quản lý trực tiếp".
 */
export async function applyDepartmentHead(tx: Tx, departmentId: string, headId: string | null, actorId: string): Promise<void> {
  const dept = await tx.hrDepartment.findUnique({ where: { id: departmentId }, select: { id: true, name: true, headEmployeeId: true } });
  if (!dept) throw new ActionError("Phòng ban không tồn tại");
  const currentHeadId = dept.headEmployeeId;
  if (headId === currentHeadId) return;

  if (headId) {
    const head = await tx.employee.findUnique({
      where: { id: headId },
      select: { id: true, status: true, departmentId: true, secondaryDepartments: { select: { departmentId: true } } },
    });
    if (!head) throw new ActionError(HR_MSG.headNotFound);
    if (head.status === "RESIGNED") throw new ActionError(HR_MSG.headResigned);
    await tx.hrDepartment.update({ where: { id: dept.id }, data: { headEmployeeId: head.id } });

    const entries: HistoryEntry[] = [];
    const secondaryIds = head.secondaryDepartments.map((s) => s.departmentId);
    if (!membershipOf(head.departmentId, secondaryIds).has(dept.id)) {
      await tx.employeeDepartment.create({ data: { employeeId: head.id, departmentId: dept.id } });
      const names = await departmentNames(tx);
      entries.push({
        field: EMPLOYEE_FIELD_LABEL.secondaryDepartments,
        oldValue: departmentNamesText(secondaryIds, (id) => names.get(id)),
        newValue: departmentNamesText([...secondaryIds, dept.id], (id) => names.get(id)),
        isSensitive: false,
      });
    }
    entries.push({ field: EMPLOYEE_FIELD_LABEL.headOf, oldValue: null, newValue: dept.name, isSensitive: false });
    await writeHistory(tx, head.id, actorId, entries);
  } else {
    await tx.hrDepartment.update({ where: { id: dept.id }, data: { headEmployeeId: null } });
  }

  if (currentHeadId) {
    await writeHistory(tx, currentHeadId, actorId, [
      { field: EMPLOYEE_FIELD_LABEL.headOf, oldValue: dept.name, newValue: null, isSensitive: false },
    ]);
  }
}

/**
 * Đồng bộ phòng kiêm nhiệm của 1 NV sau khi lưu hồ sơ (`secondaryIds` đã chuẩn hoá, không chứa phòng chính). Phòng NV vừa rời mà
 * NV đang là Trưởng phòng → xoá Trưởng phòng của phòng đó. Trả các dòng lịch sử cần ghi (Phòng kiêm nhiệm do mainSnapshot lo).
 */
export async function syncEmployeeDepartments(
  tx: Tx,
  employeeId: string,
  before: { departmentId: string | null; secondaryIds: readonly string[] } | null,
  after: { departmentId: string | null; secondaryIds: readonly string[] },
): Promise<HistoryEntry[]> {
  await tx.employeeDepartment.deleteMany({ where: { employeeId, departmentId: { notIn: [...after.secondaryIds] } } });
  if (after.secondaryIds.length) {
    await tx.employeeDepartment.createMany({
      data: after.secondaryIds.map((departmentId) => ({ employeeId, departmentId })),
      skipDuplicates: true,
    });
  }
  if (!before) return [];
  const left = departmentsLeft(
    membershipOf(before.departmentId, before.secondaryIds),
    membershipOf(after.departmentId, after.secondaryIds),
  );
  if (!left.length) return [];
  const headed = await tx.hrDepartment.findMany({
    where: { id: { in: left }, headEmployeeId: employeeId },
    select: { id: true, name: true },
  });
  if (!headed.length) return [];
  await tx.hrDepartment.updateMany({ where: { id: { in: headed.map((d) => d.id) }, headEmployeeId: employeeId }, data: { headEmployeeId: null } });
  return headed.map((d) => ({ field: EMPLOYEE_FIELD_LABEL.headOf, oldValue: d.name, newValue: null, isSensitive: false }));
}
