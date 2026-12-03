// Ô Product ở form "Thêm vào Discovery": logic thuần, dùng chung client + server (không import db).

/**
 * Space phát triển (FEEDBACK_SPACE_KEY) chỉ làm cho chính phần mềm này → không hỏi Product.
 * Các space Discovery khác (vd Execution) làm cho nhiều sản phẩm → hỏi Product.
 */
export function feedbackAsksProduct(spaceKey: string, devSpaceKey: string): boolean {
  return spaceKey.trim().toUpperCase() !== devSpaceKey.trim().toUpperCase();
}

/** Product chỉ áp cho User Story ở space có hỏi Product; còn lại bỏ qua (null). Rỗng = không chọn. */
export function feedbackProductInput(asksProduct: boolean, feedbackType: string, productId: unknown): unknown {
  if (!asksProduct || feedbackType !== "US") return null;
  return productId === "" || productId === undefined ? null : productId;
}
