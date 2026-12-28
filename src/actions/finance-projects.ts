"use server";

import { requireAuth } from "@/lib/require-auth";
import {
  closeClientProjectFor,
  lifecycleOptionsFor,
  renewClientProjectFor,
  type LifecycleOptions,
} from "@/lib/projects/client-project-server";

// OGS-212 — nút "Đóng / gia hạn" của dự án khách (màn W21 + form W20): cùng lớp máy chủ với API /api/v1/projects/<id>/close|renew
// (client-project-server.ts) — quyền kiểm ở đó (giao diện chỉ ẩn nút). Module "finance-*" không mở cho agent / MCP (OS_BLOCKED_MODULES).

export type { LifecycleOptions } from "@/lib/projects/client-project-server";

export interface RenewProjectForm {
  /** Báo giá CEO đã duyệt đúng phiên bản (OGS-368 — gia hạn đi đúng luật Tạo Project: báo giá + link email khách đồng ý). */
  quoteId: string;
  quoteVersion: number | null;
  emailUrl: string;
  startDate: string | null;
  endDate: string | null;
  services: { serviceId: string; picUserId: string | null }[];
}

export async function getProjectLifecycleOptions(projectId: string): Promise<LifecycleOptions> {
  return lifecycleOptionsFor(await requireAuth(), projectId);
}

export async function closeProject(projectId: string): Promise<void> {
  await closeClientProjectFor(await requireAuth(), projectId);
}

export async function renewProject(projectId: string, input: RenewProjectForm): Promise<{ id: string; spaceId: string; code: string | null }> {
  const out = await renewClientProjectFor(await requireAuth(), projectId, {
    quote_id: input?.quoteId ?? null,
    quote_version: input?.quoteVersion ?? null,
    email_url: input?.emailUrl ?? null,
    start_date: input?.startDate ?? null,
    end_date: input?.endDate ?? null,
    services: Array.isArray(input?.services) ? input.services.map((s) => ({ service_id: s?.serviceId ?? null, pic_user_id: s?.picUserId ?? null })) : [],
  });
  return { id: out.project.id, spaceId: out.project.space_id, code: out.project.code };
}
