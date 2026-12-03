import "server-only";
import { ActionError } from "@/lib/action-error";

// Kiểm tra id nhận từ client. Server action là endpoint public: kiểu `string` của TypeScript không chặn gì lúc chạy.
// findFirst / findMany / count / updateMany / deleteMany nhận cả filter object ở chỗ của chuỗi, nên
// `{ not: "" }` hay `{ in: [...] }` gửi vào chỗ id sẽ khớp nhiều dòng. Id hợp lệ là chuỗi 1–40 ký tự
// (id thật là cuid2 24 ký tự, cột VarChar(30)). Server-only: KHÔNG "use server" nên không export nào thành endpoint.

export const ID_MAX_LENGTH = 40;
/** Số id tối đa trong 1 mảng (bulk / reorder) khi người gọi không đặt giới hạn riêng. */
export const ID_ARRAY_MAX = 1000;

/** Chuỗi 1–40 ký tự. Không throw. */
export function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= ID_MAX_LENGTH;
}

/** Trả id nếu hợp lệ. Nếu không, ném ActionError(`${label} không hợp lệ`). */
export function assertId(id: unknown, label = "id"): string {
  if (!isId(id)) throw new ActionError(`${label} không hợp lệ`);
  return id;
}

/**
 * Dùng cho FK trong bản vá (patch): undefined → undefined (giữ nguyên), null hoặc "" → null (gỡ liên kết),
 * giá trị khác phải là id hợp lệ.
 */
export function assertOptionalId(id: unknown, label = "id"): string | null | undefined {
  if (id === undefined) return undefined;
  if (id === null || id === "") return null;
  return assertId(id, label);
}

/**
 * Mảng id: mọi phần tử phải là id hợp lệ, tối đa `max` phần tử.
 * Trả mảng đã bỏ trùng, giữ thứ tự lần xuất hiện đầu, nên `count === ids.length` so sánh được.
 */
export function assertIdArray(ids: unknown, max = ID_ARRAY_MAX, label = "Danh sách id"): string[] {
  if (!Array.isArray(ids)) throw new ActionError(`${label} không hợp lệ`);
  if (ids.length > max) throw new ActionError(`${label}: tối đa ${max} mục`);
  // Array.from (không phải .map): phần tử rỗng của mảng thưa cũng đi qua assertId.
  return [...new Set(Array.from(ids, (id: unknown) => assertId(id, label)))];
}
