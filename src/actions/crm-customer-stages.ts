"use server";

// Stage khách hàng (outreach) + tab Kanban khách hàng — EXC-1953, EXC-2048 (bình luận mới nhất trên thẻ, panel xem nhanh),
// EXC-2176 (nhóm khách + Product line đã dùng trên thẻ, lọc theo nhóm, panel sửa PIC / Product line / nhóm — lưu qua updateCustomer;
// sửa stage trong panel — lưu qua moveCustomerStage, cùng luật với kéo thẻ), EXC-2218 (stage gắn 1 trường Ngày của khách — kéo
// khách vào stage thì trường đang trống được điền ngày hôm nay, giờ VN). Bản arena còn gắn được mốc ngày cố định CRM / ARX /
// Ranking (EXC-2237, EXC-2251) — các cột đó đã bỏ.
// Quyền (spec mục 8): xem = thành viên space CRM; kéo đổi stage = người
// sửa được khách đó (customer-permissions.ts); cài stage = "sales.settings". Luật lọc / cột: src/lib/crm/customer-stage-model.ts.

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { requireSales } from "@/lib/sales/access";
import { parseInput } from "@/lib/validations/goal";
import { customerCan } from "@/lib/crm/customer-permissions";
import { contactTypeWhereOfTab } from "@/lib/crm/customer-profile";
import { getCustomerListMetrics } from "@/actions/crm-customer-metrics";
import {
  CUSTOMER_STAGE_EDIT_DENIED,
  CUSTOMER_STAGE_FIELD,
  DEFAULT_CUSTOMER_STAGES,
  KANBAN_SEARCH_MAX,
  KEEP_ONE_STAGE,
  STAGE_DATE_FIELD_INVALID,
  attachLatestComments,
  attachProductLines,
  buildCustomerKanban,
  commentPreviewText,
  countKanbanFilterOptions,
  effectiveStageId,
  fallbackStageAfterDelete,
  foldText,
  isDuplicateStageName,
  isStageDateField,
  stageAutoFillDate,
  visibleCardIds,
  type CustomerKanban,
  type KanbanCommentPreview,
  type KanbanFilterCounts,
  type StageRef,
} from "@/lib/crm/customer-stage-model";
import { sortNamesVi, type GroupRef } from "@/lib/crm/customer-group-model";
import { buildCustomerMap, PIN_COLOR } from "@/lib/crm/customer-map-model";

const id = z.string().min(1).max(40);
const stageName = z.string().trim().min(1, "Tên stage không được để trống").max(100, "Tên stage tối đa 100 ký tự");
const DUPLICATE_NAME = "Đã có stage tên này — đặt tên khác";
const STAGE_NOT_FOUND = "Không tìm thấy stage — tải lại trang";
const CUSTOMER_NOT_FOUND = "Không tìm thấy khách hàng — tải lại trang";
/** Trần an toàn số khách đọc 1 lượt (giống crm-campaign.ts) — space thật còn xa mức này. */
const KANBAN_MAX_CUSTOMERS = 20_000;

export interface CustomerStageOption {
  id: string;
  name: string;
  order: number;
  /** Số khách đang ở stage (khách chưa có stage tính vào stage đầu tiên). */
  customerCount: number;
  /** EXC-2218 — trường Ngày của khách tự điền khi kéo vào stage (id lưu trong DB, có thể là trường đã xoá); null = Không điền. */
  dateFieldId: string | null;
}

export interface CustomerKanbanData extends CustomerKanban {
  sources: { id: string; name: string }[];
  provinces: string[];
  /** Nhóm khách của space (cả nhóm ngừng dùng — ô lọc vẫn lọc được khách cũ). */
  groups: GroupRef[];
  /** Danh mục Product line (chung toàn app) cho ô chọn trong panel. */
  productLines: { id: string; name: string }[];
  /** Số khách theo từng lựa chọn của ô lọc (EXC-2193) — đếm trên mọi khách của tab, không theo ô tìm / ô lọc khác. */
  counts: KanbanFilterCounts;
}

