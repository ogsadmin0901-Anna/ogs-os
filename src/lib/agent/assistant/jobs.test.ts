import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultBriefJob, isJobDue, jobRecipients, parseJobs, seedJobsFile, type ScheduledJob } from "./jobs";
import { OWNER_TITLE } from "./schedule";

const job = (over: Partial<ScheduledJob> = {}): ScheduledJob => ({
  id: "bao-cao-tuan",
  name: "Báo cáo tuần",
  enabled: true,
  type: "custom",
  repeat: "weekly",
  weekdays: [5],
  monthDay: 1,
  time: "17:00",
  to: [{ username: "thangdang", title: "" }],
  instruction: "Báo cáo tuần",
  ...over,
});
// 2026-11-06 là thứ 6; 2026-11-30 thứ 2; 2026-02-28 thứ 7 (ngày cuối tháng 2).
const at = (day: string, weekday: number, hhmm: string) => ({ day, weekday, hhmm });

test("isJobDue: hằng tuần đúng thứ + từ giờ hẹn, 1 lần / ngày", () => {
  assert.equal(isJobDue(job(), at("2026-11-06", 5, "16:59"), undefined), false);
  assert.equal(isJobDue(job(), at("2026-11-06", 5, "17:00"), undefined), true);
  assert.equal(isJobDue(job(), at("2026-11-06", 5, "22:00"), "2026-11-06"), false);
  assert.equal(isJobDue(job(), at("2026-11-05", 4, "18:00"), undefined), false);
  assert.equal(isJobDue(job({ enabled: false }), at("2026-11-06", 5, "18:00"), undefined), false);
  // Chủ nhật = 7 (ISO) dù VnClock.weekday = 0.
  assert.equal(isJobDue(job({ weekdays: [7] }), at("2026-11-08", 0, "18:00"), undefined), true);
});

test("isJobDue: thứ 2–6 / hằng ngày", () => {
  const weekdays = job({ repeat: "weekdays", time: "08:00" });
  assert.equal(isJobDue(weekdays, at("2026-11-07", 6, "09:00"), undefined), false);
  assert.equal(isJobDue(weekdays, at("2026-11-06", 5, "09:00"), undefined), true);
  assert.equal(isJobDue(job({ repeat: "daily", time: "08:00" }), at("2026-11-07", 6, "09:00"), undefined), true);
});

test("isJobDue: hằng tháng — đúng ngày; ngày 31 ở tháng ngắn = ngày cuối tháng", () => {
  const monthly = job({ repeat: "monthly", monthDay: 1, time: "09:00" });
  assert.equal(isJobDue(monthly, at("2026-12-01", 2, "09:30"), undefined), true);
  assert.equal(isJobDue(monthly, at("2026-12-02", 3, "09:30"), undefined), false);
  const endOfMonth = job({ repeat: "monthly", monthDay: 31, time: "09:00" });
  assert.equal(isJobDue(endOfMonth, at("2026-02-28", 6, "10:00"), undefined), true);
  assert.equal(isJobDue(endOfMonth, at("2026-11-30", 1, "10:00"), undefined), true);
  assert.equal(isJobDue(endOfMonth, at("2026-12-30", 3, "10:00"), undefined), false);
});

test("parseJobs: bỏ việc sai (id, giờ, loại…), chuẩn hoá trường", () => {
  const raw = JSON.stringify({
    version: 1,
    seeded: true,
    jobs: [
      { ...job(), extra: "giữ khi ghi lại" },
      { ...job({ id: "Sai Id" }) },
      { ...job({ id: "gio-sai", time: "25:00" }) },
      { ...job({ id: "loai-sai" }), type: "xyz" },
      { ...job({ id: "khong-ngay", weekdays: [] }) },
      { ...job({ id: "khong-lam-gi", instruction: "  " }) },
      { ...job({ id: "nhac", type: "nudge-overdue", to: [], instruction: "" }) },
    ],
  });
  const parsed = parseJobs(raw);
  assert.equal(parsed.seeded, true);
  assert.deepEqual(parsed.jobs.map((j) => j.id), ["bao-cao-tuan", "nhac"]);
  assert.deepEqual(parseJobs("không phải json"), { seeded: false, jobs: [] });
  assert.deepEqual(parseJobs(undefined), { seeded: false, jobs: [] });
});

test("seedJobsFile: chưa có file / chưa seeded → thêm bản tin sáng lên đầu, giữ việc + trường khác; đã seeded → null", () => {
  const brief = defaultBriefJob([{ username: "thangdang", title: OWNER_TITLE, isOwner: true }], "08:00", true);
  const fresh = JSON.parse(seedJobsFile(undefined, brief) ?? "{}");
  assert.equal(fresh.seeded, true);
  assert.equal(fresh.jobs[0].id, "brief");
  const appMade = JSON.stringify({ version: 1, jobs: [{ ...job(), extra: 1 }], note: "x" });
  const merged = JSON.parse(seedJobsFile(appMade, brief) ?? "{}");
  assert.deepEqual(merged.jobs.map((j: { id: string }) => j.id), ["brief", "bao-cao-tuan"]);
  assert.equal(merged.jobs[1].extra, 1);
  assert.equal(merged.note, "x");
  assert.equal(seedJobsFile(JSON.stringify({ version: 1, seeded: true, jobs: [] }), brief), null);
});

test("jobRecipients: chủ luôn gọi 'anh Thắng đẹp trai'; thiếu cách gọi → anh/chị + username; bỏ trùng", () => {
  const recipients = jobRecipients(
    job({ to: [{ username: "binh.lt", title: "anh Bình" }, { username: "thangdang", title: "sếp" }, { username: "lan", title: "" }, { username: "lan", title: "chị Lan" }] }),
    "thangdang",
  );
  assert.deepEqual(recipients, [
    { username: "binh.lt", title: "anh Bình", isOwner: false },
    { username: "thangdang", title: OWNER_TITLE, isOwner: true },
    { username: "lan", title: "anh/chị lan", isOwner: false },
  ]);
});
