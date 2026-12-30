// Menu (thanh tab) của space + cấu hình thứ tự / ẩn hiện theo space (OGS-1). THUẦN — layout space (server), trang
// Cài đặt → Menu và server action lưu dùng chung; có test (space-menu-model.test.ts).
// Thứ tự xử lý: luật loại space (Scrum mới có Discovery / Roadmap / Projects; space có bảng Feedback thì Discovery mở
// trang Feedback và bỏ tab Feedback riêng) chạy TRƯỚC, rồi mới áp cấu hình: bỏ mục ẩn, xếp theo `order`.
// Mục chưa có trong `order` (mục mới) hiện, nằm cuối. Mã lạ / mã mà loại space không có → bỏ qua khi hiển thị.
// OGS-238: thanh tab không còn mục Cài đặt (Settings) — cài đặt space mở từ Hệ thống → Không gian. Mã "settings" vẫn giữ trong
// SPACE_MENU_CODES để cấu hình Menu đã lưu / gửi lên còn mã này đọc được, không lỗi (không loại space nào có → bị bỏ qua).
// OGS-381: bộ tab còn theo KHUNG của space (spaceFrameMenu — space-frame-model.ts): space FIN không có thanh tab, space loại CRM khác
// Clients chỉ giữ tab chung (không tab Khách hàng / Tình trạng KH / Sheets / Dashboard / Tìm kiếm).

import { spaceFrameOf } from "@/lib/spaces/space-frame-model";

export const SPACE_MENU_CODES = [
  "backlog",
  "board",
  // OGS-283: tab Hằng ngày đã ẩn khỏi mọi space (gộp vào Backlog với chip "Của tôi") — giữ mã để cấu hình Menu đã lưu / gửi
  // lên có "daily" không lỗi (không loại space nào có mục này nên bị bỏ qua khi hiển thị). Bật lại: thêm mục vào DEFAULT_ITEMS.
  "daily",
  "discovery",
  "timeline",
  "roadmap",
  "projects",
  // OGS-282: tab Khối lượng việc đã ẩn khỏi mọi space — giữ mã để cấu hình Menu đã lưu / gửi lên có "workload" không lỗi
  // (không loại space nào có mục này nên bị bỏ qua khi hiển thị, Cài đặt → Menu không hiện). Bật lại: thêm mục vào DEFAULT_ITEMS.
  "workload",
  "sprints",
  "releases",
  "search",
  "feedback",
  // Space CRM (khách hàng là trung tâm — docs/crm-sales/DESIGN.md).
  "customers",
  // OGS-237: tab Chiến dịch đã bỏ khỏi space CRM — giữ mã để cấu hình Menu đã lưu / gửi lên có "campaigns" không lỗi
  // (loại space nào cũng không có mục này nên bị bỏ qua khi hiển thị, Cài đặt → Menu không hiện).
  "campaigns",
  "pipeline",
  "sheets",
  "dashboard",
  // Space HR & FIN (OGS-148): tab Phê duyệt (việc Chờ duyệt).
  "approvals",
  // OGS-238: mục Cài đặt đã bỏ khỏi thanh tab — giữ mã để cấu hình cũ không lỗi (xem đầu file).
  "settings",
] as const;

export type SpaceMenuCode = (typeof SPACE_MENU_CODES)[number];

/** OGS-238: mã mục Cài đặt cũ — không còn trên thanh tab; có trong cấu hình đã lưu / gửi lên thì bỏ qua. */
export const SPACE_MENU_LEGACY_SETTINGS_CODE: SpaceMenuCode = "settings";

export interface SpaceMenuItem {
  code: SpaceMenuCode;
  label: string;
  /** Đường dẫn sau /spaces/<id> ("" = Backlog). */
  suffix: string;
  /** Khoá bản dịch nhãn (common.spaceMenu) khi khác `code` — vd tab Board của space CRM tên "Việc" (OGS-131). */
  labelKey?: string;
}

export interface SpaceMenuConfig {
  order: SpaceMenuCode[];
  hidden: SpaceMenuCode[];
}