function revalidate(spaceId: string) {
  revalidatePath(`/spaces/${spaceId}`, "layout");
}

/** Space chưa có stage nào → tạo 7 stage mặc định (spec mục 6). skipDuplicates + unique(space, tên): 2 lượt mở cùng lúc không tạo trùng bộ. */
async function ensureStages(spaceId: string) {
  let stages = await db.crmCustomerStage.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  if (stages.length === 0) {
    await db.crmCustomerStage.createMany({
      data: DEFAULT_CUSTOMER_STAGES.map((name, i) => ({ spaceId, name, order: i + 1 })),
      skipDuplicates: true,
    });
    stages = await db.crmCustomerStage.findMany({ where: { spaceId }, orderBy: [{ order: "asc" }, { createdAt: "asc" }] });
  }
  return stages;
}

async function loadStage(spaceId: string, stageId: string) {
  const stage = await db.crmCustomerStage.findFirst({ where: { id: stageId, spaceId }, select: { id: true, name: true } });
  if (!stage) throw new ActionError(STAGE_NOT_FOUND);
  return stage;
}

// ========== Kanban khách hàng ==========

export async function getCustomerKanban(input: {
  spaceId: string;
  ownerId?: string | null;
  leadSourceId?: string | null;
  province?: string | null;
  customerGroupId?: string | null;
  /** Tìm theo tên / mã khách (không dấu). */
  q?: string | null;
  /** Tab của trang Khách hàng (EXC-2191: Kanban là kiểu xem của tab) — thiếu = mọi khách (như trước). */
  tab?: "customer" | "b2b" | null;
}): Promise<CustomerKanbanData> {
  const data = parseInput(
    z.object({
      spaceId: id,
      ownerId: id.nullish(),
      leadSourceId: id.nullish(),
      province: z.string().trim().max(100).nullish(),
      customerGroupId: id.nullish(),
      q: z.string().trim().max(KANBAN_SEARCH_MAX, `Từ khoá tìm tối đa ${KANBAN_SEARCH_MAX} ký tự`).nullish(),
      tab: z.enum(["customer", "b2b"]).nullish(),
    }),
    input,
  );
  const access = await requireSales(data.spaceId);

  const [stages, customers, metrics, lookups] = await Promise.all([
    ensureStages(access.spaceId),
    // Nạp mọi khách của tab (không lọc ở DB): số khách trên ô lọc đếm trên toàn tab (EXC-2193 G1), còn lọc sale / nguồn /
    // tỉnh / nhóm / ô tìm làm trong buildCustomerKanban — cùng luật matchesFilter nên cột vẫn khớp lọc như trước.
    db.crmCustomer.findMany({
      where: { spaceId: access.spaceId, ...(data.tab ? contactTypeWhereOfTab(data.tab) : {}) },
      orderBy: { createdAt: "desc" },
      take: KANBAN_MAX_CUSTOMERS,
      // Chỉ lấy id nhóm (tên nhóm ghép từ danh mục) — không kéo thêm bảng cho 20.000 khách (spec mục 9).
      select: {
        id: true, name: true, code: true, ownerId: true, leadSourceId: true, province: true, customerStageId: true, createdAt: true,
        customerGroupId: true,
        owner: { select: { name: true } },
      },
    }),
    // Số deal đang mở + tương tác gần nhất: cùng cách tính với danh sách khách (không lấy số tiền nào).
    getCustomerListMetrics(access.spaceId),
    loadFilterLookups(access.spaceId),
  ]);
  const groupName = new Map(lookups.groups.map((g) => [g.id, g.name]));

  const inputs = customers.map((c) => {
    const m = metrics.byCustomer[c.id];
    return {
      id: c.id,
      name: c.name,
      code: c.code,
      ownerId: c.ownerId,
      ownerName: c.owner?.name ?? null,
      leadSourceId: c.leadSourceId,
      province: c.province,
      stageId: c.customerStageId,
      createdAt: c.createdAt,
      lastInteractionAt: m?.lastInteractionAt ?? null,
      openDeals: m?.openDeals ?? 0,
      canMove: customerCan(access.hasSpace, access.userId, c.ownerId).edit,
      customerGroupId: c.customerGroupId,
      groupName: c.customerGroupId ? groupName.get(c.customerGroupId) ?? null : null,
    };
  });
  const kanban = buildCustomerKanban(
    stages.map((s) => ({ id: s.id, name: s.name })),
    inputs,
    // Ô tìm lọc trong bộ nhớ (như tỉnh) để gõ không dấu vẫn ra ("nguyen" → "Nguyễn") — DB không so bỏ dấu được.
    { ownerId: data.ownerId, leadSourceId: data.leadSourceId, province: data.province, customerGroupId: data.customerGroupId, q: data.q },
  );
  // Bình luận mới nhất + Product line chỉ cho thẻ đang hiện (≤ 100 thẻ / cột), không cho cả 20.000 khách (EXC-2048, EXC-2176).
  const visible = visibleCardIds(kanban.columns);
  const [latest, linesByCustomer] = await Promise.all([loadLatestComments(visible), loadProductLineNames(visible)]);
  return {
    columns: attachProductLines(attachLatestComments(kanban.columns, latest), linesByCustomer),
    ...lookups,
    counts: countKanbanFilterOptions(inputs),
  };
}

