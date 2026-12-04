"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireAuth } from "@/lib/require-auth";
import { assertSpaceMemberUser } from "@/lib/authz";
import { assertCustomerCan, CUSTOMER_NOT_FOUND, loadCustomerAccess } from "@/lib/crm/customer-access";
import { requireSales } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";
import {
  CONTACT_TYPES,
  addressQueries,
  isShortMapsLink,
  isValidLatLng,
  parseLocation,
  type LatLng,
} from "@/lib/crm/customer-profile";

// Hồ sơ khách hàng (port phần chung của arena src/actions/crm-club.ts — đã bỏ club / bàn / bảng điểm / phần mềm / mặt bằng /
// giá giờ / sản phẩm đã bán / sản phẩm đã dùng): loại liên hệ, quốc gia, tỉnh thành, vị trí, Start Date, người mang khách
// về, điểm mạnh / yếu. Quyền: đọc = thành viên space CRM; sửa = quyền sửa khách đó (customer.edit / customer.edit_own).

const values = <T extends readonly { value: string }[]>(list: T) => list.map((x) => x.value) as [T[number]["value"], ...T[number]["value"][]];

const PROFILE_SELECT = {
  id: true,
  spaceId: true,
  contactType: true,
  country: true,
  province: true,
  latitude: true,
  longitude: true,
  startDate: true,
  referrer: { select: { id: true, name: true, avatarUrl: true } },
  strengths: true,
  weaknesses: true,
} satisfies Prisma.CrmCustomerSelect;

type ProfileRow = Prisma.CrmCustomerGetPayload<{ select: typeof PROFILE_SELECT }>;

export interface CustomerProfile {
  contactType: string;
  country: string | null;
  province: string | null;
  latitude: number | null;
  longitude: number | null;
  /** YYYY-MM-DD */
  startDate: string | null;
  referrer: { id: string; name: string; avatarUrl: string | null } | null;
  strengths: string | null;
  weaknesses: string | null;
}

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function shapeProfile(c: ProfileRow): CustomerProfile {
  return {
    contactType: c.contactType,
    country: c.country,
    province: c.province,
    latitude: c.latitude,
    longitude: c.longitude,
    startDate: isoDate(c.startDate),
    referrer: c.referrer,
    strengths: c.strengths,
    weaknesses: c.weaknesses,
  };
}

export async function getCustomerProfile(spaceId: string, customerId: string): Promise<CustomerProfile | null> {
  const access = await requireSales(spaceId);
  if (typeof customerId !== "string" || customerId.length === 0 || customerId.length > 40) return null;
  const c = await db.crmCustomer.findFirst({ where: { id: customerId, spaceId: access.spaceId }, select: PROFILE_SELECT });
  return c ? shapeProfile(c) : null;
}

const optText = (max: number, label: string) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .trim()
    .max(max, `${label} tối đa ${max} ký tự`)
    .nullish()
    .transform((v) => (v ? v : v === undefined ? undefined : null));
const idSchema = z.string().min(1).max(40);

const profilePatchSchema = z
  .object(
    {
      contactType: z.enum(values(CONTACT_TYPES), { error: "Loại liên hệ không hợp lệ" }).optional(),
      country: optText(100, "Quốc gia"),
      province: optText(100, "Tỉnh thành"),
      location: z.object({ lat: z.number(), lng: z.number() }).nullish(),
      startDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Start Date không hợp lệ")
        .nullish()
        .or(z.literal("").transform(() => null)),
      referrerId: idSchema.nullish().or(z.literal("").transform(() => null)),
      strengths: optText(5000, "Điểm mạnh"),
      weaknesses: optText(5000, "Điểm yếu"),
    },
    { error: "Dữ liệu hồ sơ không hợp lệ" },
  )
  .refine((d) => !d.location || isValidLatLng(d.location.lat, d.location.lng), { message: "Toạ độ không hợp lệ" });

export type CustomerProfilePatch = z.input<typeof profilePatchSchema>;

const asLog = (v: unknown) => (v == null || v === "" ? null : String(v).slice(0, 1000));

