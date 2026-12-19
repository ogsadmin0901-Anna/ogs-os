"use server";

import { requireAuth } from "@/lib/require-auth";
import {
  annexDetailFor,
  annexFormOptionsFor,
  annexSignedFileFor,
  contractSignedFileFor,
  createAnnexFor,
  issueAnnexProjectFor,
  issueContractProjectFor,
  stepAnnexFor,
  updateAnnexFor,
  type AnnexDetailView,
  type AnnexFormOptions,
} from "@/lib/annexes/annex-server";
import { annexForbidden, isAnnexStepAction, type AnnexStepAction, type IssueResult } from "@/lib/annexes/annex-model";

// Màn Finance — Phụ lục V6.3 + Tải file ký / Cấp PRJ ở chi tiết hợp đồng (OGS-177): cùng lớp máy chủ với API /api/v1/annexes/* và
// /api/v1/contracts/<id>/issue-project (annex-server.ts) — quyền kiểm ở đó (giao diện chỉ ẩn nút). Thân yêu cầu dùng tên trường snake_case
// của API. Module "finance-*" không mở cho agent / MCP (os-actions-model.ts OS_BLOCKED_MODULES).

export type { AnnexDetailView, AnnexFormOptions } from "@/lib/annexes/annex-server";

export interface AnnexDraftForm {
  number: string;
  brandId: string;
  sourceTaskId: string | null;
  finalFileUrl: string | null;
}

export async function getAnnexFormOptions(): Promise<AnnexFormOptions> {
  return annexFormOptionsFor(await requireAuth());
}

export async function getAnnexDetail(annexId: string): Promise<AnnexDetailView> {
  return annexDetailFor(await requireAuth(), annexId);
}

export async function createFinAnnex(input: AnnexDraftForm): Promise<{ id: string }> {
  const created = await createAnnexFor(await requireAuth(), {
    number: input?.number,
    ...(input?.brandId ? { brand_id: input.brandId } : {}),
    ...(input?.sourceTaskId ? { source_task_id: input.sourceTaskId } : {}),
    ...(input?.finalFileUrl ? { final_file_url: input.finalFileUrl } : {}),
  });
  return { id: created.id };
}

export async function updateFinAnnex(annexId: string, input: { number?: string; finalFileUrl?: string | null }): Promise<void> {
  await updateAnnexFor(await requireAuth(), annexId, {
    ...(input?.number !== undefined ? { number: input.number } : {}),
    ...(input?.finalFileUrl !== undefined ? { final_file_url: input.finalFileUrl } : {}),
  });
}

export async function stepFinAnnex(annexId: string, action: AnnexStepAction): Promise<void> {
  if (!isAnnexStepAction(action)) throw annexForbidden();
  await stepAnnexFor(await requireAuth(), annexId, action);
}

export async function setFinAnnexSignedFile(annexId: string, signedFileUrl: string): Promise<void> {
  await annexSignedFileFor(await requireAuth(), annexId, { signed_file_url: signedFileUrl });
}

export async function issueFinAnnexProject(annexId: string): Promise<IssueResult> {
  return issueAnnexProjectFor(await requireAuth(), annexId);
}

export async function setFinContractSignedFile(contractId: string, signedFileUrl: string): Promise<void> {
  await contractSignedFileFor(await requireAuth(), contractId, { signed_file_url: signedFileUrl });
}

export async function issueFinContractProject(contractId: string, brandId: string | null): Promise<IssueResult> {
  return issueContractProjectFor(await requireAuth(), contractId, brandId ? { brand_id: brandId } : {});
}