/** Danh mục của ô lọc Kanban / Bản đồ + panel khách: nguồn, tỉnh (cả space), nhóm khách, Product line. */
async function loadFilterLookups(spaceId: string): Promise<Pick<CustomerKanbanData, "sources" | "provinces" | "groups" | "productLines">> {
  const [sources, provinceRows, groups, productLines] = await Promise.all([
    db.crmLeadSource.findMany({ where: { spaceId }, select: { id: true, name: true }, orderBy: [{ order: "asc" }, { name: "asc" }] }),
    // Danh sách tỉnh của cả space (không theo bộ lọc sale / nguồn) để ô chọn Tỉnh không bị thu hẹp.
    db.crmCustomer.findMany({
      where: { spaceId, province: { not: null } },
      distinct: ["province"],
      select: { province: true },
      take: 2000,
    }),
    db.crmCustomerGroup.findMany({
      where: { spaceId },
      select: { id: true, name: true, active: true },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  // Tỉnh nhập tay: gộp cách viết khác dấu / hoa thường, giữ cách viết gặp đầu tiên.
  const provinceByKey = new Map<string, string>();
  for (const c of provinceRows) {
    const p = c.province?.trim();
    if (p && !provinceByKey.has(foldText(p))) provinceByKey.set(foldText(p), p);
  }
  return { sources, provinces: [...provinceByKey.values()].sort((a, b) => a.localeCompare(b, "vi")), groups, productLines };
}

// ========== Bản đồ khách hàng (EXC-2219) ==========

/** 1 ghim trên bản đồ: chỉ những gì ghim + popup + panel xem nhanh cần (không số tiền). */
export interface CustomerMapPin {
  id: string;
  name: string;
  code: string | null;
  lat: number;
  lng: number;
  /** Màu ghim (customer-map-model PIN_COLOR). */
  color: string;
  address: string | null;
  ownerName: string | null;
  openDeals: number;
  lastInteractionAt: string | null;
  canMove: boolean;
  groupName: string | null;
}

export interface CustomerMapData extends Pick<CustomerKanbanData, "sources" | "provinces" | "groups" | "productLines" | "counts"> {
  /** Khách khớp lọc và có toạ độ (x). */
  pins: CustomerMapPin[];
  /** Mọi khách khớp lọc, cả khách chưa có toạ độ (y — spec mục 9). */
  total: number;
  /** Stage cho ô Stage của panel (như Kanban). */
  stages: StageRef[];
}

/**
 * Kiểu xem Bản đồ (spec EXC-2219 G3): cùng tab, cùng bộ lọc, cùng quyền xem với getCustomerKanban. Đếm y + số trên ô lọc
 * cần cả khách chưa có toạ độ nên vẫn đọc mọi khách của tab, nhưng chỉ các trường lọc + toạ độ; địa chỉ / số deal chỉ gửi
 * xuống cho khách có ghim.
 */
export async function getCustomerMap(input: {
  spaceId: string;
  ownerId?: string | null;
  leadSourceId?: string | null;
  province?: string | null;
  customerGroupId?: string | null;
  q?: string | null;
  tab?: "customer" | "b2b" | null;
}): Promise<CustomerMapData> {
  const data = parseInput(
    z.object({
      spaceId: id,
      ownerId: id.nullish(),
      leadSourceId: id.nullish(),
      province: z.string().trim().max(100).nullish(),
      customerGroupId: id.nullish(),
      q: z.string().trim().max(KANBAN_SEARCH_MAX, `Từ khoá tìm tối đa ${KANBAN_SEARCH_MAX} ký tự`).nullish(),
      tab: z.enum(["customer", "b2b"]).nullish(),
    }),
    input,
  );
  const access = await requireSales(data.spaceId);

  const [stages, customers, lookups] = await Promise.all([
    ensureStages(access.spaceId),
    db.crmCustomer.findMany({
      where: { spaceId: access.spaceId, ...(data.tab ? contactTypeWhereOfTab(data.tab) : {}) },
      orderBy: { createdAt: "desc" },
      take: KANBAN_MAX_CUSTOMERS,
      select: {
        id: true, name: true, code: true, ownerId: true, leadSourceId: true, province: true, customerGroupId: true,
        latitude: true, longitude: true,
      },
    }),
    loadFilterLookups(access.spaceId),
  ]);
  const { total, located } = buildCustomerMap(customers, {
    ownerId: data.ownerId, leadSourceId: data.leadSourceId, province: data.province, customerGroupId: data.customerGroupId, q: data.q,
  });
  // Phần chỉ ghim cần: đọc riêng cho khách có ghim (theo lô để không vượt giới hạn tham số của câu SQL).
  const ids = located.map((c) => c.id);
  const [details, metrics] = await Promise.all([
    loadPinDetails(access.spaceId, ids),
    // Số deal đang mở + tương tác gần nhất cho panel (như thẻ Kanban); không có ghim thì khỏi tính.
    ids.length > 0 ? getCustomerListMetrics(access.spaceId) : null,
  ]);
  const groupName = new Map(lookups.groups.map((g) => [g.id, g.name]));
  const pins: CustomerMapPin[] = located.map((c) => {
    const d = details.get(c.id);
    const m = metrics?.byCustomer[c.id];
    return {
      id: c.id,
      name: c.name,
      code: c.code,
      lat: c.latitude!,
      lng: c.longitude!,
      color: PIN_COLOR,
      address: d?.address ?? null,
      ownerName: d?.owner?.name ?? null,
      openDeals: m?.openDeals ?? 0,
      lastInteractionAt: m?.lastInteractionAt ?? null,
      canMove: customerCan(access.hasSpace, access.userId, c.ownerId).edit,
      groupName: c.customerGroupId ? groupName.get(c.customerGroupId) ?? null : null,
    };
  });
  return {
    pins,
    total,
    stages: stages.map((s) => ({ id: s.id, name: s.name })),
    ...lookups,
    counts: countKanbanFilterOptions(customers),
  };
}

const PIN_DETAIL_BATCH = 5000;

/** Địa chỉ, tên sale của các khách có ghim — theo lô 5.000 id. */
async function loadPinDetails(spaceId: string, ids: string[]) {
  const out = new Map<string, { address: string | null; owner: { name: string } | null }>();
  for (let i = 0; i < ids.length; i += PIN_DETAIL_BATCH) {
    const rows = await db.crmCustomer.findMany({
      where: { spaceId, id: { in: ids.slice(i, i + PIN_DETAIL_BATCH) } },
      select: { id: true, address: true, owner: { select: { name: true } } },
    });
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}

/** Danh mục cho trang Khách hàng khi người xem dùng được Kanban (EXC-2191): cột Stage + Product line của Sheet. */
export interface CustomerPageCrmLookups {
  /** Stage theo thứ tự cột Kanban (khách chưa có stage tính vào stage đầu). */
  stages: { id: string; name: string }[];
  /** Danh mục Product line (chung toàn app). */
  productLines: { id: string; name: string }[];
}

/**
 * Người xem có dùng được Kanban khách hàng không (cùng quyền với getCustomerKanban: thành viên space CRM) + danh mục cho
 * Sheet. null = không dùng được → trang Khách hàng ẩn nút xem Kanban và cột Stage (spec EXC-2191 mục 8).
 */
export async function getCustomerPageCrmLookups(spaceId: string): Promise<CustomerPageCrmLookups | null> {
  let access;
  try {
    access = await requireSales(parseInput(z.object({ spaceId: id }), { spaceId }).spaceId);
  } catch (err) {
    if (err instanceof ActionError) return null;
    throw err;
  }
  const [stages, productLines] = await Promise.all([
    ensureStages(access.spaceId),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  return { stages: stages.map((s) => ({ id: s.id, name: s.name })), productLines };
}

/** Tên Product line đã dùng của từng khách (chỉ tên — spec mục 9), 1 truy vấn cho cả lô thẻ đang hiện. */
async function loadProductLineNames(customerIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (customerIds.length === 0) return out;
  const rows = await db.crmCustomerProductLine.findMany({
    where: { customerId: { in: customerIds } },
    select: { customerId: true, product: { select: { name: true } } },
  });
  for (const r of rows) out.set(r.customerId, [...(out.get(r.customerId) ?? []), r.product.name]);
  for (const [k, v] of out) out.set(k, sortNamesVi(v));
  return out;
}

/** Bình luận mới nhất của từng khách — 1 truy vấn DISTINCT ON cho cả lô (không N+1, không kéo hết bình luận về). */
async function loadLatestComments(customerIds: string[]): Promise<Map<string, KanbanCommentPreview>> {
  const out = new Map<string, KanbanCommentPreview>();
  if (customerIds.length === 0) return out;
  const rows = await db.$queryRaw<{ customerId: string; content: string; createdAt: Date; authorName: string | null }[]>`
    SELECT DISTINCT ON (c."customerId") c."customerId" AS "customerId", c."content" AS "content", c."createdAt" AS "createdAt",
      u."name" AS "authorName"
    FROM "comment" c
    LEFT JOIN "user" u ON u."id" = c."authorId"
    WHERE c."customerId" IN (${Prisma.join(customerIds)})
    ORDER BY c."customerId", c."createdAt" DESC, c."id" DESC`;
  for (const r of rows) {
    out.set(r.customerId, { text: commentPreviewText(r.content), authorName: r.authorName ?? "Không rõ", createdAt: r.createdAt.toISOString() });
  }
  return out;
}

/**
 * Panel trên Kanban (EXC-2048 mục 7, EXC-2176): thông tin xem nhanh + giá trị đang có của 3 ô sửa được (PIC, Product line, nhóm)
 * và cờ quyền của người xem. Số deal đang mở / tương tác gần nhất lấy từ thẻ (cùng cách tính).
 */
export interface CustomerKanbanPeek {
  id: string;
  name: string;
  code: string | null;
  phone: string | null;
  ownerId: string | null;
  ownerName: string | null;
  customerGroupId: string | null;
  productLineIds: string[];
  /** Sửa được Product line / nhóm (luật "Sửa khách" hiện có). */
  canEdit: boolean;
  /** Đổi được PIC (cần "Sửa khách hàng của người khác"). */
  canReassign: boolean;
  /** Stage hiện tại (khách chưa có stage → stage đầu); đổi trong panel bằng moveCustomerStage, cùng quyền canEdit như kéo thẻ. */
  stageId: string | null;
  stageName: string | null;
  sourceName: string | null;
  province: string | null;
  /** EXC-2195 — Link Facebook / Link Google Maps; sửa trong panel qua updateCustomerCells (cùng quyền canEdit). */
  facebookUrl: string | null;
  googleMapsUrl: string | null;
  /** EXC-2219 — ghim trên bản đồ (null = chưa đặt) + địa chỉ để hiện gọn; sửa qua updateCustomerProfile (cùng quyền canEdit). */
  latitude: number | null;
  longitude: number | null;
  address: string | null;
}

export async function getCustomerKanbanPeek(input: { spaceId: string; customerId: string }): Promise<CustomerKanbanPeek> {
  const data = parseInput(z.object({ spaceId: id, customerId: id }), input);
  const access = await requireSales(data.spaceId);
  const [customer, stages] = await Promise.all([
    db.crmCustomer.findFirst({
      where: { id: data.customerId, spaceId: access.spaceId },
      select: {
        id: true, name: true, code: true, phone: true, province: true, customerStageId: true, ownerId: true, customerGroupId: true,
        facebookUrl: true, googleMapsUrl: true, latitude: true, longitude: true, address: true,
        owner: { select: { name: true } },
        leadSource: { select: { name: true } },
        productLines: { select: { productId: true } },
      },
    }),
    ensureStages(access.spaceId),
  ]);
  if (!customer) throw new ActionError(CUSTOMER_NOT_FOUND);
  const sid = effectiveStageId(customer.customerStageId, stages);
  const can = customerCan(access.hasSpace, access.userId, customer.ownerId);
  return {
    id: customer.id,
    name: customer.name,
    code: customer.code,
    phone: customer.phone,
    ownerId: customer.ownerId,
    ownerName: customer.owner?.name ?? null,
    customerGroupId: customer.customerGroupId,
    productLineIds: customer.productLines.map((p) => p.productId),
    canEdit: can.edit,
    canReassign: can.edit && can.reassign,
    stageId: sid,
    stageName: stages.find((s) => s.id === sid)?.name ?? null,
    sourceName: customer.leadSource?.name ?? null,
    province: customer.province,
    facebookUrl: customer.facebookUrl,
    googleMapsUrl: customer.googleMapsUrl,
    latitude: customer.latitude,
    longitude: customer.longitude,
    address: customer.address,
  };
}

/**
 * Kéo thẻ khách sang cột khác: lưu stage + ghi 1 dòng lịch sử "Stage khách hàng: A → B" (tên stage lúc đổi).
 * EXC-2218: stage đích gắn trường Ngày và trường của khách đang trống → ghi ngày hôm nay (giờ VN) + 1 dòng lịch sử của trường đó,
 * chung transaction với đổi stage. Ghi ngày lỗi thì đổi stage lại 1 lần không kèm ngày — ghi ngày không được làm hỏng việc kéo
 * (spec mục 9). Không cần quyền thêm: ai kéo được thẻ thì lần kéo điền ngày.
 */
export async function moveCustomerStage(input: { spaceId: string; customerId: string; stageId: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, customerId: id, stageId: id }), input);
  const access = await requireSales(data.spaceId);
  const [customer, stages] = await Promise.all([
    db.crmCustomer.findFirst({ where: { id: data.customerId, spaceId: access.spaceId }, select: { id: true, ownerId: true, customerStageId: true } }),
    ensureStages(access.spaceId),
  ]);
  if (!customer) throw new ActionError(CUSTOMER_NOT_FOUND);
  if (!customerCan(access.hasSpace, access.userId, customer.ownerId).edit) throw new ActionError(CUSTOMER_STAGE_EDIT_DENIED);
  const target = stages.find((s) => s.id === data.stageId);
  if (!target) throw new ActionError(STAGE_NOT_FOUND);
  const currentId = effectiveStageId(customer.customerStageId, stages);
  if (currentId === target.id) return;
  const current = stages.find((s) => s.id === currentId);
  const dateFieldId = target.dateFieldId;
  const save = (fillDate: boolean) =>
    db.$transaction(async (tx) => {
      await tx.crmCustomer.update({ where: { id: customer.id }, data: { customerStageId: target.id } });
      await tx.customerChangeLog.create({
        data: { customerId: customer.id, field: CUSTOMER_STAGE_FIELD, oldValue: current?.name ?? null, newValue: target.name, userId: access.userId },
      });
      if (!fillDate || !dateFieldId) return;
      const key = { customFieldId_customerId: { customFieldId: dateFieldId, customerId: customer.id } };
      const field = await tx.customField.findUnique({ where: { id: dateFieldId }, select: { id: true, spaceId: true, entity: true, type: true } });
      const before = await tx.customFieldValue.findUnique({ where: key, select: { value: true } });
      const ymd = stageAutoFillDate(field, access.spaceId, before?.value, new Date());
      if (!ymd) return;
      await tx.customFieldValue.upsert({
        where: key,
        update: { value: ymd },
        create: { customFieldId: dateFieldId, customerId: customer.id, value: ymd },
      });
      await tx.customerChangeLog.create({
        data: { customerId: customer.id, field: `cf:${dateFieldId}`, oldValue: null, newValue: ymd, userId: access.userId },
      });
    });
  try {
    try {
      await save(true);
    } catch (err) {
      if (!dateFieldId) throw err;
      // Ghi ngày lỗi (vd trường vừa bị xoá đúng lúc kéo) → vẫn đổi stage, bỏ phần ghi ngày.
      console.error("[moveCustomerStage] tự điền ngày lỗi, đổi stage không kèm ngày", err);
      await save(false);
    }
  } catch (err) {
    // Stage vừa bị xoá ở Settings đúng lúc kéo → lỗi khoá ngoại (P2003); báo câu dễ hiểu thay cho lỗi chung.
    if ((err as { code?: string }).code === "P2003") throw new ActionError(STAGE_NOT_FOUND);
    throw err;
  }
  revalidate(access.spaceId);
}

/** Tên stage hiện tại của 1 khách (chi tiết khách — chỉ đọc). */
export async function getCustomerStageName(spaceId: string, customerId: string): Promise<string | null> {
  const data = parseInput(z.object({ spaceId: id, customerId: id }), { spaceId, customerId });
  const access = await requireSales(data.spaceId);
  const customer = await db.crmCustomer.findFirst({ where: { id: data.customerId, spaceId: access.spaceId }, select: { customerStageId: true } });
  if (!customer) return null;
  const stages = await ensureStages(access.spaceId);
  const sid = effectiveStageId(customer.customerStageId, stages);
  return stages.find((s) => s.id === sid)?.name ?? null;
}

// ========== Cài stage (Settings > Stage khách hàng) ==========

export async function listCustomerStages(input: { spaceId: string }): Promise<CustomerStageOption[]> {
  const access = await requireSales(parseInput(z.object({ spaceId: id }), input).spaceId);
  const stages = await ensureStages(access.spaceId);
  const counts = await db.crmCustomer.groupBy({ by: ["customerStageId"], where: { spaceId: access.spaceId }, _count: { _all: true } });
  const stageIds = new Set(stages.map((s) => s.id));
  const byStage = new Map<string, number>();
  for (const c of counts) {
    const sid = c.customerStageId && stageIds.has(c.customerStageId) ? c.customerStageId : stages[0].id;
    byStage.set(sid, (byStage.get(sid) ?? 0) + c._count._all);
  }
  return stages.map((s) => ({ id: s.id, name: s.name, order: s.order, customerCount: byStage.get(s.id) ?? 0, dateFieldId: s.dateFieldId }));
}

/**
 * Trường tuỳ chỉnh dạng Ngày của khách trong space — lựa chọn của ô "Tự điền ngày vào trường" (EXC-2218).
 */
export async function listCustomerStageDateFields(input: { spaceId: string }): Promise<{ id: string; name: string }[]> {
  const access = await requireSales(parseInput(z.object({ spaceId: id }), input).spaceId);
  return db.customField.findMany({
    where: { spaceId: access.spaceId, entity: "customer", type: "DATE" },
    select: { id: true, name: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

/**
 * Gắn / bỏ trường Ngày tự điền cho 1 stage (EXC-2218) — cùng quyền cài stage; trường phải cùng space, của khách, dạng Ngày.
 */
export async function setCustomerStageDateField(input: { spaceId: string; stageId: string; dateFieldId: string | null }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageId: id, dateFieldId: id.nullable() }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  if (data.dateFieldId) {
    const field = await db.customField.findUnique({ where: { id: data.dateFieldId }, select: { id: true, spaceId: true, entity: true, type: true } });
    if (!isStageDateField(field, access.spaceId)) throw new ActionError(STAGE_DATE_FIELD_INVALID);
  }
  await db.crmCustomerStage.update({ where: { id: stage.id }, data: { dateFieldId: data.dateFieldId } });
  revalidate(access.spaceId);
}

export async function createCustomerStage(input: { spaceId: string; name: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, name: stageName }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stages = await ensureStages(access.spaceId);
  if (isDuplicateStageName(data.name, stages)) throw new ActionError(DUPLICATE_NAME);
  const last = stages.reduce((max, s) => Math.max(max, s.order), 0);
  try {
    await db.crmCustomerStage.create({ data: { spaceId: access.spaceId, name: data.name, order: last + 1 } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ActionError(DUPLICATE_NAME);
    throw err;
  }
  revalidate(access.spaceId);
}

export async function renameCustomerStage(input: { spaceId: string; stageId: string; name: string }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageId: id, name: stageName }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  const stages = await db.crmCustomerStage.findMany({ where: { spaceId: access.spaceId }, select: { id: true, name: true } });
  if (isDuplicateStageName(data.name, stages, stage.id)) throw new ActionError(DUPLICATE_NAME);
  try {
    await db.crmCustomerStage.update({ where: { id: stage.id }, data: { name: data.name } });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") throw new ActionError(DUPLICATE_NAME);
    throw err;
  }
  revalidate(access.spaceId);
}

/**
 * Xoá stage: khách đang ở stage đó (gồm khách chưa có stage nếu xoá stage đầu) chuyển hẳn về stage đầu tiên còn lại,
 * mỗi khách 1 dòng lịch sử (spec mục 9). Không xoá stage cuối cùng.
 */
export async function deleteCustomerStage(input: { spaceId: string; stageId: string }): Promise<{ moved: number }> {
  const data = parseInput(z.object({ spaceId: id, stageId: id }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const stage = await loadStage(access.spaceId, data.stageId);
  const stages = await ensureStages(access.spaceId);
  const target = fallbackStageAfterDelete(stages, stage.id);
  if (!target) throw new ActionError(KEEP_ONE_STAGE);
  const isFirst = stages[0].id === stage.id;
  const where = { spaceId: access.spaceId, OR: [{ customerStageId: stage.id }, ...(isFirst ? [{ customerStageId: null }] : [])] };
  const moved = await db.$transaction(async (tx) => {
    const affected = await tx.crmCustomer.findMany({ where, select: { id: true } });
    if (affected.length > 0) {
      const ids = affected.map((c) => c.id);
      await tx.crmCustomer.updateMany({ where: { id: { in: ids } }, data: { customerStageId: target.id } });
      await tx.customerChangeLog.createMany({
        data: ids.map((customerId) => ({ customerId, field: CUSTOMER_STAGE_FIELD, oldValue: stage.name, newValue: target.name, userId: access.userId })),
      });
    }
    await tx.crmCustomerStage.delete({ where: { id: stage.id } });
    return affected.length;
  });
  revalidate(access.spaceId);
  return { moved };
}

/** Sắp xếp lại: `stageIds` = toàn bộ stage của space theo thứ tự mới. */
export async function reorderCustomerStages(input: { spaceId: string; stageIds: string[] }): Promise<void> {
  const data = parseInput(z.object({ spaceId: id, stageIds: z.array(id).min(1).max(100) }), input);
  const access = await requireSales(data.spaceId, "sales.settings");
  const existing = await db.crmCustomerStage.findMany({ where: { spaceId: access.spaceId }, select: { id: true } });
  const ok = existing.length === data.stageIds.length && new Set(data.stageIds).size === data.stageIds.length && existing.every((s) => data.stageIds.includes(s.id));
  if (!ok) throw new ActionError("Danh sách stage đã thay đổi — tải lại trang");
  await db.$transaction(data.stageIds.map((sid, i) => db.crmCustomerStage.update({ where: { id: sid }, data: { order: i + 1 } })));
  revalidate(access.spaceId);
}
