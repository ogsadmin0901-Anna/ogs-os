import "server-only";
import type { HrAccessAction } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { getUserGrants } from "@/lib/rbac/can";
import { canSeeSalary } from "@/lib/hr/people-nav-model";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { currentMobileUserId } from "@/lib/mobile/context";
import { vnToday } from "@/lib/calendar-time";
import { toYmd } from "@/lib/hr/hr-model";
import {
  currentSalaryRow,
  SALARY_MSG,
  sortSalaryRows,
  type HrAccessSection,
  type SalaryExportColumns,
  type SalaryPanel,
  type SalaryRowView,
} from "@/lib/hr/salary-model";

export type { SalaryExportColumns, SalaryPanel } from "@/lib/hr/salary-model";

// Lương nhân viên (OGS-68). Server-only, KHÔNG "use server". DUY NHẤT nơi đọc bảng hr_employee_salary / hr_employee_tax_insurance.
// Mọi đường vào (tab Lương, link ?tab=salary, xuất Excel, action) gọi canAccessSalary / requireSalaryAccess ở đây và ghi
// HrAccessLog (không ghi giá trị lương / MST). Quyền = hr.salary qua can() — Admin KHÔNG tự có (permission-model.ts).

/** Gọi từ bot AI / MCP / app (API) → không bao giờ được xem lương (spec: không mở lương qua API / MCP). */
function viaApiContext(): boolean {
  return !!(currentAgentUserId() || currentPersonUserId() || currentMcpUserId() || currentMobileUserId());
}

/**
 * Người này xem / sửa / xuất lương được không (role mang hr.salary; không qua API / MCP; vai V6.3 cần thêm people.view — OGS-204).
 * Không ghi log.
 */
export async function canAccessSalary(userId: string): Promise<boolean> {
  if (viaApiContext()) return false;
  return canSeeSalary(await getUserGrants(userId));
}

export interface HrAccessEntry {
  actorUserId: string | null;
  action: HrAccessAction;
  section: HrAccessSection;
  employeeId?: string | null;
  rowCount?: number | null;
  result: "ALLOWED" | "DENIED";
}

/** Ghi 1 dòng nhật ký truy cập. KHÔNG nhận giá trị lương / MST (kiểu chỉ có mã + số dòng). */
export async function logHrAccess(entry: HrAccessEntry): Promise<void> {
  await db.hrAccessLog.create({
    data: {
      actorUserId: entry.actorUserId,
      action: entry.action,
      section: entry.section,
      employeeId: entry.employeeId ?? null,
      rowCount: entry.rowCount ?? null,
      result: entry.result,
    },
  });
}

/**
 * Cần quyền lương — không có: ghi log "bị từ chối" rồi ném ActionError (server chặn cả khi gọi thẳng action / URL).
 * Có quyền: KHÔNG ghi log ở đây — nơi gọi ghi log "thành công" sau khi làm xong (để log khớp việc đã xảy ra).
 */
export async function requireSalaryAccess(ctx: {
  action: HrAccessAction;
  section: HrAccessSection;
  employeeId?: string | null;
}): Promise<AuthSession> {
  const session = await requireAuth();
  if (await canAccessSalary(session.user.id)) return session;
  await logHrAccess({ actorUserId: session.user.id, ...ctx, result: "DENIED" });
  throw new ActionError(SALARY_MSG.forbidden);
}

// ---------- Đọc dữ liệu (chỉ gọi SAU khi đã kiểm quyền) ----------

const num = (v: bigint | null | undefined): number => (v == null ? 0 : Number(v));

/** Dữ liệu tab Lương của 1 NV. null = không có NV. */
export async function loadSalaryPanel(employeeId: string): Promise<SalaryPanel | null> {
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { id: true } });
  if (!employee) return null;
  const [rows, tax] = await Promise.all([
    db.employeeSalary.findMany({
      where: { employeeId },
      orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
      take: 500,
      select: {
        id: true,
        effectiveFrom: true,
        baseSalary: true,
        phoneAllowance: true,
        travelAllowance: true,
        mealAllowance: true,
        gross: true,
        reason: true,
        createdAt: true,
        createdBy: { select: { name: true } },
      },
    }),
    db.employeeTaxInsurance.findUnique({ where: { employeeId } }),
  ]);
  const views: SalaryRowView[] = sortSalaryRows(
    rows.map((r) => ({
      id: r.id,
      effectiveFrom: toYmd(r.effectiveFrom),
      baseSalary: num(r.baseSalary),
      phoneAllowance: num(r.phoneAllowance),
      travelAllowance: num(r.travelAllowance),
      mealAllowance: num(r.mealAllowance),
      gross: num(r.gross),
      reason: r.reason,
      createdByName: r.createdBy?.name ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  );
  const today = vnToday();
  return {
    employeeId,
    today,
    currentId: currentSalaryRow(views, today)?.id ?? null,
    rows: views,
    taxInsurance: {
      taxCode: tax?.taxCode ?? null,
      dependents: tax?.dependents ?? 0,
      socialInsuranceNumber: tax?.socialInsuranceNumber ?? null,
      insuranceSalary: tax?.insuranceSalary == null ? null : num(tax.insuranceSalary),
      updatedAt: tax?.updatedAt.toISOString() ?? null,
    },
  };
}

/** Lương hiện hành + thuế / BH của các NV được xuất. Chỉ gọi khi đã kiểm quyền lương. */
export async function loadSalaryExport(employeeIds: string[]): Promise<Record<string, SalaryExportColumns>> {
  if (employeeIds.length === 0) return {};
  const today = vnToday();
  const [rows, taxes] = await Promise.all([
    db.employeeSalary.findMany({
      where: { employeeId: { in: employeeIds }, effectiveFrom: { lte: new Date(`${today}T00:00:00.000Z`) } },
      select: {
        id: true,
        employeeId: true,
        effectiveFrom: true,
        createdAt: true,
        baseSalary: true,
        phoneAllowance: true,
        travelAllowance: true,
        mealAllowance: true,
        gross: true,
      },
    }),
    db.employeeTaxInsurance.findMany({ where: { employeeId: { in: employeeIds } } }),
  ]);
  const byEmployee = new Map<string, { id: string; effectiveFrom: string; createdAt: string; row: (typeof rows)[number] }[]>();
  for (const r of rows) {
    const list = byEmployee.get(r.employeeId) ?? [];
    list.push({ id: r.id, effectiveFrom: toYmd(r.effectiveFrom), createdAt: r.createdAt.toISOString(), row: r });
    byEmployee.set(r.employeeId, list);
  }
  const taxBy = new Map(taxes.map((t) => [t.employeeId, t]));
  const out: Record<string, SalaryExportColumns> = {};
  for (const id of employeeIds) {
    const current = currentSalaryRow(byEmployee.get(id) ?? [], today)?.row ?? null;
    const tax = taxBy.get(id) ?? null;
    out[id] = {
      effectiveFrom: current ? toYmd(current.effectiveFrom) : null,
      baseSalary: current ? num(current.baseSalary) : null,
      phoneAllowance: current ? num(current.phoneAllowance) : null,
      travelAllowance: current ? num(current.travelAllowance) : null,
      mealAllowance: current ? num(current.mealAllowance) : null,
      gross: current ? num(current.gross) : null,
      taxCode: tax?.taxCode ?? null,
      dependents: tax ? tax.dependents : null,
      socialInsuranceNumber: tax?.socialInsuranceNumber ?? null,
      insuranceSalary: tax?.insuranceSalary == null ? null : num(tax.insuranceSalary),
    };
  }
  return out;
}
