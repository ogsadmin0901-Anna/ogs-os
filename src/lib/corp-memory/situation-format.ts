// Bộ nhớ công ty — dựng nội dung "Tình hình hiện tại.md" (THUẦN, có test situation-format.test.ts). Spec:
// docs/superpowers/specs/2026-11-22-agent-context-design.md Phần A. 1 file / dự án (sourceRef = projectId) và 1 file / sản phẩm
// (sourceRef = productId), máy dựng lại từ dữ liệu OS (chỉ đọc trên giao diện). ≤ 3.000 ký tự, mỗi danh sách ≤ 5 dòng có mã việc, dòng
// đầu "Cập nhật lúc <giờ VN>". Đọc DB + ghi file: src/lib/corp-memory/situation.ts.

import type { GoalStatus } from "@prisma/client";
import { AI_STATE_META, AI_STATES, type AiState } from "@/lib/agent/pipeline";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { vnYmd } from "@/lib/calendar-time";
import { formatVnDateTime } from "@/lib/corp-memory/vn-format";
import { truncateText, type MemorySource } from "@/lib/corp-memory/model";
import { isClosedStatus } from "@/lib/work-item-status";

export const SITUATION_SOURCE: MemorySource = "situation";
export const SITUATION_FILE_NAME = "Tình hình hiện tại.md";
/** File cũ hơn chừng này thì lần đọc sau dựng lại (ensureSituation). */
export const SITUATION_MAX_AGE_MS = 6 * 3_600_000;
export const SITUATION_MAX_CHARS = 3_000;
export const SITUATION_LIST_MAX = 5;
/** Góp ý khách "mới" = trong chừng này ngày. */
export const FEEDBACK_RECENT_DAYS = 14;
/** Việc bị mở lại từ chừng này lần trở lên = "bị mở lại nhiều". */
export const REOPEN_MANY = 2;

const TITLE_MAX = 70;
const NOTE_MAX = 200;
const CUT_MARK = "\n…(đã cắt bớt)";
/** Thử lần lượt số dòng mỗi danh sách cho tới khi vừa SITUATION_MAX_CHARS. */
const LIST_SIZES = [SITUATION_LIST_MAX, 3, 2, 1] as const;

/** Nhãn agent nghĩa là việc đang chờ NGƯỜI (trả lời / duyệt / làm bước của người / gỡ kẹt). */
export const WAITING_HUMAN_STATES: readonly AiState[] = [
  AI_STATES.NEEDS_HUMAN,
  AI_STATES.NEEDS_CLARIFICATION,
  AI_STATES.SPEC_REVIEW,
  AI_STATES.CODE_REVIEW,
  AI_STATES.HUMAN_STEP,
];

// ---------- Dữ liệu vào ----------

export interface SituationItem {
  /** Mã việc dạng EXC-123 (space key + "-" + taskNumber). */
  code: string;
  title: string;
  status: string;
  typeName: string | null;
  /** Hạn (deadline, không có → ngày kết thúc) dạng YYYY-MM-DD; null = không hạn. */
  dueYmd: string | null;
  atRisk: boolean;
  reopenCount: number;
  labels: readonly string[];
  assigneeName: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** Dự án chứa việc (dùng cho file sản phẩm); null = việc không thuộc dự án. */
  projectId: string | null;
}

export interface SituationCheckIn {
  createdAt: Date;
  authorName: string;
  status: string;
  note: string | null;
  targets: readonly { name: string; unit: string | null; before: number | null; after: number; goal: number | null }[];
}

export interface SituationFeedback {
  title: string;
  createdAt: Date;
}

export interface SituationLearning {
  title: string;
  body: string | null;
  createdAt: Date;
}

export interface ProjectSituationInput {
  now: Date;
  projectName: string;
  /** Trạng thái check-in của dự án (mã Goal: PENDING | ON_TRACK | …). */
  projectStatus: string;
  goalNote: string;
  endYmd: string | null;
  checkIn: SituationCheckIn | null;
  /** Việc CHƯA xong của dự án (không gồm Epic). */
  openItems: readonly SituationItem[];
  doneCount: number;
  feedback: readonly SituationFeedback[];
  learning: SituationLearning | null;
}

export interface ProductProjectLine {
  id: string;
  name: string;
  status: string;
}

