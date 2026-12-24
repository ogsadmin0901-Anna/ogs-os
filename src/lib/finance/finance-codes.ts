import type { Prisma } from "@prisma/client";
import { vnParts } from "@/lib/vn-time";

// Mã chứng từ Finance (OGS-69 spec mục 6): CON### · VEN### · INV-YYYY-### · EXP-YYYY-#### · BNK-YYYY-#### · MAT-#### (OGS-250 — dòng
// khớp của Đối soát ngân hàng, không có năm).
//  - Bộ đếm fin_code_counter(key PK) — ĐẾM CHUNG toàn hệ thống, không theo năm, không theo space, không reset (xoá bản ghi không
//    trả số).
//  - Cấp số bằng 1 lệnh INSERT … ON CONFLICT DO UPDATE SET value = value + 1 RETURNING value, chạy TRONG giao dịch tạo bản ghi:
//    lệnh khoá dòng bộ đếm tới hết giao dịch nên 2 người tạo cùng lúc nhận 2 số khác nhau; giao dịch lỗi thì số quay lại.
//  - YYYY = năm của NGÀY TẠO bản ghi (giờ VN), không phải ngày chứng từ → mã luôn tăng dần. Đổi sang năm chứng từ: chỉ đổi
//    tham số `at` ở nơi gọi.
//  - Đệm 0 tới 3 (CON / VEN / INV) hoặc 4 chữ số (EXP / BNK / MAT); vượt độ dài thì in đủ số, không cắt.
// Không import db / "server-only": dùng được ở action (server), script dữ liệu giả và test.

export const FIN_CODE_KEYS = ["CON", "VEN", "INV", "EXP", "BNK", "MAT"] as const;
export type FinCodeKey = (typeof FIN_CODE_KEYS)[number];

const PAD: Record<FinCodeKey, number> = { CON: 3, VEN: 3, INV: 3, EXP: 4, BNK: 4, MAT: 4 };
const WITH_YEAR: Record<FinCodeKey, boolean> = { CON: false, VEN: false, INV: true, EXP: true, BNK: true, MAT: false };

/** Mã từ số thứ tự + thời điểm tạo: formatFinanceCode("INV", 42, 2027-01-01) → "INV-2027-042". */
export function formatFinanceCode(key: FinCodeKey, value: number, at: Date): string {
  const seq = String(value).padStart(PAD[key], "0");
  if (key === "MAT") return `MAT-${seq}`;
  return WITH_YEAR[key] ? `${key}-${vnParts(at).year}-${seq}` : `${key}${seq}`;
}

/** Phần giao dịch Prisma cần cho bộ đếm (để test được bằng tx giả). */
export type CounterTx = Pick<Prisma.TransactionClient, "$queryRaw">;

/** Tăng bộ đếm `key` thêm 1, trả số mới (bắt đầu từ 1). Gọi trong giao dịch tạo bản ghi. */
export async function bumpFinanceCounter(tx: CounterTx, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "fin_code_counter" ("key", "value", "updatedAt")
    VALUES (${key}, 1, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = "fin_code_counter"."value" + 1, "updatedAt" = now()
    RETURNING "value"`;
  return Number(rows[0].value);
}

/** Mã mới kế tiếp cho loại `key` — gọi TRONG giao dịch tạo bản ghi. `at` = thời điểm tạo (mặc định bây giờ). */
export async function nextFinanceCode(tx: CounterTx, key: FinCodeKey, at: Date = new Date()): Promise<string> {
  return formatFinanceCode(key, await bumpFinanceCounter(tx, key), at);
}

/**
 * OGS-249: đẩy bộ đếm `key` lên ÍT NHẤT `atLeast` (không kéo lùi) — sau khi nhập hóa đơn giữ mã của file (INV-YYYY-NNN), để mã Nhập Thu
 * cấp sau không trùng mã đã nhập. Gọi TRONG giao dịch ghi.
 */
export async function raiseFinanceCounter(tx: CounterTx, key: FinCodeKey, atLeast: number): Promise<void> {
  await tx.$queryRaw`
    INSERT INTO "fin_code_counter" ("key", "value", "updatedAt")
    VALUES (${key}, ${atLeast}, now())
    ON CONFLICT ("key") DO UPDATE SET "value" = GREATEST("fin_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()
    RETURNING "value"`;
}
