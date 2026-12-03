// Sản phẩm của 1 sự kiện trên Calendar (TimeBlock) — owner 2026-10-28: "các log event trong calendar phải có thêm gắn vào
// product nào để Tab Theo sản phẩm cũng show các công việc đó ra". THUẦN (client + server dùng chung).
//
// 1 NGUỒN SỰ THẬT:
//  - Sự kiện GẮN VIỆC (workItemId; khối subtask luôn mang workItemId = việc cha): sản phẩm = sản phẩm của việc, chưa gắn
//    thì của việc cha (Epic) — đúng luật "việc thuộc sản phẩm" của tab Theo sản phẩm (productItemWhere). Cột
//    TimeBlock.productId luôn NULL → đổi sản phẩm của việc thì mọi sự kiện của việc đi theo, không lệch.
//  - Sự kiện TỰ DO (không gắn việc): TimeBlock.productId do người tạo / sửa chọn (bỏ trống = không thuộc sản phẩm nào).
// Test: time-block-product.test.ts.

export interface BlockProductRef {
  id: string;
  name: string;
}

/** Việc gắn khối + việc cha của nó (chỉ cần sản phẩm). */
export interface ProductHolder<P> {
  product: P | null;
  parent: { product: P | null } | null;
}

/** Sản phẩm của 1 việc: của chính nó, không có thì của việc cha. */
export function taskProduct<P>(item: ProductHolder<P> | null | undefined): P | null {
  if (!item) return null;
  return item.product ?? item.parent?.product ?? null;
}

/** Sản phẩm hiệu lực của 1 khối: gắn việc → theo việc; tự do → sản phẩm đã chọn. */
export function effectiveBlockProduct<P>(block: { product: P | null; workItem: ProductHolder<P> | null }): P | null {
  return block.workItem ? taskProduct(block.workItem) : block.product;
}

/**
 * Giá trị LƯU vào TimeBlock.productId. Gắn việc → luôn null (sản phẩm theo việc). Tự do → `chosen`; undefined = giữ nguyên
 * `current` (sửa 1 phần như kéo đổi giờ) — riêng khi vừa gỡ việc mà không gửi sản phẩm thì `current` vẫn là null.
 */
export function storedBlockProductId(
  linked: boolean,
  chosen: string | null | undefined,
  current: string | null = null,
): string | null {
  if (linked) return null;
  return chosen === undefined ? current : chosen;
}

/**
 * Người xem thấy 1 sự kiện (ngoài lưới Lịch của chính họ) khi: là chủ / người tham gia, hoặc xem được lịch của chủ / 1 người
 * tham gia (cùng space hoặc Admin — `viewable`) — đúng luật đọc lịch người khác của Calendar. Sự kiện riêng của người không
 * chung space với người xem không bao giờ lộ ra.
 */
export function canSeeEventOf(
  event: { userId: string; attendeeIds: readonly string[] },
  viewerId: string,
  viewable: ReadonlySet<string>,
): boolean {
  const people = [event.userId, ...event.attendeeIds];
  return people.includes(viewerId) || people.some((id) => viewable.has(id));
}
