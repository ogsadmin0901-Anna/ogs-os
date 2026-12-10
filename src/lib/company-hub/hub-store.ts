import type { PrismaClient } from "@prisma/client";
import { humanUserWhere } from "@/lib/system-users";
import { canAssignSharingLevel, type SharingLevelCode } from "@/lib/sharing-level";
import {
  companyInfoInput,
  dateOnly,
  firstIssueCode,
  hubMarketWhere,
  hubNamedWhere,
  hubTopicWhere,
  marketUpdateInput,
  shouldAddTemplateVersion,
  templateInput,
  toYmd,
  trainingInput,
  type HubViewer,
} from "@/lib/company-hub/hub-model";

// Đọc / ghi Company Hub (OGS-34). Nhận `db` (không import db / "server-only") để test được trên Postgres thật (hub-store.db.test.ts);
// trang / action gọi qua hub-queries.ts + src/actions/company-hub.ts (đã kiểm quyền).
// LUẬT: mọi truy vấn trả dữ liệu đều gộp điều kiện mức chia sẻ (hubNamedWhere / hubTopicWhere / hubMarketWhere) — bản ghi Nội bộ
// cốt lõi với người không có quyền giống hệt "không tồn tại" (HubStoreError "notFound"), kể cả sửa / xoá / duyệt / xem phiên bản.

export type HubDb = PrismaClient;

/** Lỗi nghiệp vụ — `code` là khoá companyHub.errors.* (action dịch rồi ném ActionError). */
export class HubStoreError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "HubStoreError";
  }
}

const LIST_LIMIT = 500;

// ---------- Kiểu dòng gửi xuống trình duyệt (chỉ chuỗi / số / boolean) ----------

export interface HubPerson {
  id: string;
  name: string;
}

export interface InfoRow {
  id: string;
  kind: string;
  name: string;
  owner: HubPerson | null;
  url: string;
  versionLabel: string | null;
  sharingLevel: SharingLevelCode;
  updatedAt: string;
}

export interface TemplateRow {
  id: string;
  name: string;
  kind: string;
  serviceGroup: string;
  owner: HubPerson | null;
  lastReviewedAt: string | null;
  status: string;
  url: string;
  versionLabel: string | null;
  sharingLevel: SharingLevelCode;
  updatedAt: string;
  versionCount: number;
}

export interface VersionRow {
  id: string;
  versionLabel: string | null;
  url: string;
  createdBy: string | null;
  createdAt: string;
}

export interface TrainingRoleRef {
  id: string;
  name: string;
  sortOrder: number;
}

export interface TrainingRow {
  id: string;
  topic: string;
  kind: string;
  url: string | null;
  content: string | null;
  roles: TrainingRoleRef[];
  inOnboarding: boolean;
  onboardingOrder: number | null;
  sharingLevel: SharingLevelCode;
  updatedAt: string;
  updatedBy: string | null;
}

export interface MarketRow {
  id: string;
  issueDate: string;
  topic: string;
  category: string;
  source: string | null;
  effectiveDate: string | null;
  impact: string | null;
  followUp: string | null;
  notionUrl: string;
  status: string;
  approvedBy: string | null;
  approvedAt: string | null;
  sharingLevel: SharingLevelCode;
  createdAt: string;
  updatedAt: string;
}

export interface HubFormOptions {
  users: HubPerson[];
  roles: TrainingRoleRef[];
  serviceGroups: string[];
}

const person = (u: { id: string; name: string } | null): HubPerson | null => (u ? { id: u.id, name: u.name } : null);

// ---------- Đọc ----------

export async function listCompanyInfo(db: HubDb, viewer: HubViewer, q = ""): Promise<InfoRow[]> {
  const rows = await db.hubCompanyInfo.findMany({
    where: hubNamedWhere(viewer, q),
    include: { owner: { select: { id: true, name: true } } },
    orderBy: [{ name: "asc" }],
    take: LIST_LIMIT,
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    name: r.name,
    owner: person(r.owner),
    url: r.url,
    versionLabel: r.versionLabel,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
  }));
}

const TEMPLATE_INCLUDE = { owner: { select: { id: true, name: true } }, _count: { select: { versions: true } } } as const;

type TemplateRecord = Awaited<ReturnType<HubDb["hubTemplate"]["findFirstOrThrow"]>> & {
  owner: { id: string; name: string } | null;
  _count: { versions: number };
};

