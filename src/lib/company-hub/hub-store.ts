import type { Prisma, PrismaClient } from "@prisma/client";
import { humanUserWhere } from "@/lib/system-users";
import { canAssignSharingLevel, type SharingLevelCode } from "@/lib/sharing-level";
import {
  EMPTY_HUB_FILTERS,
  HUB_CHIP_GROUPS,
  hubChipField,
  companyInfoInput,
  dateOnly,
  firstIssueCode,
  hubMarketWhere,
  hubNamedWhere,
  hubListWhere,
  hubTopicWhere,
  marketUpdateInput,
  tallyHubGroups,
  primaryLinkUrl,
  shouldAddTemplateVersion,
  templateInput,
  toYmd,
  trainingInput,
  type HubFilters,
  type HubGroupCounts,
  type HubTab,
  type HubViewer,
} from "@/lib/company-hub/hub-model";

// Đọc / ghi Company Hub (OGS-34, OGS-99). Nhận `db` (không import db / "server-only") để test được trên Postgres thật
// (hub-store.db.test.ts); trang / action gọi qua hub-queries.ts + src/actions/company-hub.ts (đã kiểm quyền).
// LUẬT: mọi truy vấn trả dữ liệu đều gộp điều kiện mức chia sẻ (hubNamedWhere / hubTopicWhere / hubMarketWhere) — bản ghi Nội bộ
// cốt lõi với người không có quyền giống hệt "không tồn tại" (HubStoreError "notFound"), kể cả sửa / xoá / duyệt / xem phiên bản /
// tải file đính kèm.
// OGS-99: mỗi dòng có nội dung + danh sách link (HubLink, ghi lại trọn danh sách mỗi lần lưu) + file (HubFile). Cột link cũ ghi =
// link đầu tiên. Hàm ghi trả `removedKeys` = khoá R2 của file vừa bỏ / xoá theo dòng — action xoá object trên R2 (ở đây chỉ DB).

export type HubDb = PrismaClient;
type Tx = Prisma.TransactionClient;

/** Lỗi nghiệp vụ — `code` là khoá companyHub.errors.* (action dịch rồi ném ActionError). */
export class HubStoreError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "HubStoreError";
  }
}

const LIST_LIMIT = 500;

/** Bộ lọc danh sách (OGS-207). Chuỗi = chỉ từ khoá (cách gọi cũ). */
export type HubListFilters = string | Partial<HubFilters>;
const filtersOf = (f: HubListFilters = ""): HubFilters => (typeof f === "string" ? { ...EMPTY_HUB_FILTERS, q: f } : { ...EMPTY_HUB_FILTERS, ...f });
/** File tải lên mà không lưu form quá thời gian này → dọn ở lần lưu sau của chính người tải. */
const PENDING_FILE_TTL_MS = 24 * 60 * 60 * 1000;

// ---------- Kiểu dòng gửi xuống trình duyệt (chỉ chuỗi / số / boolean) ----------

export interface HubPerson {
  id: string;
  name: string;
}

export interface HubLinkRow {
  id: string;
  url: string;
  label: string | null;
}

/** File đính kèm — KHÔNG gửi khoá R2 xuống trình duyệt (xem / tải qua /api/company-hub/files/<id>). */
export interface HubFileRow {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  uploadedBy: string | null;
  createdAt: string;
}

/** Phần chung của dòng 4 tab (OGS-99) + Bộ phận / Nhóm (OGS-207). */
export interface HubBody {
  content: string | null;
  links: HubLinkRow[];
  files: HubFileRow[];
  /** all | ceo | commercial | fin | people */
  department: string;
  /** Key nhóm của tab; null = tài liệu cũ chưa gắn nhóm. */
  groupKey: string | null;
}

export interface InfoRow extends HubBody {
  id: string;
  kind: string;
  name: string;
  owner: HubPerson | null;
  versionLabel: string | null;
  sharingLevel: SharingLevelCode;
  updatedAt: string;
}

