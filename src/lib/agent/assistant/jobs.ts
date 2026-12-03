// "Lịch việc" của bot trợ lý: việc tự động theo lịch anh Thắng khai trong app Trợ lý OS (tab Lịch việc → ~/.config/tro-ly/lich-viec.json).
// Runner (scripts/tro-ly/runner.ts) đọc file mỗi vòng, việc nào tới giờ thì chạy (1 lần / ngày / người nhận; máy mở trễ thì chạy lúc mở).
// THUẦN — có test. Hợp đồng file (app ghi / runner đọc): xem ScheduledJob; trường lạ được giữ nguyên khi runner ghi lại.

import { OWNER_TITLE, type BriefRecipient, type VnClock } from "./schedule";

/** brief = bản tin sáng · custom = việc tự viết (`instruction`) · nudge-overdue = nhắn riêng từng người có việc quá hạn (chỉ việc của họ). */
export type JobType = "brief" | "custom" | "nudge-overdue";
/** weekdays = thứ 2–6 · daily = hằng ngày · weekly = các thứ trong `weekdays` (1 = thứ 2 … 7 = chủ nhật) · monthly = ngày `monthDay`. */
export type JobRepeat = "weekdays" | "daily" | "weekly" | "monthly";

export interface ScheduledJob {
  id: string;
  name: string;
  enabled: boolean;
  type: JobType;
  repeat: JobRepeat;
  weekdays: number[];
  monthDay: number;
  /** "HH:MM" giờ VN. */
  time: string;
  /** Người nhận (brief / custom). `title` = cách gọi; trống → "anh/chị <username>". Bỏ qua với nudge-overdue. */
  to: { username: string; title: string }[];
  /** custom: việc cần làm (bắt buộc). brief / nudge-overdue: lưu ý thêm (tuỳ chọn). */
  instruction: string;
}

export const JOB_INSTRUCTION_MAX = 2000;
export const BRIEF_JOB_ID = "brief";

const TYPES: readonly JobType[] = ["brief", "custom", "nudge-overdue"];
const REPEATS: readonly JobRepeat[] = ["weekdays", "daily", "weekly", "monthly"];
const ID_RE = /^[a-z0-9-]{1,40}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const USERNAME_RE = /^[A-Za-z0-9._-]{1,50}$/;

type Raw = Record<string, unknown>;
const isRaw = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function parseRecipients(v: unknown): ScheduledJob["to"] {
  if (!Array.isArray(v)) return [];
  return v.filter(isRaw).flatMap((r) => {
    const username = str(r.username, 50);
    return USERNAME_RE.test(username) ? [{ username, title: str(r.title, 60) }] : [];
  });
}

/** 1 việc trong file → ScheduledJob, sai / thiếu thứ bắt buộc → null. */
function parseJob(v: unknown): ScheduledJob | null {
  if (!isRaw(v)) return null;
  const id = str(v.id, 40);
  const name = str(v.name, 80);
  const type = v.type as JobType;
  const repeat = v.repeat as JobRepeat;
  const time = str(v.time, 5);
  if (!ID_RE.test(id) || !name || !TYPES.includes(type) || !REPEATS.includes(repeat) || !TIME_RE.test(time)) return null;
  const weekdays = Array.isArray(v.weekdays) ? [...new Set(v.weekdays.filter((d): d is number => Number.isInteger(d) && d >= 1 && d <= 7))] : [];
  if (repeat === "weekly" && weekdays.length === 0) return null;
  const monthDay = Number.isInteger(v.monthDay) ? Math.min(31, Math.max(1, v.monthDay as number)) : 1;
  const instruction = str(v.instruction, JOB_INSTRUCTION_MAX);
  if (type === "custom" && !instruction) return null;
  const to = parseRecipients(v.to);
  if (type !== "nudge-overdue" && to.length === 0) return null;
  return { id, name, enabled: v.enabled !== false, type, repeat, weekdays, monthDay, time, to, instruction };
}