export interface ProductSituationInput {
  now: Date;
  productName: string;
  projects: readonly ProductProjectLine[];
  /** Việc CHƯA xong của sản phẩm (gắn sản phẩm hoặc thuộc dự án của sản phẩm), không gồm Epic. */
  openItems: readonly SituationItem[];
  doneCount: number;
  feedback: readonly SituationFeedback[];
  /** Có dữ liệu ở space không phải ai cũng vào được → không ghi ở file sản phẩm (ai đăng nhập cũng đọc được). */
  omittedPrivate: boolean;
}

// ---------- Phân loại ----------

export interface ItemGroups {
  todo: number;
  inProgress: number;
  overdue: SituationItem[];
  atRisk: SituationItem[];
  reopened: SituationItem[];
  waiting: SituationItem[];
  bugs: SituationItem[];
}

const isBug = (i: SituationItem): boolean => i.typeName?.trim().toLowerCase() === "bug";
const isOpen = (i: SituationItem): boolean => !isClosedStatus(i.status);
export const waitingState = (i: Pick<SituationItem, "labels">): AiState | null =>
  WAITING_HUMAN_STATES.find((s) => i.labels.includes(s)) ?? null;

const byTime = (pick: (i: SituationItem) => Date, dir: 1 | -1) => (a: SituationItem, b: SituationItem) =>
  dir * (pick(a).getTime() - pick(b).getTime()) || a.code.localeCompare(b.code);

/** Nhóm việc CHƯA xong: trễ hạn (hạn < hôm nay giờ VN), có rủi ro, mở lại ≥ 2 lần, chờ người, lỗi (loại Bug). Mỗi nhóm đã sắp xếp. */
export function groupItems(items: readonly SituationItem[], now: Date): ItemGroups {
  const today = vnYmd(now);
  const open = items.filter(isOpen);
  return {
    todo: open.filter((i) => i.status === "TODO").length,
    inProgress: open.filter((i) => i.status === "IN_PROGRESS").length,
    overdue: open
      .filter((i) => i.dueYmd !== null && i.dueYmd < today)
      .sort((a, b) => (a.dueYmd as string).localeCompare(b.dueYmd as string) || a.code.localeCompare(b.code)),
    atRisk: open.filter((i) => i.atRisk).sort(byTime((i) => i.updatedAt, -1)),
    reopened: open.filter((i) => i.reopenCount >= REOPEN_MANY).sort((a, b) => b.reopenCount - a.reopenCount || a.code.localeCompare(b.code)),
    waiting: open.filter((i) => waitingState(i) !== null).sort(byTime((i) => i.updatedAt, 1)),
    bugs: open.filter(isBug).sort(byTime((i) => i.createdAt, -1)),
  };
}

// ---------- Chữ ----------

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const short = (text: string, max: number): string => truncateText(oneLine(text), max);
const NUMBER = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const num = (n: number | null): string => (n === null ? "chưa có" : NUMBER.format(n));

/** "22/11/2026" từ "2026-11-22". */
export const ymdLabel = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
const ymdShort = (ymd: string): string => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
const dateLabel = (date: Date): string => ymdLabel(vnYmd(date));

const STATUS_LABEL: Readonly<Record<string, string>> = { TODO: "Chưa làm", IN_PROGRESS: "Đang làm", DONE: "Xong" };

/** Trạng thái check-in của dự án bằng chữ thường (PENDING → "Chưa check-in"). */
export function projectStatusLabel(status: string): string {
  if (status === "PENDING") return "Chưa check-in";
  return GOAL_STATUS_META[status as GoalStatus]?.hint ?? status;
}

const itemLine = (i: SituationItem, extra: string | null): string =>
  `- ${i.code} ${short(i.title, TITLE_MAX)}${extra ? ` — ${extra}` : ""}${i.assigneeName ? ` · ${oneLine(i.assigneeName)}` : ""}`;

type Extra = (i: SituationItem) => string | null;

function listSection(heading: string, items: readonly SituationItem[], extra: Extra, max: number): string[] {
  if (items.length === 0) return [];
  return [`## ${heading} (${items.length})`, ...items.slice(0, max).map((i) => itemLine(i, extra(i))), ""];
}