export interface TemplateRow extends HubBody {
  id: string;
  name: string;
  kind: string;
  serviceGroup: string;
  owner: HubPerson | null;
  lastReviewedAt: string | null;
  status: string;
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

export interface TrainingRow extends HubBody {
  id: string;
  topic: string;
  kind: string;
  roles: TrainingRoleRef[];
  inOnboarding: boolean;
  onboardingOrder: number | null;
  sharingLevel: SharingLevelCode;
  updatedAt: string;
  updatedBy: string | null;
}

export interface MarketRow extends HubBody {
  id: string;
  issueDate: string;
  topic: string;
  category: string;
  source: string | null;
  effectiveDate: string | null;
  impact: string | null;
  followUp: string | null;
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

// ---------- Link + file (chung 4 tab) ----------

const LINKS_INCLUDE = { select: { id: true, url: true, label: true }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } satisfies Prisma.HubLinkFindManyArgs;
const FILES_INCLUDE = {
  select: { id: true, fileName: true, fileSize: true, mimeType: true, createdAt: true, uploadedBy: { select: { name: true } } },
  orderBy: [{ createdAt: "asc" }, { id: "asc" }],
} satisfies Prisma.HubFileFindManyArgs;
const BODY_INCLUDE = { links: LINKS_INCLUDE, files: FILES_INCLUDE } as const;

type LinkRecord = { id: string; url: string; label: string | null };
type FileRecord = { id: string; fileName: string; fileSize: number; mimeType: string; createdAt: Date; uploadedBy: { name: string } | null };

function bodyOf(r: { content: string | null; links: LinkRecord[]; files: FileRecord[]; department: string; groupKey: string | null }): HubBody {
  return {
    department: r.department,
    groupKey: r.groupKey,
    content: r.content,
    links: r.links.map((l) => ({ id: l.id, url: l.url, label: l.label })),
    files: r.files.map((f) => ({
      id: f.id,
      fileName: f.fileName,
      fileSize: f.fileSize,
      mimeType: f.mimeType,
      uploadedBy: f.uploadedBy?.name ?? null,
      createdAt: f.createdAt.toISOString(),
    })),
  };
}

/** Cột khoá ngoại của từng loại dòng trong hub_link / hub_file. */
export type HubParent = "companyInfo" | "template" | "training" | "marketUpdate";
const FK = { companyInfo: "companyInfoId", template: "templateId", training: "trainingId", marketUpdate: "marketUpdateId" } as const;
const NO_PARENT = { companyInfoId: null, templateId: null, trainingId: null, marketUpdateId: null } as const;

interface BodyInput {
  links: { url: string; label: string | null }[];
  fileIds: string[];
  newFileKeys: string[];
}

/** Ghi lại trọn danh sách link theo thứ tự gửi lên. */
async function syncLinks(tx: Tx, parent: HubParent, id: string, links: BodyInput["links"]) {
  const fk = FK[parent];
  await tx.hubLink.deleteMany({ where: { [fk]: id } });
  if (links.length) await tx.hubLink.createMany({ data: links.map((l, i) => ({ [fk]: id, url: l.url, label: l.label, sortOrder: i })) });
}

/**
 * File của dòng: giữ file trong `fileIds` (phải đang gắn ĐÚNG dòng này), gắn file vừa tải (`newFileKeys` — phải do CHÍNH người lưu tải
 * lên và chưa gắn dòng nào), bỏ file còn lại. Sai → "fileInvalid". Dọn luôn file người này tải mà bỏ dở > 24 giờ. Trả khoá R2 cần xoá.
 */
async function syncFiles(tx: Tx, viewer: HubViewer, parent: HubParent, id: string, input: BodyInput, isNew: boolean): Promise<string[]> {
  const fk = FK[parent];
  const keepIds = [...new Set(input.fileIds)];
  const newKeys = [...new Set(input.newFileKeys)];
  if (isNew && keepIds.length) throw new HubStoreError("fileInvalid");
  const current = isNew ? [] : await tx.hubFile.findMany({ where: { [fk]: id }, select: { id: true, fileKey: true } });
  if (keepIds.some((fid) => !current.some((f) => f.id === fid))) throw new HubStoreError("fileInvalid");
  const removed = current.filter((f) => !keepIds.includes(f.id));
  if (removed.length) await tx.hubFile.deleteMany({ where: { id: { in: removed.map((f) => f.id) } } });
  if (newKeys.length) {
    const { count } = await tx.hubFile.updateMany({
      where: { fileKey: { in: newKeys }, uploadedById: viewer.userId, ...NO_PARENT },
      data: { [fk]: id },
    });
    if (count !== newKeys.length) throw new HubStoreError("fileInvalid");
  }
  const stale = await tx.hubFile.findMany({
    where: { uploadedById: viewer.userId, ...NO_PARENT, createdAt: { lt: new Date(Date.now() - PENDING_FILE_TTL_MS) } },
    select: { id: true, fileKey: true },
  });
  if (stale.length) await tx.hubFile.deleteMany({ where: { id: { in: stale.map((f) => f.id) } } });
  return [...removed, ...stale].map((f) => f.fileKey);
}

async function syncBody(tx: Tx, viewer: HubViewer, parent: HubParent, id: string, input: BodyInput, isNew: boolean): Promise<string[]> {
  await syncLinks(tx, parent, id, input.links);
  return syncFiles(tx, viewer, parent, id, input, isNew);
}

/** Điều kiện "file thuộc dòng người xem thấy được" (mức chia sẻ; Market Update Chờ duyệt chỉ người quản lý). */
function visibleFileWhere(viewer: HubViewer) {
  return {
    OR: [
      { companyInfo: hubNamedWhere(viewer) },
      { template: hubNamedWhere(viewer) },
      { training: hubTopicWhere(viewer) },
      { marketUpdate: hubMarketWhere(viewer) },
    ],
  };
}

/**
 * File để xem / tải (route /api/company-hub/files/<id>) — chỉ khi dòng cha người xem thấy được. File vừa tải chưa gắn dòng nào: chỉ
 * người tải (còn quyền quản lý) thấy. Không thấy → null (route trả 404).
 */
export async function getHubFileForViewer(db: HubDb, viewer: HubViewer, fileId: string): Promise<{ fileKey: string; fileName: string; mimeType: string } | null> {
  if (!viewer.canView) return null;
  const pending = viewer.canManage ? [{ uploadedById: viewer.userId, ...NO_PARENT }] : [];
  return db.hubFile.findFirst({
    where: { AND: [{ id: fileId }, { OR: [...visibleFileWhere(viewer).OR, ...pending] }] },
    select: { fileKey: true, fileName: true, mimeType: true },
  });
}

/** Ghi file vừa tải lên R2 (chưa gắn dòng nào) — route tải lên gọi sau khi lưu R2 thành công. */
export async function createPendingHubFile(db: HubDb, viewer: HubViewer, file: { key: string; fileName: string; fileSize: number; mimeType: string }) {
  assertManager(viewer);
  await db.hubFile.create({
    data: { fileKey: file.key, fileName: file.fileName.slice(0, 255), fileSize: file.fileSize, mimeType: file.mimeType.slice(0, 255), uploadedById: viewer.userId },
  });
}

// ---------- Đọc ----------

const INFO_INCLUDE = { owner: { select: { id: true, name: true } }, ...BODY_INCLUDE } as const;

type InfoRecord = Awaited<ReturnType<HubDb["hubCompanyInfo"]["findFirstOrThrow"]>> & {
  owner: { id: string; name: string } | null;
  links: LinkRecord[];
  files: FileRecord[];
};

function infoRow(r: InfoRecord): InfoRow {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    owner: person(r.owner),
    versionLabel: r.versionLabel,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
    ...bodyOf(r),
  };
}

export async function listCompanyInfo(db: HubDb, viewer: HubViewer, filters: HubListFilters = ""): Promise<InfoRow[]> {
  const where = hubListWhere(viewer, "info", filtersOf(filters)) as Prisma.HubCompanyInfoWhereInput;
  const rows = await db.hubCompanyInfo.findMany({ where, include: INFO_INCLUDE, orderBy: [{ name: "asc" }], take: LIST_LIMIT });
  return rows.map(infoRow);
}

/** Không thấy (không có / cốt lõi mà không có quyền) → null (trang trả 404). */
export async function getCompanyInfo(db: HubDb, viewer: HubViewer, id: string): Promise<InfoRow | null> {
  const row = await db.hubCompanyInfo.findFirst({ where: { AND: [{ id }, hubNamedWhere(viewer)] }, include: INFO_INCLUDE });
  return row ? infoRow(row) : null;
}

const TEMPLATE_INCLUDE = { owner: { select: { id: true, name: true } }, _count: { select: { versions: true } }, ...BODY_INCLUDE } as const;

type TemplateRecord = Awaited<ReturnType<HubDb["hubTemplate"]["findFirstOrThrow"]>> & {
  owner: { id: string; name: string } | null;
  _count: { versions: number };
  links: LinkRecord[];
  files: FileRecord[];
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
    versionLabel: r.versionLabel,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
    versionCount: r._count.versions,
    ...bodyOf(r),
  };
}

