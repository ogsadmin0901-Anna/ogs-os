"use server";

import { requireAuth } from "@/lib/require-auth";
import {
  annexDetailFor,
  approveAnnexFor,
  contractSignedFileFor,
  issueAnnexProjectFor,
  updateAnnexFor,
  type AnnexDetailView,
} from "@/lib/annexes/annex-server";
import type { IssueResult } from "@/lib/annexes/annex-model";

// Màn Finance — Phụ lục + Tải file ký ở chi tiết hợp đồng (OGS-177); nhóm Hợp đồng & Phụ lục của Project (OGS-368): cùng lớp máy chủ với API
// /api/v1/annexes/* (annex-server.ts) — quyền kiểm ở đó (giao diện chỉ ẩn nút). Thân yêu cầu dùng tên trường snake_case của API. Module
// "finance-*" không mở cho agent / MCP (os-actions-model.ts OS_BLOCKED_MODULES).

export type { AnnexDetailView } from "@/lib/annexes/annex-server";

/** Ô của nhóm Hợp đồng & Phụ lục (chỉ ô gửi lên; ngày YYYY-MM-DD; "" / null = xoá). */
export interface AnnexTrackForm {
  status?: string;
  number?: string | null;
  draftPicId?: string | null;
  sentDate?: string | null;
  followUpDate?: string | null;
  signedDate?: string | null;
  draftUrl?: string | null;
  signedUrl?: string | null;
}

const TRACK_FIELDS: Record<keyof AnnexTrackForm, string> = {
  status: "status",
  number: "number",
  draftPicId: "draft_pic_id",
  sentDate: "sent_date",
  followUpDate: "follow_up_date",
  signedDate: "signed_date",
  draftUrl: "draft_url",
  signedUrl: "signed_url",
};

export async function getAnnexDetail(annexId: string): Promise<AnnexDetailView> {
  return annexDetailFor(await requireAuth(), annexId);
}

export async function updateAnnexTrack(annexId: string, input: AnnexTrackForm): Promise<void> {
  const body: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(TRACK_FIELDS) as [keyof AnnexTrackForm, string][]) {
    if (input?.[key] !== undefined) body[field] = input[key];
  }
  await updateAnnexFor(await requireAuth(), annexId, body);
}

export async function approveFinAnnex(annexId: string): Promise<void> {
  await approveAnnexFor(await requireAuth(), annexId);
}

/** Cấp PRJ theo cách cũ — chỉ phụ lục cũ «Đã ký» chưa có PRJ. */
export async function issueFinAnnexProject(annexId: string): Promise<IssueResult> {
  return issueAnnexProjectFor(await requireAuth(), annexId);
}

export async function setFinContractSignedFile(contractId: string, signedFileUrl: string): Promise<void> {
  await contractSignedFileFor(await requireAuth(), contractId, { signed_file_url: signedFileUrl });
}