function itemSections(g: ItemGroups, max: number): string[] {
  return [
    ...listSection("Trễ hạn", g.overdue, (i) => (i.dueYmd ? `hạn ${ymdShort(i.dueYmd)}` : null), max),
    ...listSection("Có rủi ro", g.atRisk, () => null, max),
    ...listSection("Bị mở lại nhiều", g.reopened, (i) => `mở lại ${i.reopenCount} lần`, max),
    ...listSection("Đang chờ người", g.waiting, (i) => {
      const s = waitingState(i);
      return s ? AI_STATE_META[s].title : null;
    }, max),
    ...listSection("Lỗi đang mở", g.bugs, (i) => STATUS_LABEL[i.status] ?? i.status, max),
  ];
}

function openCountSection(g: ItemGroups, doneCount: number): string[] {
  const open = g.todo + g.inProgress;
  if (open === 0) return ["## Việc đang mở", `- Không có việc nào đang mở${doneCount > 0 ? ` (đã xong ${doneCount} việc)` : ""}.`, ""];
  return ["## Việc đang mở", `- ${open} việc: Chưa làm ${g.todo} · Đang làm ${g.inProgress}${doneCount > 0 ? ` · Đã xong ${doneCount}` : ""}`, ""];
}

function feedbackSection(feedback: readonly SituationFeedback[], max: number): string[] {
  if (feedback.length === 0) return [];
  const sorted = [...feedback].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return [
    `## Góp ý khách mới (${FEEDBACK_RECENT_DAYS} ngày, ${feedback.length})`,
    ...sorted.slice(0, max).map((f) => `- ${ymdShort(vnYmd(f.createdAt))} · ${short(f.title, TITLE_MAX)}`),
    "",
  ];
}

function checkInSection(input: ProjectSituationInput, max: number): string[] {
  const c = input.checkIn;
  const status = c
    ? `- Trạng thái: ${projectStatusLabel(c.status)} · check-in ${dateLabel(c.createdAt)} (${oneLine(c.authorName)})`
    : `- Trạng thái: ${projectStatusLabel(input.projectStatus)}`;
  const targets = (c?.targets ?? []).slice(0, max).map((t) => {
    const unit = t.unit?.trim() ? ` ${oneLine(t.unit)}` : "";
    const goal = t.goal === null ? "" : ` (chỉ tiêu ${num(t.goal)}${unit})`;
    return `- ${short(t.name, 60)}: ${num(t.before)} → ${num(t.after)}${unit}${goal}`;
  });
  return [
    "## Mục tiêu & check-in gần nhất",
    status,
    ...(c?.note?.trim() ? [`- Ghi chú: ${short(c.note, NOTE_MAX)}`] : []),
    ...targets,
    ...(input.goalNote.trim() ? [`- Mục tiêu: ${short(input.goalNote, NOTE_MAX)}`] : []),
    ...(input.endYmd ? [`- Hạn dự án: ${ymdLabel(input.endYmd)}`] : []),
    "",
  ];
}

function learningSection(l: SituationLearning | null): string[] {
  if (!l) return [];
  const body = l.body?.trim() ? `: ${short(l.body, NOTE_MAX)}` : "";
  return ["## Bài học mới nhất", `- ${short(l.title, TITLE_MAX)} (${dateLabel(l.createdAt)})${body}`, ""];
}

function header(now: Date, title: string): string[] {
  return [`Cập nhật lúc ${formatVnDateTime(now)} (giờ VN) — máy tự dựng từ dữ liệu OS, không sửa tay.`, "", `# Tình hình hiện tại — ${oneLine(title)}`, ""];
}

/** Dựng với danh sách dài nhất mà vẫn ≤ SITUATION_MAX_CHARS; không vừa nổi với 1 dòng / danh sách → cắt cứng. */
export function fitSituation(build: (listMax: number) => string, max: number = SITUATION_MAX_CHARS): string {
  for (const size of LIST_SIZES) {
    const text = build(size);
    if (text.length <= max) return text;
  }
  const text = build(1);
  const cut = text.slice(0, max - CUT_MARK.length);
  const at = cut.lastIndexOf("\n");
  return `${(at > max / 2 ? cut.slice(0, at) : cut).trimEnd()}${CUT_MARK}`;
}

const finish = (lines: readonly string[]): string => `${lines.join("\n").trimEnd()}\n`;