export async function listTemplates(db: HubDb, viewer: HubViewer, filters: HubListFilters = ""): Promise<TemplateRow[]> {
  const where = hubListWhere(viewer, "templates", filtersOf(filters)) as Prisma.HubTemplateWhereInput;
  const rows = await db.hubTemplate.findMany({ where, include: TEMPLATE_INCLUDE, orderBy: [{ name: "asc" }], take: LIST_LIMIT });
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
  ...BODY_INCLUDE,
} as const;

type TrainingRecord = Awaited<ReturnType<HubDb["hubTraining"]["findFirstOrThrow"]>> & {
  updatedBy: { name: string } | null;
  roles: { role: { id: string; name: string; sortOrder: number } }[];
  links: LinkRecord[];
  files: FileRecord[];
};

function trainingRow(r: TrainingRecord): TrainingRow {
  return {
    id: r.id,
    topic: r.topic,
    kind: r.kind,
    roles: r.roles.map((x) => x.role),
    inOnboarding: r.inOnboarding,
    onboardingOrder: r.onboardingOrder,
    sharingLevel: r.sharingLevel,
    updatedAt: r.updatedAt.toISOString(),
    updatedBy: r.updatedBy?.name ?? null,
    ...bodyOf(r),
  };
}

export async function listTraining(db: HubDb, viewer: HubViewer, filters: HubListFilters = ""): Promise<TrainingRow[]> {
  const where = hubListWhere(viewer, "training", filtersOf(filters)) as Prisma.HubTrainingWhereInput;
  const rows = await db.hubTraining.findMany({ where, include: TRAINING_INCLUDE, orderBy: [{ topic: "asc" }], take: LIST_LIMIT });
  return rows.map(trainingRow);
}

