// OGS-215 — dòng xem trước của màn Áp mẫu (W08) cho mẫu dạng checklist (THUẦN — test checklist-rows-model.test.ts).
// Bước cha "mỗi sàn" (platform = all) tách thành 1 dòng / sàn của Nhãn; mục checklist (parentStepKey) nằm dưới dòng cha của nó, cùng sàn.
// Mẫu cũ (không có bước cha / sàn) → mỗi bước 1 dòng, mã dòng = id bước (như trước).

import { AUTO_CYCLES, activeSteps, stepPlatforms, type OpsPlatform } from "@/lib/ecom-ops/ecom-ops-model";

export interface RowStep {
  id: string;
  stepKey: string;
  order: number;
  platform: string | null;
  parentStepKey: string | null;
  /** OGS-429 — false = đã bỏ tick trên màn sửa mẫu → không có dòng (không áp được, kể cả gọi thẳng máy chủ). */
  enabled?: boolean | null;
}

export interface PreviewRow<S extends RowStep> {
  rowId: string;
  step: S;
  platform: OpsPlatform | null;
  parentRowId: string | null;
}

const ROW_SEP = "@";

export function rowIdOf(stepId: string, platform: OpsPlatform | null): string {
  return platform ? `${stepId}${ROW_SEP}${platform}` : stepId;
}

/** Mã dòng → id bước + sàn (sàn lạ → null). */
export function parseRowId(rowId: string): { stepId: string; platform: OpsPlatform | null } {
  const at = rowId.indexOf(ROW_SEP);
  if (at < 0) return { stepId: rowId, platform: null };
  const platform = rowId.slice(at + 1);
  return { stepId: rowId.slice(0, at), platform: platform === "shopee" || platform === "tiktok" ? platform : null };
}

/**
 * Dòng xem trước theo thứ tự mẫu: dòng cha rồi tới các mục con của nó. `platforms` = sàn của Nhãn (trống → bước "mỗi sàn" thành 1 dòng).
 * OGS-429: bước đã tắt (và mục con của việc cha đã tắt) không có dòng.
 */
export function previewRows<S extends RowStep>(steps: readonly S[], platforms: readonly OpsPlatform[]): PreviewRow<S>[] {
  const sorted = activeSteps(steps).sort((a, b) => a.order - b.order);
  const out: PreviewRow<S>[] = [];
  for (const parent of sorted.filter((s) => !s.parentStepKey)) {
    const kids = sorted.filter((s) => s.parentStepKey === parent.stepKey);
    const list = parent.platform === "all" && platforms.length === 0 ? [null] : stepPlatforms(parent.platform, platforms);
    for (const platform of list) {
      const rowId = rowIdOf(parent.id, platform);
      out.push({ rowId, step: parent, platform, parentRowId: null });
      for (const kid of kids) out.push({ rowId: rowIdOf(kid.id, platform), step: kid, platform, parentRowId: rowId });
    }
  }
  return out;
}

/** 3 ô đếm của W08: Việc chính · Việc con (dòng cha cũng đang tích) · Việc lặp lại (việc chính chu kỳ ngày / tuần / tháng). */
export function applyCounts(
  rows: readonly { id: string; parentId?: string | null; cycle?: string | null }[],
  selected: ReadonlySet<string>,
): { main: number; sub: number; recurring: number } {
  let main = 0;
  let sub = 0;
  let recurring = 0;
  for (const r of rows) {
    if (!selected.has(r.id)) continue;
    if (r.parentId) {
      if (selected.has(r.parentId)) sub++;
      continue;
    }
    main++;
    if (r.cycle && (AUTO_CYCLES as readonly string[]).includes(r.cycle)) recurring++;
  }
  return { main, sub, recurring };
}

/** Sàn của Nhãn: kênh SHOPEE / TIKTOK_SHOP của Nhãn + sàn đang bật ở tab Vận hành sàn (không trùng, đúng thứ tự Shopee → TikTok Shop). */
export function brandPlatforms(channels: readonly string[], enabledPlatforms: readonly string[]): OpsPlatform[] {
  const set = new Set<string>(enabledPlatforms);
  if (channels.includes("SHOPEE")) set.add("shopee");
  if (channels.includes("TIKTOK_SHOP")) set.add("tiktok");
  return (["shopee", "tiktok"] as const).filter((p) => set.has(p));
}
