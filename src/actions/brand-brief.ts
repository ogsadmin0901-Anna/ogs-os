"use server";

import { requireAuth } from "@/lib/require-auth";
import { brandBriefFor, saveBrandBriefFor, type BrandBriefView } from "@/lib/crm/brand-brief-server";

// Tab Brief đề xuất của trang Nhãn (OGS-199): cùng lớp máy chủ với API /api/v1/brands/<id>/brief (brand-brief-server.ts) — quyền kiểm ở đó
// (giao diện chỉ ẩn ô Discount). Thân yêu cầu dùng đúng dạng snake_case của API.

export type { BrandBriefView } from "@/lib/crm/brand-brief-server";

export async function getBrandBrief(brandId: string): Promise<BrandBriefView> {
  return brandBriefFor(await requireAuth(), brandId);
}

export async function saveBrandBrief(brandId: string, body: Record<string, unknown>): Promise<BrandBriefView> {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  return saveBrandBriefFor(await requireAuth(), brandId, input);
}