export async function getTraining(db: HubDb, viewer: HubViewer, id: string): Promise<TrainingRow | null> {
  const row = await db.hubTraining.findFirst({ where: { AND: [{ id }, hubTopicWhere(viewer)] }, include: TRAINING_INCLUDE });
  return row ? trainingRow(row) : null;
}

const MARKET_INCLUDE = { approvedBy: { select: { name: true } }, ...BODY_INCLUDE } as const;

type MarketRecord = Awaited<ReturnType<HubDb["hubMarketUpdate"]["findFirstOrThrow"]>> & {
  approvedBy: { name: string } | null;
  links: LinkRecord[];
  files: FileRecord[];
};

function marketRow(r: MarketRecord): MarketRow {
  return {
    id: r.id,
    issueDate: toYmd(r.issueDate)!,
    topic: r.topic,
    category: r.category,
    source: r.source,
    effectiveDate: toYmd(r.effectiveDate),
    impact: r.impact,
    followUp: r.followUp,
    status: r.status,
    approvedBy: r.approvedBy?.name ?? null,
    approvedAt: r.approvedAt?.toISOString() ?? null,
    sharingLevel: r.sharingLevel,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    ...bodyOf(r),
  };
}

export async function listMarketUpdates(db: HubDb, viewer: HubViewer, filters: HubListFilters = ""): Promise<MarketRow[]> {
  const rows = await db.hubMarketUpdate.findMany({
    where: hubListWhere(viewer, "market", filtersOf(filters)) as Prisma.HubMarketUpdateWhereInput,
    include: MARKET_INCLUDE,
    orderBy: [{ issueDate: "desc" }, { createdAt: "desc" }],
    take: LIST_LIMIT,
  });
  return rows.map(marketRow);
}

