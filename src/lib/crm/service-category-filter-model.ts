// Bộ lọc deal theo Service Category (OGS-98) — dùng chung cho Pipeline và tab Deal của hồ sơ khách. Nguồn lựa chọn duy nhất là
// danh mục Service Category của space CRM (src/actions/crm-service-categories.ts). Logic thuần, có test cạnh file.

/** Giá trị lọc "deal chưa có Service Category". */
export const NO_SERVICE_CATEGORY = "__none";

export interface ServiceCategoryLike {
  id: string;
  name: string;
  active: boolean;
}

export interface FilterOption {
  value: string;
  label: string;
}

/** Chữ hiển thị của bộ lọc — màn đã dịch (i18n) truyền nhãn theo ngôn ngữ; mặc định tiếng Việt. */
export interface ServiceCategoryFilterLabels {
  none: string;
  inactive: (name: string) => string;
}

export const DEFAULT_SERVICE_CATEGORY_FILTER_LABELS: ServiceCategoryFilterLabels = {
  none: "(Chưa có)",
  inactive: (name) => `${name} (ngừng dùng)`,
};

/**
 * Lựa chọn của bộ lọc, giữ thứ tự danh mục: "(Chưa có)" + dịch vụ đang dùng + dịch vụ đã ngừng dùng nhưng còn deal gắn
 * (`usedIds`) — để vẫn lọc được deal cũ, ghi "(ngừng dùng)". Dịch vụ ngừng dùng không còn deal nào → ẩn.
 */
export function serviceCategoryFilterOptions(
  categories: readonly ServiceCategoryLike[],
  usedIds: Iterable<string | null | undefined>,
  labels: ServiceCategoryFilterLabels = DEFAULT_SERVICE_CATEGORY_FILTER_LABELS,
): FilterOption[] {
  const used = new Set<string>();
  for (const id of usedIds) if (id) used.add(id);
  return [
    { value: NO_SERVICE_CATEGORY, label: labels.none },
    ...categories
      .filter((c) => c.active || used.has(c.id))
      .map((c) => ({ value: c.id, label: c.active ? c.name : labels.inactive(c.name) })),
  ];
}

/** Deal có khớp bộ lọc không. Chưa chọn gì = khớp mọi deal. */
export function matchesServiceCategory(selected: readonly string[], serviceCategoryId: string | null | undefined): boolean {
  return selected.length === 0 || selected.includes(serviceCategoryId || NO_SERVICE_CATEGORY);
}