/** Mục chỉ có ở space Scrum thật (DISCOVERY_SPACE_TYPE). */
const SCRUM_ONLY_CODES: readonly SpaceMenuCode[] = ["discovery", "roadmap", "projects", "workload"];
/** = DISCOVERY_SPACE_TYPE (src/lib/intake.ts) — chép lại để file này không kéo theo phụ thuộc của intake. */
const SCRUM_TYPE = "SCRUM";

// OGS-284: khu Dự án & Công việc (mọi space loại Dự án — Scrum và loại khác, trừ CRM / HR & FIN) đi từ lớn đến nhỏ, tối đa 4 tab:
//   Dự án (/projects) > Lộ trình (/roadmap — gộp Dòng thời gian) > Bảng (/board) > Danh sách ("" — đổi tên từ Việc chưa xếp, gộp
//   Hằng ngày + Tìm kiếm). Space không phải Scrum (đợt 1): Lộ trình = trang Dòng thời gian cũ (/timeline), chưa có tab Dự án.
// Ẩn khỏi thanh tab (giữ mã trong SPACE_MENU_CODES để cấu hình Menu đã lưu vẫn đọc được; link cũ chuyển về tab mới — các trang
// discovery / search / sprints / releases / timeline, luật ở src/lib/space-work-filter.ts): Dòng thời gian, Hằng ngày, Tìm kiếm,
// Sprint, Bản phát hành, Khám phá (kể cả bảng Feedback mở từ tab Khám phá — trang /feedback vẫn mở được từ thông báo / Hộp góp ý),
// Khối lượng việc. Bật lại 1 tab: thêm lại mục ở đây (mẫu cũ: { code: "sprints", label: "Sprints", suffix: "/sprints" }) + khôi phục trang.
// Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không có bộ tab riêng → dùng bộ SCRUM.
const DEFAULT_ITEMS: readonly SpaceMenuItem[] = [
  // Dự án = vài Epic + chỉ tiêu (docs/superpowers/specs/2026-11-05-space-projects-design.md).
  { code: "projects", label: "Projects", suffix: "/projects" },
  // Lộ trình: Epic + việc theo tháng — src/components/roadmap (Scrum).
  { code: "roadmap", label: "Roadmap", suffix: "/roadmap" },
  // Lộ trình của space không phải Scrum = Dòng thời gian cũ (cùng tên tab "Lộ trình"); space Scrum bỏ mục này (/timeline → /roadmap).
  { code: "timeline", label: "Roadmap", suffix: "/timeline", labelKey: "roadmap" },
  // Board 5 cột trạng thái (OGS-284: bỏ cột Đã huỷ ở space Dự án) — cùng bản ghi việc với Danh sách / Calendar / CRM.
  { code: "board", label: "Board", suffix: "/board" },
  // Danh sách (OGS-284 — trước là Backlog / Việc chưa xếp).
  { code: "backlog", label: "List", suffix: "", labelKey: "list" },
];

/**
 * Menu space CRM: Khách hàng (Danh sách / Sheet), Dự án khách, Pipeline + Sheets (cùng dữ liệu deal), Dashboard.
 * OGS-131: space Clients chứa cả việc làm cho khách — tab Board đổi tên "Việc" (bộ chuyển Người | Agent AI như OGS-118), thêm "Dự án".
 * OGS-237: bỏ tab Chiến dịch (trang /campaigns vẫn còn để xem dữ liệu cũ, chỉ không có lối vào trên thanh tab).
 */
const CRM_ITEMS: readonly SpaceMenuItem[] = [
  { code: "backlog", label: "Backlog", suffix: "" },
  { code: "board", label: "Việc", suffix: "/board", labelKey: "work" },
  { code: "customers", label: "Khách hàng", suffix: "/customers" },
  { code: "projects", label: "Dự án", suffix: "/projects" },
  // OGS-276: tab "Phễu bán hàng" đổi tên "Tình trạng KH" (EN "Status") — chỉ đổi chữ, đường dẫn /pipeline giữ nguyên.
  { code: "pipeline", label: "Tình trạng KH", suffix: "/pipeline" },
  // Sheets (sheet "Sale Funnel") = Pipeline dạng bảng — cùng dữ liệu deal, đặt cạnh nhau.
  { code: "sheets", label: "Sheets", suffix: "/sheets" },
  { code: "timeline", label: "Timeline", suffix: "/timeline" },
  // Dashboard = Khai thác KH (lead) + Công việc.
  { code: "dashboard", label: "Dashboard", suffix: "/dashboard" },
  { code: "search", label: "Search", suffix: "/search" },
];
const CRM_TYPE = "CRM";

