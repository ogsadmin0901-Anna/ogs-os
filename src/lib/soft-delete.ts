import { AsyncLocalStorage } from "node:async_hooks";

// OGS-374 — đường BỎ lọc xoá mềm (luật: src/lib/soft-delete-model.ts). Mọi truy vấn qua `db` ẩn việc / dự án đã xoá; riêng trang Đã xoá,
// hàm khôi phục và trang báo "Đã xoá" của CEO chạy trong runIncludingDeleted để đọc được dòng đã xoá (luật Riêng tư vẫn áp).
// Test rà (src/lib/soft-delete-audit.test.ts) giới hạn file được gọi — chỗ gọi phải kiểm "là CEO V6.3" trước.

const KEY = Symbol.for("ogs-os.soft-delete-include-deleted");
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<true> | undefined>;
const storage = (g[KEY] ??= new AsyncLocalStorage<true>());

/** Chạy `fn` mà mọi truy vấn qua `db` thấy cả việc / dự án đã xoá mềm. Truy vấn Prisma chỉ chạy khi được `await` → `await` ngay
 *  trong ngữ cảnh (kể cả khi `fn` trả thẳng truy vấn chưa chạy). */
export function runIncludingDeleted<T>(fn: () => PromiseLike<T>): Promise<T> {
  return storage.run(true, async () => await fn());
}

/** Đang ở trong runIncludingDeleted không (client `db` bỏ lọc xoá mềm). */
export function isIncludingDeleted(): boolean {
  return storage.getStore() === true;
}