/** Sửa hồ sơ khách — chỉ ghi trường client gửi. Mỗi trường đổi ghi 1 dòng CustomerChangeLog. */
export async function updateCustomerProfile(customerId: string, data: CustomerProfilePatch): Promise<CustomerProfile> {
  const session = await requireAuth();
  const access = await loadCustomerAccess(session, customerId);
  assertCustomerCan(access, "edit");
  const d = parseInput(profilePatchSchema, data);
  const { id, spaceId } = access.customer;
  const before = await db.crmCustomer.findUnique({ where: { id }, select: PROFILE_SELECT });
  if (!before) throw new ActionError(CUSTOMER_NOT_FOUND);
  if (d.referrerId) await assertSpaceMemberUser(spaceId, d.referrerId, "Người mang khách về");

  const patch: Prisma.CrmCustomerUncheckedUpdateInput = {};
  const logs: { field: string; oldValue: string | null; newValue: string | null }[] = [];
  const track = (field: string, oldV: unknown, newV: unknown) => {
    if (asLog(oldV) !== asLog(newV)) logs.push({ field, oldValue: asLog(oldV), newValue: asLog(newV) });
  };

  if (d.contactType !== undefined) {
    patch.contactType = d.contactType;
    track("contactType", before.contactType, d.contactType);
  }
  for (const key of ["country", "province", "strengths", "weaknesses"] as const) {
    if (d[key] !== undefined) {
      patch[key] = d[key];
      track(key, before[key], d[key]);
    }
  }
  if (d.location !== undefined) {
    patch.latitude = d.location ? Math.round(d.location.lat * 1e6) / 1e6 : null;
    patch.longitude = d.location ? Math.round(d.location.lng * 1e6) / 1e6 : null;
    const fmt = (lat: number | null, lng: number | null) => (lat != null && lng != null ? `${lat}, ${lng}` : null);
    track("location", fmt(before.latitude, before.longitude), fmt(patch.latitude as number | null, patch.longitude as number | null));
  }
  if (d.startDate !== undefined) {
    patch.startDate = d.startDate ? new Date(`${d.startDate}T00:00:00Z`) : null;
    track("startDate", isoDate(before.startDate), d.startDate);
  }
  if (d.referrerId !== undefined) {
    patch.referrerId = d.referrerId;
    track("referrerId", before.referrer?.id, d.referrerId);
  }

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.crmCustomer.update({ where: { id }, data: patch, select: PROFILE_SELECT });
    if (logs.length > 0) {
      await tx.customerChangeLog.createMany({ data: logs.map((l) => ({ customerId: id, ...l, userId: session.user.id })) });
    }
    return row;
  });
  revalidatePath(`/spaces/${spaceId}`, "layout");
  return shapeProfile(updated);
}

// ========== Link Google Maps → toạ độ ==========

/** Host Google Maps được phép gọi khi đi theo link rút gọn — so KHỚP CẢ TÊN (regex cũ cho lọt "google.evil.com" → SSRF). */
const MAPS_SHORT_HOSTS = new Set(["goo.gl", "maps.app.goo.gl"]);
const GOOGLE_MAPS_HOST_RE = /^(?:www\.|maps\.)?google\.(?:com|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/;
const MAPS_REDIRECT_MAX = 5;
const MAPS_FETCH_TIMEOUT_MS = 5000;

/** Chỉ https, cổng mặc định, đúng host Google (goo.gl / maps.app.goo.gl / google.<tld>). */
function isAllowedMapsUrl(raw: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.port !== "" || parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  return MAPS_SHORT_HOSTS.has(host) || GOOGLE_MAPS_HOST_RE.test(host);
}

/**
 * Chuỗi người dùng dán (toạ độ / link bản đồ) → toạ độ. Link rút gọn Google Maps: server đi theo redirect (chỉ host Google)
 * rồi đọc toạ độ trong URL đích. null = không đọc được.
 */
export async function resolveMapsLink(url: string): Promise<LatLng | null> {
  await requireAuth();
  const input = parseInput(z.string().trim().min(1).max(2000), url);
  const direct = parseLocation(input);
  if (direct) return direct;
  if (!isShortMapsLink(input)) return null;
  let current = input;
  for (let i = 0; i < MAPS_REDIRECT_MAX; i += 1) {
    if (!isAllowedMapsUrl(current)) return null;
    const res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(MAPS_FETCH_TIMEOUT_MS) }).catch(() => null);
    const next = res?.headers.get("location");
    if (!next) return null;
    current = new URL(next, current).toString();
    const hit = parseLocation(current);
    if (hit) return hit;
  }
  return null;
}

// ========== Tìm địa chỉ → toạ độ ==========

export interface AddressHit {
  label: string;
  lat: number;
  lng: number;
}

const ADDRESS_RATE_MS = 1000;
const ADDRESS_FETCH_TIMEOUT_MS = 8000;
const rateLimit = new Map<string, number>();

/**
 * Địa chỉ chữ → tối đa 5 điểm gợi ý (Việt Nam). Dùng Nominatim (OpenStreetMap, miễn phí, không cần key; điều khoản:
 * ≤ 1 yêu cầu / giây, có User-Agent) — gọi từ server để không lộ người dùng và dễ giới hạn.
 */
export async function searchAddress(query: string): Promise<AddressHit[]> {
  const session = await requireAuth();
  const q = parseInput(z.string({ error: "Địa chỉ không hợp lệ" }).trim().min(3, "Nhập ít nhất 3 ký tự").max(300, "Địa chỉ tối đa 300 ký tự"), query);
  const last = rateLimit.get(session.user.id) ?? 0;
  if (Date.now() - last < ADDRESS_RATE_MS) throw new ActionError("Bạn thao tác quá nhanh — thử lại sau 1 giây");
  rateLimit.set(session.user.id, Date.now());
  for (const text of addressQueries(q).slice(0, 3)) {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=vn&accept-language=vi&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "OgsOS/1.0 (CRM customer locator)", Accept: "application/json" },
      signal: AbortSignal.timeout(ADDRESS_FETCH_TIMEOUT_MS),
      cache: "no-store",
    }).catch(() => null);
    if (!res?.ok) continue;
    const rows = (await res.json().catch(() => [])) as { lat?: string; lon?: string; display_name?: string }[];
    const hits = rows
      .map((r) => ({ label: String(r.display_name ?? "").slice(0, 300), lat: Number(r.lat), lng: Number(r.lon) }))
      .filter((h) => h.label && isValidLatLng(h.lat, h.lng));
    if (hits.length > 0) return hits;
    await new Promise((r) => setTimeout(r, ADDRESS_RATE_MS + 100));
  }
  return [];
}
