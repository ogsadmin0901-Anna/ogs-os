// OGS-292: ô Dự án của hồ sơ Vận hành thương mại chỉ nhận dự án ĐÃ GẮN với khách của hồ sơ (liên kết khách–dự án crm_customer_project).
// Thay quy tắc cũ OGS-80 mục 12 (khách / dự án chọn độc lập). Hồ sơ cũ đang lệch giữ nguyên dữ liệu, chỉ hiện cảnh báo tới khi người sửa.
// THUẦN — dùng ở form (client) lẫn action (server). Test: customer-project-model.test.ts.

/** Dự án đã gắn của từng khách: customerId → danh sách projectId. */
export type CustomerProjectMap = Readonly<Record<string, readonly string[]>>;

/** Gom các liên kết khách–dự án thành bảng tra theo khách (bỏ trùng, giữ thứ tự gặp đầu tiên). */
export function buildCustomerProjectMap(links: readonly { customerId: string; projectId: string }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const { customerId, projectId } of links) {
    const list = (out[customerId] ??= []);
    if (!list.includes(projectId)) list.push(projectId);
  }
  return out;
}

/** Dự án `projectId` đã gắn với khách `customerId`? Thiếu khách / dự án → false. */
export function isProjectOfCustomer(map: CustomerProjectMap, customerId: string | null | undefined, projectId: string | null | undefined): boolean {
  if (!customerId || !projectId) return false;
  return (map[customerId] ?? []).includes(projectId);
}

/** Lựa chọn của ô Dự án: chưa chọn khách → trống; đã chọn → chỉ dự án đã gắn với khách đó (giữ thứ tự của `projects`). */
export function projectOptionsForCustomer<T extends { value: string }>(projects: readonly T[], map: CustomerProjectMap, customerId: string): T[] {
  if (!customerId) return [];
  const mine = new Set(map[customerId] ?? []);
  return projects.filter((p) => mine.has(p.value));
}

/** Đổi khách: giữ dự án đang chọn nếu dự án thuộc khách mới, không thì xoá (""). */
export function projectAfterCustomerChange(map: CustomerProjectMap, nextCustomerId: string, currentProjectId: string): string {
  return isProjectOfCustomer(map, nextCustomerId, currentProjectId) ? currentProjectId : "";
}

/**
 * Hồ sơ đang lệch: có cả khách lẫn dự án nhưng dự án không gắn với khách (dữ liệu cũ trước OGS-292). Chỉ để hiện cảnh báo
 * "Dự án không thuộc khách này" — không tự đổi dữ liệu.
 */
export function isProjectMismatch(map: CustomerProjectMap, customerId: string | null | undefined, projectId: string | null | undefined): boolean {
  return !!customerId && !!projectId && !isProjectOfCustomer(map, customerId, projectId);
}