/**
 * Số trên chip nhóm của 1 tab (OGS-207): cùng điều kiện quyền + mức chia sẻ (+ Market Chờ duyệt) + từ khoá + mọi bộ lọc khác, KHÔNG
 * tính chip đang chọn. "Tất cả" gồm cả tài liệu chưa có nhóm. Tài liệu ngoài quyền không được đếm.
 */
export async function countHubGroups(db: HubDb, viewer: HubViewer, tab: HubTab, filters: HubListFilters = ""): Promise<HubGroupCounts> {
  const where = hubListWhere(viewer, tab, filtersOf(filters), false);
  const count = (extra: object | null): Promise<number> => {
    const w = extra ? { AND: [...where.AND, extra] } : where;
    switch (tab) {
      case "info":
        return db.hubCompanyInfo.count({ where: w as Prisma.HubCompanyInfoWhereInput });
      case "templates":
        return db.hubTemplate.count({ where: w as Prisma.HubTemplateWhereInput });
      case "training":
        return db.hubTraining.count({ where: w as Prisma.HubTrainingWhereInput });
      case "market":
        return db.hubMarketUpdate.count({ where: w as Prisma.HubMarketUpdateWhereInput });
    }
  };
  const keys = HUB_CHIP_GROUPS[tab];
  const field = hubChipField(tab);
  const [total, ...perGroup] = await Promise.all([count(null), ...keys.map((k) => count({ [field]: k }))]);
  const grouped = keys.map((groupKey, i) => ({ groupKey, count: perGroup[i] }));
  const ungrouped = total - perGroup.reduce((a, n) => a + n, 0);
  return tallyHubGroups(tab, [...grouped, { groupKey: null, count: ungrouped }]);
}

/** Bản tin Chờ duyệt: người không quản lý → null như không tồn tại. */
export async function getMarketUpdate(db: HubDb, viewer: HubViewer, id: string): Promise<MarketRow | null> {
  const row = await db.hubMarketUpdate.findFirst({ where: { AND: [{ id }, hubMarketWhere(viewer)] }, include: MARKET_INCLUDE });
  return row ? marketRow(row) : null;
}

/** Nhóm dịch vụ đã dùng trong mẫu người xem thấy — lựa chọn của ô lọc "Nhóm dịch vụ" (tab Templates). */
export async function listTemplateServiceGroups(db: HubDb, viewer: HubViewer): Promise<string[]> {
  const groups = await db.hubTemplate.findMany({ where: hubNamedWhere(viewer), select: { serviceGroup: true }, distinct: ["serviceGroup"], orderBy: { serviceGroup: "asc" } });
  return groups.map((g) => g.serviceGroup);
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

// ---------- Ghi (người gọi đã kiểm companyHub.manage; xoá: companyHub.delete) ----------

function parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: import("zod").ZodError } }, raw: unknown): T {
  const r = schema.safeParse(raw);
  if (!r.success) throw new HubStoreError(firstIssueCode(r.error));
  return r.data;
}

