import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, type Ymd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { dateOnly } from "@/lib/time-block-queries";
import type { SnapshotPoint } from "@/lib/work-week/progress";

// Snapshot đường tiến độ theo ngày (bảng work_progress_snapshot — 1 dòng / việc / ngày giờ VN). Server-only, gọi SAU khi đã
// kiểm quyền. Ghi theo lô: 1 truy vấn đọc dòng hôm nay → createMany dòng mới + 1 UPDATE … FROM (VALUES …) dòng đổi số.

const CHUNK = 500;
/** Đọc snapshot trước tuần tối đa chừng này ngày (để nối tiếp % vào đầu tuần). */
const LOOKBACK_DAYS = 120;

export interface SnapshotRow {
  itemKey: string;
  percent: number;
  spentMinutes: number;
}

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Ghi điểm ngày `date` cho các việc; dòng đã có cùng số → bỏ qua. Trả số dòng đã tạo / sửa. */
export async function upsertSnapshots(rows: readonly SnapshotRow[], date: Ymd): Promise<number> {
  const unique = [...new Map(rows.map((row) => [row.itemKey, row])).values()];
  if (unique.length === 0) return 0;
  const day = vnDateFromYMD(date);
  let written = 0;
  for (const part of chunks(unique)) {
    const existing = await db.workProgressSnapshot.findMany({
      where: { date: day, itemKey: { in: part.map((row) => row.itemKey) } },
      select: { itemKey: true, percent: true, spentMinutes: true },
    });
    const current = new Map(existing.map((row) => [row.itemKey, row]));
    const creates = part.filter((row) => !current.has(row.itemKey));
    const updates = part.filter((row) => {
      const old = current.get(row.itemKey);
      return old !== undefined && (old.percent !== row.percent || old.spentMinutes !== row.spentMinutes);
    });
    if (creates.length > 0) {
      // skipDuplicates: 2 lần mở tuần cùng lúc không lỗi unique.
      const created = await db.workProgressSnapshot.createMany({
        data: creates.map((row) => ({ itemKey: row.itemKey, date: day, percent: row.percent, spentMinutes: row.spentMinutes })),
        skipDuplicates: true,
      });
      written += created.count;
    }
    if (updates.length > 0) {
      const values = Prisma.join(updates.map((row) => Prisma.sql`(${row.itemKey}, ${row.percent}::int, ${row.spentMinutes}::int)`));
      written += await db.$executeRaw`
        UPDATE "work_progress_snapshot" AS t
        SET "percent" = v."percent", "spentMinutes" = v."spent", "updatedAt" = NOW()
        FROM (VALUES ${values}) AS v("itemKey", "percent", "spent")
        WHERE t."itemKey" = v."itemKey" AND t."date" = ${date}::date`;
    }
  }
  return written;
}

/** Snapshot của các việc trong [from − LOOKBACK, to] (gồm 2 đầu): itemKey → điểm theo ngày. */
export async function loadSnapshots(itemKeys: readonly string[], from: Ymd, to: Ymd): Promise<Map<string, SnapshotPoint[]>> {
  const out = new Map<string, SnapshotPoint[]>();
  const keys = [...new Set(itemKeys)];
  for (const part of chunks(keys)) {
    const rows = await db.workProgressSnapshot.findMany({
      where: {
        itemKey: { in: part },
        date: { gte: vnDateFromYMD(addDays(from, -LOOKBACK_DAYS)), lte: vnDateFromYMD(to) },
      },
      select: { itemKey: true, date: true, percent: true },
      orderBy: [{ itemKey: "asc" }, { date: "asc" }],
    });
    for (const row of rows) {
      const list = out.get(row.itemKey) ?? [];
      list.push({ date: dateOnly(row.date), percent: row.percent });
      out.set(row.itemKey, list);
    }
  }
  return out;
}

/** Mọi snapshot của 1 ngày (để tìm việc có tiến độ đổi trong ngày). */
export async function loadDaySnapshots(date: Ymd, cap = 5000): Promise<{ itemKey: string; percent: number }[]> {
  return db.workProgressSnapshot.findMany({
    where: { date: vnDateFromYMD(date) },
    select: { itemKey: true, percent: true },
    take: cap,
  });
}

/** % của snapshot gần nhất TRƯỚC ngày `date` cho mỗi việc (trong LOOKBACK ngày). */
export async function loadPreviousPercents(itemKeys: readonly string[], date: Ymd): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const keys = [...new Set(itemKeys)];
  for (const part of chunks(keys)) {
    const rows = await db.workProgressSnapshot.findMany({
      where: {
        itemKey: { in: part },
        date: { gte: vnDateFromYMD(addDays(date, -LOOKBACK_DAYS)), lt: vnDateFromYMD(date) },
      },
      select: { itemKey: true, percent: true },
      orderBy: [{ itemKey: "asc" }, { date: "desc" }],
    });
    for (const row of rows) if (!out.has(row.itemKey)) out.set(row.itemKey, row.percent);
  }
  return out;
}
