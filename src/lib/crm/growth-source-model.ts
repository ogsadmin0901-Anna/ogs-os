// OGS-247 — 7 Nguồn tăng trưởng của việc (Mockup V6.3: tab Danh mục việc, tab Vận hành thương mại, màn Áp mẫu việc). THUẦN — test cạnh file.
//  - Việc lưu nguồn ở work_item.source_of_growth (OGS-171, chữ tự do do API / form ghi). Màn Khách hàng đọc chữ đó về 1 trong 7 nguồn (không
//    phân biệt hoa thường / dấu / khoảng trắng / ký tự nối, nhận cả vài cách viết quen như "Ecom", "Social", "KOL"); chữ lạ = chưa gắn nguồn.
//  - Ghi mới luôn ghi đúng tên hiển thị (GROWTH_SOURCE_LABEL) để API / Work đọc ra cùng chữ.
//  - Tên nguồn là tên riêng của dịch vụ (giữ nguyên ở cả 2 ngôn ngữ, không đưa vào bộ chữ dịch).

export const GROWTH_SOURCES = ["ecommerce", "social", "media", "livestream", "affiliate", "video", "crossborder"] as const;
export type GrowthSource = (typeof GROWTH_SOURCES)[number];

export const GROWTH_SOURCE_LABEL: Readonly<Record<GrowthSource, string>> = {
  ecommerce: "E-commerce",
  social: "Social Commerce / DTC",
  media: "Media Ads",
  livestream: "Livestream",
  affiliate: "Affiliate / KOL / UGC",
  video: "Video Booking",
  crossborder: "Cross-border",
};

export const isGrowthSource = (v: unknown): v is GrowthSource => typeof v === "string" && (GROWTH_SOURCES as readonly string[]).includes(v);

/** Chữ so khớp: bỏ dấu, chữ thường, chỉ giữ chữ + số. */
function squash(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const ALIASES: Readonly<Record<GrowthSource, readonly string[]>> = {
  ecommerce: ["ecommerce", "ecom", "thuongmaidientu", "tmdt"],
  social: ["socialcommercedtc", "socialcommerce", "socialdtc", "social", "dtc"],
  media: ["mediaads", "media", "ads"],
  livestream: ["livestream", "live"],
  affiliate: ["affiliatekolugc", "affiliate", "kol", "ugc", "kolugc"],
  video: ["videobooking", "video"],
  crossborder: ["crossborder", "xuyenbiengioi"],
};

const LOOKUP: ReadonlyMap<string, GrowthSource> = new Map(GROWTH_SOURCES.flatMap((s) => ALIASES[s].map((a) => [a, s] as const)));

/** Chữ nguồn đã lưu ở việc → 1 trong 7 nguồn; trống / lạ → null (chưa gắn nguồn). */
export function growthSourceOf(raw: string | null | undefined): GrowthSource | null {
  if (!raw) return null;
  return LOOKUP.get(squash(raw)) ?? null;
}

/** ?source= trên URL → nguồn; lạ / trống → null (= tab "Tất cả"). */
export function parseGrowthSourceParam(raw: string | string[] | undefined | null): GrowthSource | null {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return isGrowthSource(v) ? v : null;
}

/** Nguồn chọn sẵn ở nút "+ Tạo việc" / "Áp mẫu việc": tab nguồn → nguồn đó; tab Tất cả → E-commerce (Mockup Phần 5). */
export const defaultGrowthSource = (source: GrowthSource | null): GrowthSource => source ?? "ecommerce";

/**
 * Nguồn tăng trưởng của 1 mẫu việc (màn Áp mẫu việc W08): theo phần tên trước " · " (vd "E-commerce · Vận hành tuần & sale" → E-commerce,
 * "Social Commerce / DTC · Tracking & đối soát" → Social Commerce / DTC). Mẫu "UGC Booking" (OGS-82) thuộc Affiliate / KOL / UGC. Lạ → null.
 */
export function templateGrowthSource(templateName: string): GrowthSource | null {
  const head = templateName.split(" · ")[0] ?? "";
  const bySource = growthSourceOf(head);
  if (bySource) return bySource;
  return squash(templateName).startsWith("ugcbooking") ? "affiliate" : null;
}
