"use server";

import { revalidatePath } from "next/cache";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { isAdminUser } from "@/lib/rbac/can";
import { assertId } from "@/lib/ids";
import { isHiddenSpaceType } from "@/lib/space-types";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { APP_SETTING_ID, invalidateBranding } from "@/lib/branding";
import {
  APPEARANCE_ADMIN_ONLY,
  THEME_COLOR_INVALID,
  isThemeColor,
  normalizeAppNameInput,
  ownedLogoKey,
  type ThemeColor,
} from "@/lib/branding-model";

// Cài đặt giao diện (OGS-9): tên ứng dụng, logo, màu chủ đạo — CHỈ admin hệ thống (enum ADMIN hoặc role isAdmin), áp dụng cho mọi người.
// Logo tải lên trước qua /api/upload-app-logo (cũng chỉ admin) → action này chỉ nhận URL logo do route đó tạo (app-logo/<ms>.<png|svg>).

export interface AppearanceSettings {
  /** Tên admin đặt; null = dùng cấu hình máy chủ / "OGS OS". */
  appName: string | null;
  /** Logo tải lên; null = logo gốc. */
  logoUrl: string | null;
  themeColor: ThemeColor;
}

async function requireAppearanceAdmin() {
  const session = await requireAuth();
  if (!(await isAdminUser(session.user.id))) throw new ActionError(APPEARANCE_ADMIN_ONLY);
  return session;
}

/** Cài đặt đang lưu (giá trị thô, chưa ghép mặc định) cho form trang Cài đặt giao diện. */
export async function getAppearanceSettings(): Promise<AppearanceSettings> {
  await requireAppearanceAdmin();
  const row = await db.appSetting.findUnique({
    where: { id: APP_SETTING_ID },
    select: { appName: true, logoUrl: true, themeColor: true },
  });
  return {
    appName: row?.appName ?? null,
    logoUrl: row?.logoUrl ?? null,
    themeColor: isThemeColor(row?.themeColor) ? row.themeColor : "green",
  };
}

/** Lưu cài đặt giao diện. Logo đổi / về mặc định → xoá file logo cũ trên R2 (best-effort). */
export async function saveAppearanceSettings(input: {
  appName: string | null;
  logoUrl: string | null;
  themeColor: string;
}): Promise<AppearanceSettings> {
  const session = await requireAppearanceAdmin();
  if (!input || typeof input !== "object") throw new ActionError("Dữ liệu không hợp lệ");

  const name = normalizeAppNameInput(input.appName);
  if (!name.ok) throw new ActionError(name.error);
  if (!isThemeColor(input.themeColor)) throw new ActionError(THEME_COLOR_INVALID);
  const themeColor = input.themeColor;

  const previous = await db.appSetting.findUnique({ where: { id: APP_SETTING_ID }, select: { logoUrl: true } });
  let logoUrl: string | null = null;
  if (input.logoUrl !== null && input.logoUrl !== undefined) {
    // Giữ logo đang dùng, hoặc logo mới do /api/upload-app-logo tạo — URL khác (ảnh ngoài, file R2 khác) không nhận.
    if (typeof input.logoUrl !== "string") throw new ActionError("Logo không hợp lệ");
    if (input.logoUrl !== previous?.logoUrl && !ownedLogoKey(input.logoUrl, R2_PUBLIC_URL)) {
      throw new ActionError("Logo không hợp lệ — hãy tải logo lên lại");
    }
    logoUrl = input.logoUrl;
  }

  const data = { appName: name.value, logoUrl, themeColor, updatedById: session.user.id };
  await db.appSetting.upsert({ where: { id: APP_SETTING_ID }, create: { id: APP_SETTING_ID, ...data }, update: data });

  const oldKey = previous?.logoUrl !== logoUrl ? ownedLogoKey(previous?.logoUrl, R2_PUBLIC_URL) : null;
  if (oldKey) {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: oldKey })).catch((err) => {
      console.error("[app-settings] xoá logo cũ trên R2 thất bại:", oldKey, err);
    });
  }
  await invalidateBranding();
  revalidatePath("/", "layout");
  return { appName: name.value, logoUrl, themeColor };
}

/** Logo vừa tải lên nhưng lưu cài đặt thất bại → xoá file khỏi R2 (best-effort). Chỉ xoá file app-logo/ do route tạo và
 *  không phải logo đang dùng. */
export async function discardUploadedLogo(logoUrl: string): Promise<void> {
  await requireAppearanceAdmin();
  if (typeof logoUrl !== "string") return;
  const key = ownedLogoKey(logoUrl, R2_PUBLIC_URL);
  if (!key) return;
  const current = await db.appSetting.findUnique({ where: { id: APP_SETTING_ID }, select: { logoUrl: true } });
  if (current?.logoUrl === logoUrl) return;
  await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch((err) => {
    console.error("[app-settings] xoá logo chưa lưu trên R2 thất bại:", key, err);
  });
}

// ---------- Space Finance (OGS-66) ----------
// Nút "Tạo việc cho Finance" trên mốc dự án tạo việc ở space này. Chỉ admin hệ thống chọn; null = chưa chọn → nút mờ kèm chú thích.

export interface FinanceSpaceSettings {
  financeSpaceId: string | null;
  spaces: { id: string; name: string }[];
}

/** Space Finance đang chọn + danh sách space để chọn (tab Cài đặt → Dự án). */
export async function getFinanceSpaceSettings(): Promise<FinanceSpaceSettings> {
  await requireAppearanceAdmin();
  const [row, spaces] = await Promise.all([
    db.appSetting.findUnique({ where: { id: APP_SETTING_ID }, select: { financeSpaceId: true } }),
    db.space.findMany({ select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
  ]);
  return {
    financeSpaceId: row?.financeSpaceId ?? null,
    spaces: spaces.filter((s) => !isHiddenSpaceType(s.type)).map(({ id, name }) => ({ id, name })),
  };
}

/** Lưu Space Finance (null / "" = bỏ chọn). */
export async function saveFinanceSpace(spaceId: string | null): Promise<{ financeSpaceId: string | null }> {
  const session = await requireAppearanceAdmin();
  let financeSpaceId: string | null = null;
  if (spaceId !== null && spaceId !== "") {
    const id = assertId(spaceId, "Space");
    const space = await db.space.findUnique({ where: { id }, select: { id: true, type: true } });
    if (!space || isHiddenSpaceType(space.type)) throw new ActionError("Space không tồn tại");
    financeSpaceId = space.id;
  }
  await db.appSetting.upsert({
    where: { id: APP_SETTING_ID },
    create: { id: APP_SETTING_ID, financeSpaceId, updatedById: session.user.id },
    update: { financeSpaceId, updatedById: session.user.id },
  });
  revalidatePath("/settings");
  return { financeSpaceId };
}
