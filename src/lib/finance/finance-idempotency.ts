// Chống bấm Lưu 2 lần / mạng gửi lại khi tạo Hóa đơn (Nhập Thu) và Khoản chi (Nhập Chi) — OGS-203 AC2. THUẦN (nhận hàm đọc / tạo) để test
// được không cần DB: finance-idempotency.test.ts.
//
// Form sinh 1 mã client_request_id (UUID) khi mở và gửi kèm MỌI lần bấm Lưu của lần nhập đó. Cột client_request_id UNIQUE ở DB:
//  1. Đã có bản ghi mang mã này → trả bản ghi đó (không tạo thêm, không cấp mã INV / EXP mới).
//  2. Chưa có → tạo trong 1 giao dịch (cấp mã chứng từ trong cùng giao dịch). 2 lần gửi chạy song song: lần sau vấp UNIQUE → giao dịch của
//     nó quay lui (số bộ đếm cũng quay lại — không tốn mã) → đọc lại và trả bản ghi của lần trước.
// Không có mã (lời gọi cũ) → tạo bình thường.

export interface CreateOnceResult<T> {
  row: T;
  /** true = mã đã dùng, trả lại bản ghi cũ. */
  reused: boolean;
}

export async function createOnce<T>(opts: {
  requestId: string | null;
  find: (requestId: string) => Promise<T | null>;
  create: () => Promise<T>;
  /** Lỗi trùng khoá UNIQUE (Prisma P2002). */
  isUniqueViolation: (err: unknown) => boolean;
}): Promise<CreateOnceResult<T>> {
  const { requestId } = opts;
  if (requestId) {
    const existing = await opts.find(requestId);
    if (existing) return { row: existing, reused: true };
  }
  try {
    return { row: await opts.create(), reused: false };
  } catch (err) {
    if (!requestId || !opts.isUniqueViolation(err)) throw err;
    const existing = await opts.find(requestId);
    if (!existing) throw err;
    return { row: existing, reused: true };
  }
}

/** Prisma P2002 (trùng UNIQUE) — nhận cả lỗi giả trong test (object có code). */
export function isUniqueViolationError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "P2002";
}