/** Nội dung lich-viec.json → việc hợp lệ (việc sai bị bỏ qua) + đã tạo bản tin mặc định chưa. */
export function parseJobs(raw: string | undefined): { seeded: boolean; jobs: ScheduledJob[] } {
  if (!raw) return { seeded: false, jobs: [] };
  try {
    const file: unknown = JSON.parse(raw);
    if (!isRaw(file)) return { seeded: false, jobs: [] };
    const jobs = Array.isArray(file.jobs) ? file.jobs.map(parseJob).filter((j): j is ScheduledJob => j !== null) : [];
    return { seeded: file.seeded === true, jobs };
  } catch {
    return { seeded: false, jobs: [] };
  }
}

/** Bản tin sáng mặc định (từ cấu hình cũ QMS_BRIEF_TO / QMS_BRIEF_AT / QMS_BRIEF_OFF). */
export function defaultBriefJob(recipients: readonly BriefRecipient[], time: string, enabled: boolean): ScheduledJob {
  return {
    id: BRIEF_JOB_ID,
    name: "Bản tin sáng",
    enabled,
    type: "brief",
    repeat: "weekdays",
    weekdays: [1, 2, 3, 4, 5],
    monthDay: 1,
    time: TIME_RE.test(time) ? time : "08:00",
    to: recipients.map((r) => ({ username: r.username, title: r.isOwner ? OWNER_TITLE : r.title })),
    instruction: "",
  };
}

/**
 * Lần đầu (file chưa có, hoặc app tạo file mà chưa có bản tin mặc định): thêm `brief` lên đầu + seeded = true, giữ nguyên mọi việc /
 * trường khác. Đã seeded (kể cả khi anh Thắng đã xoá bản tin) → null (không đụng).
 */
export function seedJobsFile(existingRaw: string | undefined, brief: ScheduledJob): string | null {
  let file: Raw = {};
  if (existingRaw) {
    try {
      const parsed: unknown = JSON.parse(existingRaw);
      if (isRaw(parsed)) file = parsed;
    } catch {
      file = {};
    }
  }
  if (file.seeded === true) return null;
  const jobs = Array.isArray(file.jobs) ? file.jobs : [];
  const hasBrief = jobs.some((j) => isRaw(j) && j.id === BRIEF_JOB_ID);
  return JSON.stringify({ ...file, version: 1, seeded: true, jobs: hasBrief ? jobs : [brief, ...jobs] }, null, 2);
}

const daysInMonth = (day: string): number => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/** Hôm nay có phải ngày chạy của việc không (theo lịch lặp). */
function isRunDay(job: ScheduledJob, clock: VnClock): boolean {
  const iso = clock.weekday === 0 ? 7 : clock.weekday;
  switch (job.repeat) {
    case "daily":
      return true;
    case "weekdays":
      return iso <= 5;
    case "weekly":
      return job.weekdays.includes(iso);
    case "monthly": {
      const dom = Number(clock.day.slice(8, 10));
      const last = daysInMonth(clock.day);
      return dom === Math.min(job.monthDay, last);
    }
  }
}

/** Việc bật, hôm nay là ngày chạy, đã tới giờ, và chưa chạy hôm nay (`lastDay`) — máy mở trễ trong ngày vẫn chạy. */
export const isJobDue = (job: ScheduledJob, clock: VnClock, lastDay: string | undefined): boolean =>
  job.enabled && isRunDay(job, clock) && clock.hhmm >= job.time && lastDay !== clock.day;

/** Người nhận của việc (brief / custom): chủ luôn gọi OWNER_TITLE; thiếu cách gọi → "anh/chị <username>"; bỏ trùng (giữ lần đầu). */
export function jobRecipients(job: ScheduledJob, ownerUsername: string): BriefRecipient[] {
  return job.to
    .filter((r, i, all) => all.findIndex((x) => x.username === r.username) === i)
    .map((r) =>
      r.username === ownerUsername
        ? { username: r.username, title: OWNER_TITLE, isOwner: true }
        : { username: r.username, title: r.title || `anh/chị ${r.username}`, isOwner: false },
    );
}