function templateRow(r: TemplateRecord): TemplateRow {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    serviceGroup: r.serviceGroup,
    owner: person(r.owner),
    lastReviewedAt: toYmd(r.lastReviewedAt),
    status: r.status,
    url: r.url,
    versionLabel: r.versionLabel,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
    versionCount: r._count.versions,
  };
}

export async function listTemplates(db: HubDb, viewer: HubViewer, q = ""): Promise<TemplateRow[]> {
  const rows = await db.hubTemplate.findMany({ where: hubNamedWhere(viewer, q), include: TEMPLATE_INCLUDE, orderBy: [{ name: "asc" }], take: LIST_LIMIT });
  return rows.map(templateRow);
}

/** Mẫu + danh sách phiên bản (mới nhất trước). Không thấy (không có / cốt lõi mà không có quyền) → null (trang trả 404). */
export async function getTemplateWithVersions(db: HubDb, viewer: HubViewer, id: string): Promise<{ template: TemplateRow; versions: VersionRow[] } | null> {
  const template = await db.hubTemplate.findFirst({ where: { AND: [{ id }, hubNamedWhere(viewer)] }, include: TEMPLATE_INCLUDE });
  if (!template) return null;
  const versions = await listTemplateVersions(db, viewer, id);
  return { template: templateRow(template), versions: versions ?? [] };
}

