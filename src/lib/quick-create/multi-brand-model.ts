// OGS-332: ô Nhãn chọn nhiều nhãn khi tạo việc cho khách (hộp Tạo việc ở Clients + form Tạo task trong hồ sơ khách). Mỗi nhãn được tick
// ra 1 việc riêng, đi qua đúng hàm tạo hiện có; các ô khác sao y. Không tick nhãn nào → 1 việc không gắn nhãn (OGS-354). Một nhãn lỗi
// không chặn các nhãn khác — kết quả trả theo từng nhãn (mã việc hoặc lỗi).

/** Nhãn của 1 lần tạo: id nhãn, hoặc null = việc không gắn nhãn. */
export type BrandRun = string | null;

/** Danh sách nhãn đã tick (bỏ trùng, giữ thứ tự) → các lần tạo. Không tick nhãn nào → đúng 1 lần tạo không gắn nhãn. */
export function brandRuns(brandIds: readonly string[]): BrandRun[] {
  const ids = uniqueBrandIds(brandIds);
  return ids.length ? ids : [null];
}

/** Bỏ id rỗng / trùng, giữ thứ tự tick. */
export function uniqueBrandIds(brandIds: readonly string[]): string[] {
  return [...new Set(brandIds.filter((id) => !!id))];
}

/** Tick thêm 1 nhãn (vd nhãn vừa "Thêm nhãn") — đã có thì giữ nguyên. */
export function withBrandId(brandIds: readonly string[], brandId: string): string[] {
  return uniqueBrandIds([...brandIds, brandId]);
}

/** Bật / tắt 1 nhãn trong danh sách tick. */
export function toggleBrandId(brandIds: readonly string[], brandId: string): string[] {
  return brandIds.includes(brandId) ? brandIds.filter((id) => id !== brandId) : withBrandId(brandIds, brandId);
}

/**
 * Khoá chống trùng của 1 nhãn (hộp Tạo việc): khoá của lần mở hộp + id nhãn → bấm Tạo lại sau khi 1 nhãn lỗi không sinh trùng việc cho
 * nhãn đã tạo xong. Không gắn nhãn → giữ khoá của hộp như cũ. Khoá chỉ gồm chữ / số / "-_:." (khớp normalizeIdempotencyKey).
 */
export function brandIdempotencyKey(baseKey: string, brandId: BrandRun): string {
  return brandId ? `${baseKey}:${brandId}` : baseKey;
}

export type BrandOutcome<T> = { brandId: BrandRun; ok: true; value: T } | { brandId: BrandRun; ok: false; error: unknown };

/**
 * Tạo lần lượt cho từng nhãn (tuần tự — mã việc tăng đúng thứ tự tick, không tranh nhau số). Nhãn nào lỗi thì ghi lỗi của nhãn đó và
 * tạo tiếp nhãn sau.
 */
export async function createPerBrand<T>(runs: readonly BrandRun[], create: (brandId: BrandRun) => Promise<T>): Promise<BrandOutcome<T>[]> {
  const out: BrandOutcome<T>[] = [];
  for (const brandId of runs) {
    try {
      out.push({ brandId, ok: true, value: await create(brandId) });
    } catch (error) {
      out.push({ brandId, ok: false, error });
    }
  }
  return out;
}

export interface BrandSummary<T> {
  created: { brandId: BrandRun; value: T }[];
  failed: { brandId: BrandRun; error: unknown }[];
  /** Nhãn còn tick sau lần tạo này: chỉ các nhãn lỗi (nhãn đã tạo xong tự bỏ tick → bấm Tạo lại chỉ tạo cho nhãn lỗi). */
  remainingBrandIds: string[];
}

export function summarizeBrandOutcomes<T>(outcomes: readonly BrandOutcome<T>[]): BrandSummary<T> {
  const created: BrandSummary<T>["created"] = [];
  const failed: BrandSummary<T>["failed"] = [];
  for (const o of outcomes) {
    if (o.ok) created.push({ brandId: o.brandId, value: o.value });
    else failed.push({ brandId: o.brandId, error: o.error });
  }
  return { created, failed, remainingBrandIds: failed.map((f) => f.brandId).filter((id): id is string => !!id) };
}

/** Chữ ô Nhãn khi đóng: chưa tick → null (hiện chữ gợi ý); 1 nhãn → tên nhãn; từ 2 nhãn → dạng gọn "3 nhãn" (count). */
export function brandSelectionLabel(
  selected: readonly string[],
  brands: readonly { id: string; name: string }[],
): { kind: "none" } | { kind: "one"; name: string } | { kind: "many"; count: number } {
  const known = selected.filter((id) => brands.some((b) => b.id === id));
  if (known.length === 0) return { kind: "none" };
  if (known.length === 1) return { kind: "one", name: brands.find((b) => b.id === known[0])?.name ?? "" };
  return { kind: "many", count: known.length };
}
