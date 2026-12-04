import "server-only";
import { db } from "@/lib/db";
import { milestonePatch, type LeadPhase } from "@/lib/crm/lead-phase";

// Ghi mốc Qualified / Won / Lost của deal sau khi đổi stage (kéo thẻ Pipeline, form sửa, tạo deal có stage).
// Gọi SAU khi đã kiểm quyền và stageId đã được kiểm cùng space.

export async function stagePhase(stageId: string | null): Promise<LeadPhase | null> {
  if (!stageId) return null;
  const stage = await db.crmPipelineStage.findUnique({ where: { id: stageId }, select: { phase: true } });
  return stage?.phase ?? null;
}

/** Cập nhật mốc theo stage hiện tại của deal. Trả về true nếu có ghi. */
export async function syncLeadMilestones(workItemId: string, stageId: string | null, now: Date = new Date()): Promise<boolean> {
  const [current, phase] = await Promise.all([
    db.workItem.findUnique({ where: { id: workItemId }, select: { qualifiedAt: true, wonAt: true, lostAt: true } }),
    stagePhase(stageId),
  ]);
  if (!current) return false;
  const patch = milestonePatch(current, phase, now);
  if (Object.keys(patch).length === 0) return false;
  await db.workItem.update({ where: { id: workItemId }, data: patch });
  return true;
}
