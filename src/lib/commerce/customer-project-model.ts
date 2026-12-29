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

// ---------- OGS-356: PRJ của khách gộp 2 nguồn ----------

/** 1 dòng nguồn PRJ của khách: liên kết khách–dự án (crm_customer_project) hoặc phụ lục (annexes.client_id → project_id). */
export interface CustomerProjectSource {
  customerId: string;
  projectId: string | null | undefined;
}

/**
 * Gộp PRJ của từng khách từ nhiều nguồn (spec OGS-356 mục 6): liên kết khách–dự án trước, rồi phụ lục; bỏ trùng, bỏ dòng chưa cấp PRJ,
 * giữ thứ tự gặp đầu tiên. Khách không có dự án nào → không có khoá. Lớp DB: getCustomerProjects (customer-projects-server.ts).
 */
export function mergeCustomerProjects(...sources: readonly (readonly CustomerProjectSource[])[]): Record<string, string[]> {
  const links: { customerId: string; projectId: string }[] = [];
  for (const list of sources) for (const s of list) if (s.projectId) links.push({ customerId: s.customerId, projectId: s.projectId });
  return buildCustomerProjectMap(links);
}