/** Phiên bản của 1 mẫu — lọc qua mẫu cha (mức chia sẻ). Mẫu không thấy → null. */
export async function listTemplateVersions(db: HubDb, viewer: HubViewer, templateId: string): Promise<VersionRow[] | null> {
  const rows = await db.hubTemplateVersion.findMany({
    where: { templateId, template: hubNamedWhere(viewer) },
    include: { createdBy: { select: { name: true } } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: LIST_LIMIT,
  });
  if (rows.length === 0 && !(await db.hubTemplate.findFirst({ where: { AND: [{ id: templateId }, hubNamedWhere(viewer)] }, select: { id: true } }))) {
    return null;
  }
  return rows.map((v) => ({ id: v.id, versionLabel: v.versionLabel, url: v.url, createdBy: v.createdBy?.name ?? null, createdAt: v.createdAt.toISOString() }));
}

const TRAINING_INCLUDE = {
  updatedBy: { select: { name: true } },
  roles: { include: { role: { select: { id: true, name: true, sortOrder: true } } } },
} as const;

type TrainingRecord = Awaited<ReturnType<HubDb["hubTraining"]["findFirstOrThrow"]>> & {
  updatedBy: { name: string } | null;
  roles: { role: { id: string; name: string; sortOrder: number } }[];
};

function trainingRow(r: TrainingRecord): TrainingRow {
  return {
    id: r.id,
    topic: r.topic,
    kind: r.kind,
    url: r.url,
    content: r.content,
    roles: r.roles.map((x) => x.role),
    inOnboarding: r.inOnboarding,
    onboardingOrder: r.onboardingOrder,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
    updatedBy: r.updatedBy?.name ?? null,
  };
}

export async function listTraining(db: HubDb, viewer: HubViewer, q = ""): Promise<TrainingRow[]> {
  const rows = await db.hubTraining.findMany({ where: hubTopicWhere(viewer, q), include: TRAINING_INCLUDE, orderBy: [{ topic: "asc" }], take: LIST_LIMIT });
  return rows.map(trainingRow);
}

export async function getTraining(db: HubDb, viewer: HubViewer, id: string): Promise<TrainingRow | null> {
  const row = await db.hubTraining.findFirst({ where: { AND: [{ id }, hubTopicWhere(viewer)] }, include: TRAINING_INCLUDE });
  return row ? trainingRow(row) : null;
}

export async function listMarketUpdates(db: HubDb, viewer: HubViewer, q = ""): Promise<MarketRow[]> {
  const rows = await db.hubMarketUpdate.findMany({
    where: hubMarketWhere(viewer, q),
    include: { approvedBy: { select: { name: true } } },
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    take: LIST_LIMIT,
  });
  return rows.map((r) => ({
    id: r.id,
    issueDate: toYmd(r.issueDate)!,
    topic: r.topic,
    category: r.category,
    source: r.source,
    effectiveDate: toYmd(r.effectiveDate),
    impact: r.impact,
    followUp: r.followUp,
    notionUrl: r.notionUrl,
    status: r.status,
    approvedBy: r.approvedBy?.name ?? null,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    sharingLevel: r.sharingLevel,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));
}

/** Lựa chọn cho form (chỉ người quản lý): người thật đang hoạt động, vai trò hệ thống, nhóm dịch vụ đã dùng (trong mẫu người xem thấy). */
export async function loadFormOptions(db: HubDb, viewer: HubViewer): Promise<HubFormOptions> {
  const [users, roles, groups] = await Promise.all([
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.role.findMany({ where: { isAdmin: false }, select: { id: true, name: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.hubTemplate.findMany({ where: hubNamedWhere(viewer), select: { serviceGroup: true }, distinct: ["serviceGroup"], orderBy: { serviceGroup: "asc" } }),
  ]);
  return { users, roles, serviceGroups: groups.map((g) => g.serviceGroup) };
}

// ---------- Ghi (người gọi đã kiểm companyHub.manage) ----------

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: import("zod").ZodError } }, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new HubStoreError(firstIssueCode(r.error));
  return r.data;
}

function assertManager(viewer: HubViewer) {
  if (!viewer.canView || !viewer.canManage) throw new HubStoreError("forbidden");
}

function assertLevel(viewer: HubViewer, level: SharingLevelCode) {
  if (!canAssignSharingLevel(viewer, level)) throw new HubStoreError("coreForbidden");
}

async function assertOwner(db: HubDb, ownerId: string) {
  const ok = await db.user.findFirst({ where: { id: ownerId, ...humanUserWhere() }, select: { id: true } });
  if (!ok) throw new HubStoreError("ownerInvalid");
}

export interface SaveResult {
  id: string;
  /** Link (để màn hình báo "Link có thể hỏng" nếu cần). */
  url: string | null;
}

export async function saveCompanyInfo(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(companyInfoInput, raw);
  assertLevel(viewer, input.sharingLevel);
  await assertOwner(db, input.ownerId);
  const data = {
    kind: input.kind,
    name: input.name,
    ownerId: input.ownerId,
    url: input.url,
    versionLabel: input.versionLabel,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  if (!input.id) {
    const row = await db.hubCompanyInfo.create({ data, select: { id: true } });
    return { id: row.id, url: input.url };
  }
  const { count } = await db.hubCompanyInfo.updateMany({ where: { AND: [{ id: input.id }, hubNamedWhere(viewer)] }, data });
  if (count === 0) throw new HubStoreError("notFound");
  return { id: input.id, url: input.url };
}

export async function deleteCompanyInfo(db: HubDb, viewer: HubViewer, id: string): Promise<void> {
  assertManager(viewer);
  const { count } = await db.hubCompanyInfo.deleteMany({ where: { AND: [{ id }, hubNamedWhere(viewer)] } });
  if (count === 0) throw new HubStoreError("notFound");
}

/** Lưu mẫu; tạo mới / đổi link / đổi nhãn phiên bản → thêm 1 dòng phiên bản (cùng giao dịch, khoá dòng mẫu). */
export async function saveTemplate(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(templateInput, raw);
  assertLevel(viewer, input.sharingLevel);
  await assertOwner(db, input.ownerId);
  const data = {
    name: input.name,
    kind: input.kind,
    serviceGroup: input.serviceGroup,
    ownerId: input.ownerId,
    lastReviewedAt: input.lastReviewedAt ? dateOnly(input.lastReviewedAt) : null,
    status: input.status,
    url: input.url,
    versionLabel: input.versionLabel,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  const version = { versionLabel: input.versionLabel, url: input.url, createdById: viewer.userId };
  return db.$transaction(async (tx) => {
    if (!input.id) {
      const row = await tx.hubTemplate.create({ data: { ...data, versions: { create: version } }, select: { id: true } });
      return { id: row.id, url: input.url };
    }
    // Khoá dòng mẫu: 2 người lưu cùng lúc không bỏ sót / trùng dòng phiên bản.
    await tx.$queryRaw`SELECT id FROM hub_template WHERE id = ${input.id} FOR UPDATE`;
    const before = await tx.hubTemplate.findFirst({ where: { AND: [{ id: input.id }, hubNamedWhere(viewer)] }, select: { url: true, versionLabel: true } });
    if (!before) throw new HubStoreError("notFound");
    await tx.hubTemplate.update({ where: { id: input.id }, data });
    if (shouldAddTemplateVersion(before, { url: input.url, versionLabel: input.versionLabel })) {
      await tx.hubTemplateVersion.create({ data: { templateId: input.id, ...version } });
    }
    return { id: input.id, url: input.url };
  });
}

/** Xoá mẫu — các dòng phiên bản xoá theo (onDelete Cascade). */
export async function deleteTemplate(db: HubDb, viewer: HubViewer, id: string): Promise<void> {
  assertManager(viewer);
  const { count } = await db.hubTemplate.deleteMany({ where: { AND: [{ id }, hubNamedWhere(viewer)] } });
  if (count === 0) throw new HubStoreError("notFound");
}

export async function saveTraining(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(trainingInput, raw);
  assertLevel(viewer, input.sharingLevel);
  const roleIds = [...new Set(input.roleIds)];
  if (roleIds.length && (await db.role.count({ where: { id: { in: roleIds } } })) !== roleIds.length) throw new HubStoreError("roleInvalid");
  const data = {
    topic: input.topic,
    kind: input.kind,
    url: input.url,
    content: input.content,
    inOnboarding: input.inOnboarding,
    onboardingOrder: input.inOnboarding ? input.onboardingOrder : null,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  return db.$transaction(async (tx) => {
    let id = input.id;
    if (!id) {
      id = (await tx.hubTraining.create({ data, select: { id: true } })).id;
    } else {
      const { count } = await tx.hubTraining.updateMany({ where: { AND: [{ id }, hubTopicWhere(viewer)] }, data });
      if (count === 0) throw new HubStoreError("notFound");
      await tx.hubTrainingRole.deleteMany({ where: { trainingId: id } });
    }
    if (roleIds.length) await tx.hubTrainingRole.createMany({ data: roleIds.map((roleId) => ({ trainingId: id!, roleId })), skipDuplicates: true });
    return { id, url: input.url };
  });
}

export async function deleteTraining(db: HubDb, viewer: HubViewer, id: string): Promise<void> {
  assertManager(viewer);
  const { count } = await db.hubTraining.deleteMany({ where: { AND: [{ id }, hubTopicWhere(viewer)] } });
  if (count === 0) throw new HubStoreError("notFound");
}

/** Bản tin mới luôn Chờ duyệt. Sửa bản tin giữ nguyên trạng thái duyệt. */
export async function saveMarketUpdate(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(marketUpdateInput, raw);
  assertLevel(viewer, input.sharingLevel);
  const data = {
    issueDate: dateOnly(input.issueDate),
    topic: input.topic,
    category: input.category,
    source: input.source,
    effectiveDate: input.effectiveDate ? dateOnly(input.effectiveDate) : null,
    impact: input.impact,
    followUp: input.followUp,
    notionUrl: input.notionUrl,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  if (!input.id) {
    const row = await db.hubMarketUpdate.create({ data: { ...data, status: "PENDING" }, select: { id: true } });
    return { id: row.id, url: input.notionUrl };
  }
  const { count } = await db.hubMarketUpdate.updateMany({ where: { AND: [{ id: input.id }, hubMarketWhere(viewer)] }, data });
  if (count === 0) throw new HubStoreError("notFound");
  return { id: input.id, url: input.notionUrl };
}

export async function approveMarketUpdate(db: HubDb, viewer: HubViewer, id: string): Promise<void> {
  assertManager(viewer);
  const found = await db.hubMarketUpdate.findFirst({ where: { AND: [{ id }, hubMarketWhere(viewer)] }, select: { status: true } });
  if (!found) throw new HubStoreError("notFound");
  if (found.status === "APPROVED") return;
  await db.hubMarketUpdate.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "APPROVED", approvedById: viewer.userId, approvedAt: new Date() },
  });
}

export async function deleteMarketUpdate(db: HubDb, viewer: HubViewer, id: string): Promise<void> {
  assertManager(viewer);
  const { count } = await db.hubMarketUpdate.deleteMany({ where: { AND: [{ id }, hubMarketWhere(viewer)] } });
  if (count === 0) throw new HubStoreError("notFound");
}