function assertManager(viewer: HubViewer) {
  if (!viewer.canView || !viewer.canManage) throw new HubStoreError("forbidden");
}

/** Xoá (OGS-252): quyền riêng companyHub.delete — chỉ CEO (cũ, V6.3) và People; không đi theo quyền Quản lý. */
function assertDeleter(viewer: HubViewer) {
  if (!viewer.canView || !viewer.canDelete) throw new HubStoreError("forbidden");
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
  /** Khoá R2 của file vừa bỏ — action xoá object (lỗi chỉ ghi log). */
  removedKeys: string[];
}

export interface DeleteResult {
  removedKeys: string[];
}

export async function saveCompanyInfo(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(companyInfoInput, raw);
  assertLevel(viewer, input.sharingLevel);
  await assertOwner(db, input.ownerId);
  const data = {
    kind: input.kind,
    name: input.name,
    department: input.department,
    groupKey: input.groupKey,
    ownerId: input.ownerId,
    url: primaryLinkUrl(input.links),
    versionLabel: input.versionLabel,
    content: input.content,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  return db.$transaction(async (tx) => {
    let id = input.id;
    if (!id) {
      id = (await tx.hubCompanyInfo.create({ data, select: { id: true } })).id;
    } else {
      const { count } = await tx.hubCompanyInfo.updateMany({ where: { AND: [{ id }, hubNamedWhere(viewer)] }, data });
      if (count === 0) throw new HubStoreError("notFound");
    }
    return { id, removedKeys: await syncBody(tx, viewer, "companyInfo", id, input, !input.id) };
  });
}

/** Xoá dòng — link / file xoá theo (Cascade); trả khoá R2 của file để action xoá object. */
export async function deleteCompanyInfo(db: HubDb, viewer: HubViewer, id: string): Promise<DeleteResult> {
  assertDeleter(viewer);
  return db.$transaction(async (tx) => {
    const files = await tx.hubFile.findMany({ where: { companyInfo: { AND: [{ id }, hubNamedWhere(viewer)] } }, select: { fileKey: true } });
    const { count } = await tx.hubCompanyInfo.deleteMany({ where: { AND: [{ id }, hubNamedWhere(viewer)] } });
    if (count === 0) throw new HubStoreError("notFound");
    return { removedKeys: files.map((f) => f.fileKey) };
  });
}

/** Lưu mẫu; tạo mới / đổi LINK CHÍNH (link đầu tiên) / đổi nhãn phiên bản → thêm 1 dòng phiên bản (cùng giao dịch, khoá dòng mẫu). */
export async function saveTemplate(db: HubDb, viewer: HubViewer, raw: unknown): Promise<SaveResult> {
  assertManager(viewer);
  const input = parse(templateInput, raw);
  assertLevel(viewer, input.sharingLevel);
  await assertOwner(db, input.ownerId);
  const url = primaryLinkUrl(input.links);
  const data = {
    name: input.name,
    kind: input.kind,
    department: input.department,
    groupKey: input.groupKey,
    serviceGroup: input.serviceGroup,
    ownerId: input.ownerId,
    lastReviewedAt: input.lastReviewedAt ? dateOnly(input.lastReviewedAt) : null,
    status: input.status,
    url,
    versionLabel: input.versionLabel,
    content: input.content,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  const after = { url, versionLabel: input.versionLabel };
  return db.$transaction(async (tx) => {
    let id = input.id;
    let before: { url: string | null; versionLabel: string | null } | null = null;
    if (!id) {
      id = (await tx.hubTemplate.create({ data, select: { id: true } })).id;
    } else {
      // Khoá dòng mẫu: 2 người lưu cùng lúc không bỏ sót / trùng dòng phiên bản.
      await tx.$queryRaw`SELECT id FROM hub_template WHERE id = ${id} FOR UPDATE`;
      before = await tx.hubTemplate.findFirst({ where: { AND: [{ id }, hubNamedWhere(viewer)] }, select: { url: true, versionLabel: true } });
      if (!before) throw new HubStoreError("notFound");
      await tx.hubTemplate.update({ where: { id }, data });
    }
    if (url && shouldAddTemplateVersion(before, after)) {
      await tx.hubTemplateVersion.create({ data: { templateId: id, versionLabel: input.versionLabel, url, createdById: viewer.userId } });
    }
    return { id, removedKeys: await syncBody(tx, viewer, "template", id, input, !input.id) };
  });
}

/** Xoá mẫu — phiên bản / link / file xoá theo (onDelete Cascade). */
export async function deleteTemplate(db: HubDb, viewer: HubViewer, id: string): Promise<DeleteResult> {
  assertDeleter(viewer);
  return db.$transaction(async (tx) => {
    const files = await tx.hubFile.findMany({ where: { template: { AND: [{ id }, hubNamedWhere(viewer)] } }, select: { fileKey: true } });
    const { count } = await tx.hubTemplate.deleteMany({ where: { AND: [{ id }, hubNamedWhere(viewer)] } });
    if (count === 0) throw new HubStoreError("notFound");
    return { removedKeys: files.map((f) => f.fileKey) };
  });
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
    department: input.department,
    groupKey: input.groupKey,
    url: primaryLinkUrl(input.links),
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
    return { id, removedKeys: await syncBody(tx, viewer, "training", id, input, !input.id) };
  });
}