export function formatProjectSituation(input: ProjectSituationInput): string {
  const groups = groupItems(input.openItems, input.now);
  return fitSituation((max) =>
    finish([
      ...header(input.now, `Dự án ${input.projectName}`),
      ...checkInSection(input, max),
      ...openCountSection(groups, input.doneCount),
      ...itemSections(groups, max),
      ...feedbackSection(input.feedback, max),
      ...learningSection(input.learning),
    ]),
  );
}

interface ProjectStat {
  project: ProductProjectLine;
  open: number;
  overdue: number;
  atRisk: number;
}

function projectStats(input: ProductSituationInput, groups: ItemGroups): ProjectStat[] {
  const count = (list: readonly SituationItem[], id: string) => list.filter((i) => i.projectId === id).length;
  const open = input.openItems.filter(isOpen);
  return input.projects
    .map((project) => ({ project, open: count(open, project.id), overdue: count(groups.overdue, project.id), atRisk: count(groups.atRisk, project.id) }))
    .sort((a, b) => b.open - a.open || a.project.name.localeCompare(b.project.name, "vi"));
}

function projectsSection(stats: readonly ProjectStat[], max: number): string[] {
  if (stats.length === 0) return [];
  const lines = stats.slice(0, max).map((s) => {
    const parts = [`${s.open} việc mở`, ...(s.overdue > 0 ? [`${s.overdue} trễ`] : []), ...(s.atRisk > 0 ? [`${s.atRisk} rủi ro`] : [])];
    return `- ${short(s.project.name, TITLE_MAX)} — ${parts.join(" · ")} · ${projectStatusLabel(s.project.status)}`;
  });
  return [`## Dự án (${stats.length})`, ...lines, ""];
}

export function formatProductSituation(input: ProductSituationInput): string {
  const groups = groupItems(input.openItems, input.now);
  const stats = projectStats(input, groups);
  const note = input.omittedPrivate
    ? ["Việc ở space không phải ai cũng vào được không ghi ở đây — xem file Tình hình hiện tại trong thư mục dự án.", ""]
    : [];
  return fitSituation((max) =>
    finish([
      ...header(input.now, `Sản phẩm ${input.productName}`),
      ...note,
      ...projectsSection(stats, max),
      ...openCountSection(groups, input.doneCount),
      ...itemSections(groups, max),
      ...feedbackSection(input.feedback, max),
    ]),
  );
}

/** Tóm tắt 1 dòng (ô tóm tắt của file): số việc mở + các nhóm cần chú ý. */
export function situationSummary(items: readonly SituationItem[], now: Date): string {
  const g = groupItems(items, now);
  const open = g.todo + g.inProgress;
  const parts = [
    `${open} việc mở`,
    ...(g.overdue.length > 0 ? [`${g.overdue.length} trễ hạn`] : []),
    ...(g.atRisk.length > 0 ? [`${g.atRisk.length} có rủi ro`] : []),
    ...(g.waiting.length > 0 ? [`${g.waiting.length} chờ người`] : []),
    ...(g.bugs.length > 0 ? [`${g.bugs.length} lỗi`] : []),
  ];
  return `Tình hình lúc ${formatVnDateTime(now)}: ${parts.join(" · ")}`;
}

/** File còn mới (sửa trong SITUATION_MAX_AGE_MS) → không dựng lại. */
export function isSituationFresh(updatedAt: Date | null | undefined, now: Date, maxAgeMs: number = SITUATION_MAX_AGE_MS): boolean {
  return !!updatedAt && now.getTime() - updatedAt.getTime() < maxAgeMs;
}

/** Hạn của việc dạng YYYY-MM-DD: deadline, không có → ngày kết thúc (cột @db.Date → lấy phần ngày UTC). */
export function dueYmdOf(deadline: Date | null, endDate: Date | null): string | null {
  const d = deadline ?? endDate;
  return d ? d.toISOString().slice(0, 10) : null;
}

/** Space "mở" = mọi tài khoản đang dùng (không khoá, không phải ADMIN hệ thống — ADMIN thấy hết) đều là thành viên. */
export function openSpaceIds(memberCounts: readonly { spaceId: string; members: number }[], activeUsers: number): Set<string> {
  if (activeUsers <= 0) return new Set();
  return new Set(memberCounts.filter((c) => c.members >= activeUsers).map((c) => c.spaceId));
}
