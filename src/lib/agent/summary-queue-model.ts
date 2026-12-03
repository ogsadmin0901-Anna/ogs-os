// Hàng "Tổng kết việc" của Agent PO (docs/superpowers/specs/2026-11-18-corp-memory-design.md § "Bổ sung 2026-11-21"). THUẦN — có test
// summary-queue-model.test.ts. Phần đọc DB: lib/agent/summary-queue.ts.
//
// Việc cần tổng kết = việc dây chuyền AI đã Xong thật: nhãn ai:xong + status DONE (bản phát hành cuối → DONE, hoặc ai:xong khi không có gì
// chờ phát hành — kể cả người bấm Xong ở bước người cuối). Việc người tự kéo DONE (không có ai:xong) không tính. Chưa có mục "Tổng kết"
// trong bộ nhớ công ty (hoặc mục có trước lần Xong mới nhất — việc mở lại rồi Xong lại) → cần viết.
// 2 hàng: fresh = Xong trong SUMMARY_FRESH_DAYS ngày (làm như việc thường); backfill = Xong lâu hơn (dữ liệu cũ trước khi có bộ nhớ công ty
// — bộ chạy chỉ làm khi PO rảnh, có trần mỗi giờ). Mỗi việc chỉ 1 bot PO làm (summaryOwnerBot) — không 2 bot cùng viết 1 tổng kết.

import { vnYmd } from "@/lib/calendar-time";
import { AI_STATES } from "@/lib/agent/pipeline";

export const SUMMARY_FRESH_DAYS = 14;
const DAY_MS = 86_400_000;
export const SUMMARY_LIST_DEFAULT = 5;
export const SUMMARY_LIST_MAX = 20;
/** Đọc tối đa chừng này việc Xong (mới → cũ) mỗi lần tính hàng — prod 2026-11-21 mới có 47. */
export const SUMMARY_CANDIDATE_MAX = 1000;

export type SummaryScope = "fresh" | "backfill";

export function parseSummaryScope(raw: string | null | undefined): SummaryScope {
  const v = (raw ?? "fresh").trim().toLowerCase();
  if (v === "fresh" || v === "backfill") return v;
  throw new Error('scope phải là "fresh" hoặc "backfill"');
}

export function parseSummaryLimit(raw: string | null | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n < 1) return SUMMARY_LIST_DEFAULT;
  return Math.min(Math.floor(n), SUMMARY_LIST_MAX);
}

export interface SummaryActivity {
  field: string;
  newValue: string | null;
  createdAt: Date;
}

/** Lúc việc Xong: lịch sử status → DONE / aiState → ai:xong mới nhất; không có lịch sử → `fallback` (updatedAt). */
export function finishedAtOf(activities: readonly SummaryActivity[], fallback: Date): Date {
  let best: Date | null = null;
  for (const a of activities) {
    const done = (a.field === "status" && a.newValue === "DONE") || (a.field === "aiState" && a.newValue === AI_STATES.DONE);
    if (done && (!best || a.createdAt > best)) best = a.createdAt;
  }
  return best ?? fallback;
}

export interface PlanBotRef {
  id: string;
  username: string;
}

/**
 * Bot PO viết tổng kết của việc: Agent lên plan của dự án chứa việc (nếu là bot canPlan còn hạn, thành viên space); không có → bot canPlan
 * thành viên space của việc có username nhỏ nhất (như Discovery — discoveryOwnerBot); không có bot nào → null (không ai viết).
 */
export function summaryOwnerBot(projectPlannerId: string | null, spaceCanPlanBots: readonly PlanBotRef[]): string | null {
  if (projectPlannerId && spaceCanPlanBots.some((b) => b.id === projectPlannerId)) return projectPlannerId;
  const first = [...spaceCanPlanBots].sort((a, b) => (a.username < b.username ? -1 : a.username > b.username ? 1 : 0))[0];
  return first?.id ?? null;
}

export interface SummaryCandidate {
  id: string;
  code: string;
  finishedAt: Date;
  ownerBotId: string | null;
}

/** Việc còn cần tổng kết: chưa có mục, hoặc mục ghi TRƯỚC ngày (giờ VN) việc Xong lần mới nhất. Mục không đọc được ngày → coi như đã có. */
export function needsSummary(finishedAt: Date, summaryDate: string | null | undefined): boolean {
  if (summaryDate === undefined) return true;
  if (summaryDate === null) return false;
  return summaryDate < vnYmd(finishedAt);
}

/**
 * 2 hàng của bot `botId`: việc bot sở hữu còn cần tổng kết, mới Xong trước. fresh = Xong trong `freshDays` ngày; backfill = cũ hơn.
 * `summaries` = mã việc → ngày mục "Tổng kết" (noteSectionDates).
 */
export function summaryQueues(
  candidates: readonly SummaryCandidate[],
  summaries: ReadonlyMap<string, string | null>,
  botId: string,
  now: Date,
  freshDays: number = SUMMARY_FRESH_DAYS,
): { fresh: SummaryCandidate[]; backfill: SummaryCandidate[] } {
  const cutoff = now.getTime() - freshDays * DAY_MS;
  const seen = new Set<string>();
  const mine = candidates
    .filter((c) => c.ownerBotId === botId && needsSummary(c.finishedAt, summaries.get(c.code)) && !seen.has(c.code) && seen.add(c.code))
    .sort((a, b) => b.finishedAt.getTime() - a.finishedAt.getTime() || a.code.localeCompare(b.code));
  return { fresh: mine.filter((c) => c.finishedAt.getTime() >= cutoff), backfill: mine.filter((c) => c.finishedAt.getTime() < cutoff) };
}

/** Link PR GitHub trong chữ (mô tả / bình luận) — bỏ trùng, giữ thứ tự gặp, tối đa `max`. */
export function prLinksIn(texts: readonly string[], max = 10): string[] {
  const out: string[] = [];
  for (const text of texts) {
    for (const m of text.matchAll(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g)) {
      if (!out.includes(m[0])) out.push(m[0]);
      if (out.length >= max) return out;
    }
  }
  return out;
}

export interface StepActivity {
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
  userName: string;
  isBot: boolean;
}

/** Người (không phải bot) đã duyệt / xác nhận ở bước người: rời ai:cho-duyet-code (Duyệt code) hoặc ai:cho-nguoi (bấm Xong bước người). */
export function approversFrom(activities: readonly StepActivity[]): { name: string; step: "duyet-code" | "buoc-nguoi"; at: Date }[] {
  const out: { name: string; step: "duyet-code" | "buoc-nguoi"; at: Date }[] = [];
  for (const a of [...activities].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())) {
    if (a.isBot || a.field !== "aiState" || a.newValue === AI_STATES.NEEDS_HUMAN) continue;
    const step = a.oldValue === AI_STATES.CODE_REVIEW ? "duyet-code" : a.oldValue === AI_STATES.HUMAN_STEP ? "buoc-nguoi" : null;
    // Trả về Dev (góp ý) không phải duyệt.
    if (!step || a.newValue === AI_STATES.CODING) continue;
    if (!out.some((o) => o.name === a.userName && o.step === step)) out.push({ name: a.userName, step, at: a.createdAt });
  }
  return out;
}
