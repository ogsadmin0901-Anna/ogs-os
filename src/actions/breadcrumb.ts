"use server";

import { getGoalTitle } from "@/actions/goals";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace, loadVisibleWorkItem } from "@/lib/authz";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { requireSpaceMember } from "@/lib/space-access";
import { requireSales } from "@/lib/sales/access";

// Nhãn breadcrumb cho segment id (thay chữ "Detail"): mã / tên thật của thực thể (src/components/breadcrumb.tsx).
// Server action là endpoint public → loại thực thể theo WHITELIST, id 1–40 ký tự, và MỖI loại kiểm quyền như trang
// chi tiết của nó. Không có quyền / không tồn tại / input sai → null (client hiện nhãn trung tính, không lộ tên).

/** Thực thể nằm trong 1 space — cần `spaceId` của URL, bản ghi phải thuộc đúng space đó (như trang). */
const SPACE_KINDS = [
  "customer", "campaign", "workItem", "sheet", "release", "project",
] as const;
const GLOBAL_KINDS = ["space", "goal", "bug", "testCase"] as const;

type SpaceKind = (typeof SPACE_KINDS)[number];
type GlobalKind = (typeof GLOBAL_KINDS)[number];
export type BreadcrumbKind = SpaceKind | GlobalKind;

type Found = Promise<string | null | undefined>;
type SpaceResolver = (id: string, spaceId: string) => Found;
type GlobalResolver = (id: string) => Found;

const MAX_ID_LENGTH = 40;
/** Tiêu đề kèm mã (work item, bug, test case) cắt ngắn — breadcrumb chỉ cần nhận ra, không cần đủ câu. */
const SHORT_TITLE_MAX = 48;
/** Lùi tối đa chừng này ký tự để cắt ở khoảng trắng thay vì giữa từ. */
const WORD_BACKOFF_MAX = 12;

/**
 * Nhãn breadcrumb của 1 thực thể, hoặc null khi người xem không được xem / không tồn tại.
 * `spaceId` bắt buộc với thực thể trong space (khách hàng, chiến dịch, work item, sheet, release, dự án).
 */
export async function getBreadcrumbLabel(kind: BreadcrumbKind, id: string, spaceId?: string): Promise<string | null> {
  if (!isValidId(id)) return null;
  try {
    if (isKind(SPACE_KINDS, kind)) return isValidId(spaceId) ? clean(await SPACE_RESOLVERS[kind](id, spaceId)) : null;
    if (isKind(GLOBAL_KINDS, kind)) return clean(await GLOBAL_RESOLVERS[kind](id));
    return null;
  } catch (err) {
    // Chưa đăng nhập / không phải thành viên / thiếu quyền / space không phải CRM (ActionError) → không lộ nhãn.
    // Lỗi DB / lỗi lạ ném tiếp (Next ghi log server; client hiện nhãn trung tính).
    if (err instanceof ActionError) return null;
    throw err;
  }
}

/** Thực thể space thường: thành viên space (global ADMIN luôn qua) — requireSpaceMember. */
function memberDoc(find: SpaceResolver): SpaceResolver {
  return async (id, spaceId) => {
    await requireSpaceMember(spaceId);
    return find(id, spaceId);
  };
}

/** Thực thể CRM (khách hàng, chiến dịch): requireSales như trang (thành viên space CRM), tìm trong đúng space đã kiểm. */
function crmDoc(find: SpaceResolver): SpaceResolver {
  return async (id, spaceId) => find(id, (await requireSales(spaceId)).spaceId);
}

/** Trang chỉ cần đăng nhập (bug, test case: tracker toàn công ty như getBug / getTestCase). */
function signedIn(find: GlobalResolver): GlobalResolver {
  return async (id) => {
    await requireAuth();
    return find(id);
  };
}