/** Mã tab CRM riêng của space Clients (khách hàng, deal) — space CRM trung tính (OGS-381) bỏ các tab này. */
const CRM_ONLY_CODES: readonly SpaceMenuCode[] = ["customers", "pipeline", "sheets", "dashboard", "search"];

/**
 * Menu space HR & FIN (OGS-148): Việc (Danh sách / Bảng — trang /board) · Phê duyệt. Không có Sprint, Release, Backlog,
 * Pipeline, Discovery… (trang /spaces/<id> của space này chuyển sang Việc).
 */
const HR_FIN_ITEMS: readonly SpaceMenuItem[] = [
  { code: "board", label: "Việc", suffix: "/board", labelKey: "work" },
  { code: "approvals", label: "Phê duyệt", suffix: "/approvals" },
];
const HR_FIN_TYPE = "HR_FIN";

/**
 * Menu space mẫu "Đơn giản" (SIMPLE — OGS-355, vd space General): chỉ Bảng + Danh sách việc. Không Sprint, Dự án, Lộ trình, Khách hàng,
 * Phễu, Phê duyệt.
 */
const SIMPLE_ITEMS: readonly SpaceMenuItem[] = [
  { code: "board", label: "Board", suffix: "/board" },
  { code: "backlog", label: "List", suffix: "", labelKey: "list" },
];
const SIMPLE_TYPE = "SIMPLE";

export function isSpaceMenuCode(value: unknown): value is SpaceMenuCode {
  return typeof value === "string" && (SPACE_MENU_CODES as readonly string[]).includes(value);
}

/**
 * Các mục loại space này có, theo thứ tự mặc định — CHƯA áp cấu hình.
 * `feedbackAsDiscovery`: space có bảng Feedback (isFeedbackBoardSpaceKey) → mục Discovery mở /feedback, bỏ mục Feedback riêng.
 * Space không có bảng Feedback → không có mục Feedback.
 */
export function baseSpaceMenu(spaceType: string, feedbackAsDiscovery: boolean): SpaceMenuItem[] {
  if (spaceType === CRM_TYPE) return [...CRM_ITEMS];
  if (spaceType === HR_FIN_TYPE) return [...HR_FIN_ITEMS];
  if (spaceType === SIMPLE_TYPE) return [...SIMPLE_ITEMS];
  // OGS-284: bộ tab Dự án không còn Khám phá / Feedback → `feedbackAsDiscovery` không đổi gì nữa (giữ tham số cho nơi gọi cũ).
  void feedbackAsDiscovery;
  // Scrum: Lộ trình là /roadmap (bỏ mục Dòng thời gian). Loại khác: bỏ các mục chỉ Scrum có, Lộ trình là /timeline.
  if (spaceType === SCRUM_TYPE) return DEFAULT_ITEMS.filter((t) => t.code !== "timeline");
  return DEFAULT_ITEMS.filter((t) => !SCRUM_ONLY_CODES.includes(t.code));
}

/**
 * OGS-381: bộ tab theo khung của space (chưa áp cấu hình). Space FIN → không có tab (việc FIN nằm ở Báo cáo & Tài chính, link cũ chuyển
 * hướng ở layout space). Space loại CRM khác Clients (khung trung tính) → Việc chưa xếp · Việc · Dự án · Dòng thời gian (bỏ tab CRM).
 * Còn lại = baseSpaceMenu theo loại space.
 */
export function spaceFrameMenu(space: { type: string; key?: string | null }, feedbackAsDiscovery: boolean): SpaceMenuItem[] {
  const frame = spaceFrameOf(space);
  if (frame === "finance") return [];
  const base = baseSpaceMenu(space.type, feedbackAsDiscovery);
  return frame === "neutral" ? base.filter((t) => !CRM_ONLY_CODES.includes(t.code)) : base;
}

