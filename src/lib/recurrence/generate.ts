import "server-only";
import { vnToday } from "@/lib/calendar-time";
import { generateRecurringTasks, loadHolidays, type GenerateResult } from "@/lib/recurrence/recurrence-server";
import { generateEcomOps } from "@/lib/ecom-ops/ecom-ops-server";

// OGS-215 — HÀM SINH KỲ HIỆN TẠI (một chỗ gọi): việc lặp (W04) + mẫu "E-commerce · Vận hành" theo bảng bật tắt của nhãn.
// Kích hoạt: cùng nhịp quét nhắc việc (src/lib/work-item-reminder.ts — lần tải trang bất kỳ, tối đa 1 lần / phút; ở đây giãn thêm tối đa
// 1 lần / 10 phút mỗi tiến trình) + nút "Sinh kỳ này" (src/actions/ecom-ops.ts — chạy ngay cho 1 nhãn). Sau này gắn lịch chạy hằng sáng chỉ
// cần gọi runPeriodGeneration — không phải sửa hàm sinh. Chạy nhiều lần / nhiều tiến trình cùng lúc vẫn không ra trùng (UNIQUE dedupe_key).

const SWEEP_EVERY_MS = 10 * 60_000;
let lastRunMs = 0;
let running: Promise<GenerateResult> | null = null;

/** Có nên chạy lần quét này không — giữ mốc ngay khi trả true. */
export function claimPeriodGeneration(nowMs: number = Date.now()): boolean {
  if (running || nowMs - lastRunMs < SWEEP_EVERY_MS) return false;
  lastRunMs = nowMs;
  return true;
}

/**
 * Sinh kỳ hiện tại cho mọi việc lặp + mọi nhãn bật mẫu (`brandId` → chỉ 1 nhãn). Lỗi chỉ ghi log (lần quét nền không làm hỏng trang);
 * `throwOnError` cho nút "Sinh kỳ này" báo lỗi lên màn hình.
 */
export async function runPeriodGeneration(now: Date = new Date(), opts: { brandId?: string; throwOnError?: boolean } = {}): Promise<GenerateResult> {
  const run = async (): Promise<GenerateResult> => {
    const holidays = await loadHolidays(vnToday(now));
    const a = await generateRecurringTasks(now, { holidays, brandId: opts.brandId });
    const b = await generateEcomOps(now, { holidays, brandId: opts.brandId });
    return { created: a.created + b.created, skipped: a.skipped + b.skipped };
  };
  if (opts.throwOnError) return run();
  try {
    running = run();
    return await running;
  } catch (err) {
    console.error("[period-generation]", err);
    return { created: 0, skipped: 0 };
  } finally {
    running = null;
  }
}