export async function deleteTraining(db: HubDb, viewer: HubViewer, id: string): Promise<DeleteResult> {
  assertDeleter(viewer);
  return db.$transaction(async (tx) => {
    const files = await tx.hubFile.findMany({ where: { training: { AND: [{ id }, hubTopicWhere(viewer)] } }, select: { fileKey: true } });
    const { count } = await tx.hubTraining.deleteMany({ where: { AND: [{ id }, hubTopicWhere(viewer)] } });
    if (count === 0) throw new HubStoreError("notFound");
    return { removedKeys: files.map((f) => f.fileKey) };
  });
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
    department: input.department,
    groupKey: input.groupKey,
    source: input.source,
    effectiveDate: input.effectiveDate ? dateOnly(input.effectiveDate) : null,
    impact: input.impact,
    followUp: input.followUp,
    notionUrl: primaryLinkUrl(input.links),
    content: input.content,
    sharingLevel: input.sharingLevel,
    updatedById: viewer.userId,
  };
  return db.$transaction(async (tx) => {
    let id = input.id;
    if (!id) {
      id = (await tx.hubMarketUpdate.create({ data: { ...data, status: "PENDING" }, select: { id: true } })).id;
    } else {
      const { count } = await tx.hubMarketUpdate.updateMany({ where: { AND: [{ id }, hubMarketWhere(viewer)] }, data });
      if (count === 0) throw new HubStoreError("notFound");
    }
    return { id, removedKeys: await syncBody(tx, viewer, "marketUpdate", id, input, !input.id) };
  });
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

export async function deleteMarketUpdate(db: HubDb, viewer: HubViewer, id: string): Promise<DeleteResult> {
  assertDeleter(viewer);
  return db.$transaction(async (tx) => {
    const files = await tx.hubFile.findMany({ where: { marketUpdate: { AND: [{ id }, hubMarketWhere(viewer)] } }, select: { fileKey: true } });
    const { count } = await tx.hubMarketUpdate.deleteMany({ where: { AND: [{ id }, hubMarketWhere(viewer)] } });
    if (count === 0) throw new HubStoreError("notFound");
    return { removedKeys: files.map((f) => f.fileKey) };
  });
}