/** OGS-284: space loại Dự án có thứ tự tab cố định (lớn → nhỏ); CRM / HR & FIN vẫn xếp theo Cài đặt → Menu. */
export function hasFixedSpaceMenuOrder(spaceType: string): boolean {
  return spaceType !== CRM_TYPE && spaceType !== HR_FIN_TYPE;
}

/**
 * Cấu hình Menu áp cho loại space: space loại Dự án chỉ lấy phần ẩn / hiện, bỏ thứ tự đã lưu (cấu hình cũ xếp Việc chưa xếp lên đầu
 * sẽ phá thứ tự Dự án > Lộ trình > Bảng > Danh sách — OGS-284 AC1).
 */
export function effectiveSpaceMenuConfig(spaceType: string, config: SpaceMenuConfig | null): SpaceMenuConfig | null {
  if (!config || !hasFixedSpaceMenuOrder(spaceType)) return config;
  return { order: [], hidden: config.hidden };
}

function uniqueCodes(value: unknown): SpaceMenuCode[] {
  if (!Array.isArray(value)) return [];
  const out: SpaceMenuCode[] = [];
  for (const v of value) if (isSpaceMenuCode(v) && !out.includes(v)) out.push(v);
  return out;
}

/** Đọc cấu hình đã lưu (cột JSON) — dễ dãi: bỏ mã lạ / trùng; không phải object → null (menu mặc định). */
export function parseSpaceMenuConfig(value: unknown): SpaceMenuConfig | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  return { order: uniqueCodes(v.order), hidden: uniqueCodes(v.hidden) };
}

/** Mọi mục của loại space, đã xếp theo cấu hình, kèm cờ ẩn — cho trang Cài đặt → Menu. */
export function arrangeSpaceMenu(
  base: readonly SpaceMenuItem[],
  config: SpaceMenuConfig | null,
): (SpaceMenuItem & { hidden: boolean })[] {
  const order = config?.order ?? [];
  const hidden = new Set(config?.hidden ?? []);
  const rank = (code: SpaceMenuCode) => {
    const i = order.indexOf(code);
    return i === -1 ? order.length : i; // chưa có trong order → sau các mục đã xếp
  };
  return base
    .filter((item) => item.code !== SPACE_MENU_LEGACY_SETTINGS_CODE)
    .map((item, i) => ({ item, i }))
    .sort((a, b) => rank(a.item.code) - rank(b.item.code) || a.i - b.i)
    .map(({ item }) => ({ ...item, hidden: hidden.has(item.code) }));
}

/** Menu hiển thị: luật loại space (base) → bỏ mục ẩn → xếp theo order. Cấu hình null = giữ nguyên base. */
export function applySpaceMenuConfig(base: readonly SpaceMenuItem[], config: SpaceMenuConfig | null): SpaceMenuItem[] {
  if (!config) return [...base];
  return arrangeSpaceMenu(base, config)
    .filter((t) => !t.hidden)
    .map(({ code, label, suffix, labelKey }) => (labelKey ? { code, label, suffix, labelKey } : { code, label, suffix }));
}

export const SPACE_MENU_INVALID_CODE = "Mục menu không hợp lệ";

/**
 * Kiểm cấu hình gửi lên để lưu. Trả cấu hình đã chuẩn hoá (bỏ trùng, bỏ mã Cài đặt cũ — OGS-238) hoặc câu lỗi. Mã lạ → lỗi.
 */
export function validateSpaceMenuConfigInput(input: unknown): { ok: true; config: SpaceMenuConfig } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: SPACE_MENU_INVALID_CODE };
  const v = input as Record<string, unknown>;
  if (!Array.isArray(v.order) || !Array.isArray(v.hidden)) return { ok: false, error: SPACE_MENU_INVALID_CODE };
  if (v.order.length > 50 || v.hidden.length > 50) return { ok: false, error: SPACE_MENU_INVALID_CODE };
  if (![...v.order, ...v.hidden].every(isSpaceMenuCode)) return { ok: false, error: SPACE_MENU_INVALID_CODE };
  const legacy = (c: SpaceMenuCode) => c !== SPACE_MENU_LEGACY_SETTINGS_CODE;
  const hidden = uniqueCodes(v.hidden).filter(legacy);
  const order = uniqueCodes(v.order).filter(legacy);
  return { ok: true, config: { order, hidden } };
}
