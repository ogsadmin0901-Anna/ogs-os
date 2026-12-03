import "server-only";
import { db } from "@/lib/db";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { calendarWeekStart, vnToday } from "@/lib/calendar-time";
import { buildTeamRows, teamAverage } from "@/lib/team-week/model";
import { getTeamWeek } from "@/actions/team-week";
import { getProductWeek } from "@/actions/product-week";
import { summarizeProductWeek, summarizeTeamWeek, type ProductWeekBrief, type TeamWeekBrief } from "@/lib/agent/week-model";

// Tiến độ tuần cho bản tin của bot trợ lý (GET /api/agent/v1/week): đúng số Calendar → "Toàn đội" (từng người) + "Theo sản phẩm" (từng
// sản phẩm có việc / goal sprint trong tuần). Gọi lại server action của Calendar dưới quyền người gọi (bot, hoặc người hỏi khi `?for=`) —
// ai xem được lịch / việc nào thì thấy đúng phần đó; trả lời thay người hỏi thì "từng người" chỉ gồm người cùng space với bot.
// Chỉ ĐỌC (getTeamWeek ghi snapshot tiến độ trong ngày như khi mở trang).

/** Tối đa từng này sản phẩm (mỗi sản phẩm 2 lượt tải). */
const MAX_PRODUCTS = 15;
/** Tải song song chừng này sản phẩm 1 lúc. */
const CONCURRENCY = 3;

type Section<T> = T | { error: string };

export interface WeekBrief {
  weekStart: string;
  today: string;
  team: Section<TeamWeekBrief>;
  products: Section<ProductWeekBrief[]>;
}

async function section<T>(fallback: string, fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ActionError) return { error: actionErrorMessage(err, fallback) };
    console.error("[agent-week]", err);
    return { error: fallback };
  }
}

/** Trả lời thay người hỏi: chỉ người cùng ít nhất 1 space với bot (phạm vi bot) — giao với lịch người hỏi xem được. */
async function botPeopleIds(scopeUserId: string): Promise<Set<string>> {
  const rows = await db.spaceMember.findMany({
    where: { space: { members: { some: { userId: scopeUserId } } } },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}

async function loadTeam(weekStart: string, scopeUserId: string | undefined): Promise<TeamWeekBrief> {
  const view = await getTeamWeek({ weekStart });
  const allowed = scopeUserId ? await botPeopleIds(scopeUserId) : null;
  const rows = buildTeamRows(view).filter((r) => !allowed || allowed.has(r.member.person.id));
  const users = await db.user.findMany({ where: { id: { in: rows.map((r) => r.member.person.id) } }, select: { id: true, username: true } });
  const inputs = rows.map((r) => ({ member: r.member, stats: { ...r.stats, unitCount: r.stats.units.length } }));
  return summarizeTeamWeek(inputs, new Map(users.map((u) => [u.id, u.username])), teamAverage(rows));
}

async function loadProduct(productId: string, weekStart: string): Promise<ProductWeekBrief | null> {
  const view = await getProductWeek({ productId, weekStart });
  if (view.summary.tasks === 0 && view.sprintGoals.every((g) => !g.goal.trim())) return null;
  return summarizeProductWeek(view);
}

async function loadProducts(weekStart: string): Promise<ProductWeekBrief[]> {
  const all = await getProductWeek({ productId: "all", weekStart });
  const ids = all.products.slice(0, MAX_PRODUCTS).map((p) => p.id);
  const out: (ProductWeekBrief | null)[] = [];
  for (let i = 0; i < ids.length; i += CONCURRENCY) {
    out.push(...(await Promise.all(ids.slice(i, i + CONCURRENCY).map((id) => loadProduct(id, weekStart).catch(() => null)))));
  }
  return out.filter((p): p is ProductWeekBrief => p !== null);
}

export async function buildWeek(opts: { scopeUserId?: string } = {}): Promise<WeekBrief> {
  const today = vnToday();
  const weekStart = calendarWeekStart(today);
  const [team, products] = await Promise.all([
    section("Không đọc được tiến độ từng người", () => loadTeam(weekStart, opts.scopeUserId)),
    section("Không đọc được tiến độ theo sản phẩm", () => loadProducts(weekStart)),
  ]);
  return { weekStart, today, team, products };
}