const SPACE_RESOLVERS: Record<SpaceKind, SpaceResolver> = {
  customer: crmDoc(async (id, spaceId) =>
    (await db.crmCustomer.findFirst({ where: { id, spaceId }, select: { name: true } }))?.name),
  campaign: crmDoc(async (id, spaceId) => {
    const c = await db.crmCampaign.findFirst({ where: { id, spaceId }, select: { code: true, name: true } });
    return c && `${c.code} ${c.name}`;
  }),
  workItem: async (id, spaceId) => workItemLabel(await requireAuth(), id, spaceId),
  sheet: memberDoc(async (id, spaceId) =>
    (await db.spaceSheet.findFirst({ where: { id, spaceId }, select: { name: true } }))?.name),
  release: memberDoc(async (id, spaceId) =>
    (await db.release.findFirst({ where: { id, spaceId }, select: { name: true } }))?.name),
  // Dự án trong space (tab Dự án — docs/superpowers/specs/2026-11-05-space-projects-design.md): xem được space + luật Riêng tư
  // (EXC-1788) — dự án Riêng tư không có tên → không hiện tên trên đường dẫn đầu trang.
  project: memberDoc(async (id, spaceId) =>
    (await db.spaceProject.findFirst({ where: { AND: [await readableProjectWhere(await requireAuth()), { id, spaceId }] }, select: { name: true } }))?.name),
};

const GLOBAL_RESOLVERS: Record<GlobalKind, GlobalResolver> = {
  // Tên space: như getSpace của layout space — chỉ thành viên (hoặc ADMIN); người ngoài space không thấy gì.
  space: spaceLabel,
  // Goal: giữ nguyên hành vi cũ — getGoalTitle (quyền "goals.view").
  goal: getGoalTitle,
  bug: signedIn(async (id) => {
    const bug = await db.bug.findUnique({ where: { id }, select: { bugNumber: true, title: true } });
    return bug && withCode(`BUG-${bug.bugNumber}`, bug.title);
  }),
  testCase: signedIn(async (id) => {
    const tc = await db.testCase.findUnique({ where: { id }, select: { tcNumber: true, title: true } });
    return tc && withCode(`TC-${tc.tcNumber}`, tc.title);
  }),
};

/** Tên space: canAccessSpace (thành viên / ADMIN) như getSpace; không xem được → null. */
async function spaceLabel(id: string): Found {
  const session = await requireAuth();
  if (!(await canAccessSpace(session, id))) return null;
  return (await db.space.findUnique({ where: { id }, select: { name: true } }))?.name;
}

/**
 * Work item: như getWorkItem — loadVisibleWorkItem (thành viên space + security level; ném ActionError → null), và phải
 * thuộc đúng space của URL. "KEY-12 · Tiêu đề ngắn".
 */
async function workItemLabel(session: AuthSession, id: string, spaceId: string): Found {
  const item = await loadVisibleWorkItem(session, id);
  if (item.spaceId !== spaceId) return null;
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { key: true } });
  return item.taskNumber && space ? withCode(`${space.key}-${item.taskNumber}`, item.title) : shortTitle(item.title);
}

function withCode(code: string, title: string): string {
  const short = shortTitle(title);
  return short ? `${code} · ${short}` : code;
}

/** Cắt theo ký tự Unicode (không xé đôi emoji / surrogate pair), ưu tiên cắt ở ranh giới từ gần nhất. */
function shortTitle(title: string): string {
  const chars = Array.from(title.trim());
  if (chars.length <= SHORT_TITLE_MAX) return chars.join("");
  const head = chars.slice(0, SHORT_TITLE_MAX - 1).join("");
  const wordEnd = head.lastIndexOf(" ");
  const cut = /\s/.test(chars[SHORT_TITLE_MAX - 1]) || wordEnd < head.length - WORD_BACKOFF_MAX ? head : head.slice(0, wordEnd);
  return `${cut.trimEnd()}…`;
}

function clean(label: string | null | undefined): string | null {
  const text = label?.trim();
  return text ? text : null;
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= MAX_ID_LENGTH;
}

function isKind<K extends string>(kinds: readonly K[], kind: unknown): kind is K {
  return typeof kind === "string" && (kinds as readonly string[]).includes(kind);
}
