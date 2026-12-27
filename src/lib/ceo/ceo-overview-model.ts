// Tổng quan CEO (CEO Overview — OGS-36 → OGS-188 / OGS-190) — hằng + luật THUẦN dùng chung trang, menu, breadcrumb và test.
// OGS-190 bỏ 4 thẻ cũ của OGS-36 (Deal cần chốt, Dự án đang chạy, Task quá hạn / chờ duyệt, Dự kiến thu), trang danh sách /ceo/list và
// Xuất CSV; tab Điều hành giờ là 5 thẻ tiền (ceo-ops-model.ts), khối Khách hàng của OGS-135 tách ra tab Client Overview (ceo-clients-model.ts).
// OGS-337: 7 tab của CEO Command Center — Điều hành → Dòng tiền & Công nợ (?tab=cash), Chấm công & OT → Nhân sự & Năng lực (?tab=people).
// Test: ceo-overview-model.test.ts.

import { CEO_TABS, CEO_TAB_ALIASES, ceoTabHref, parseCeoTab, type CeoTab } from "@/lib/ceo/goal-business-model";
import { CONTRACT_STATUS_CODE } from "@/lib/finance/finance-catalog";
import { OPS_CARD_LABEL, OPS_URL_KEYS, isOpsCard, opsHref, parseOpsQuery, type OpsCard } from "@/lib/ceo/ceo-ops-model";

/**
 * Quyền "Xem Tổng quan CEO" (catalog RBAC). OGS-337: KHÔNG còn mở trang /ceo (cả 7 tab theo luật CEO Radar — ceo-access-server.ts);
 * chỉ còn dùng ở chỗ dùng chung với trang khác (sửa trường kinh doanh ở Goals — goal-business-server.ts, Dự án — actions/projects.ts).
 */
export const CEO_PERMISSION = "ceo.view" as const;
/**
 * Quyền cũ của khu /ceo (OGS-188: "Xem CEO Overview" hoặc "Xem Tổng quan CEO"). OGS-337: trang /ceo (7 tab) KHÔNG dùng nữa — chỉ còn
 * cho trang con ngoài 7 tab (/ceo/process-templates: luật chặn đường dẫn + nút Quay lại giữ như cũ).
 */
export const CEO_LEGACY_PERMISSIONS = ["ceo.overview", "ceo.view"] as const;
export const CEO_PATH = "/ceo";
/** Đường dẫn cũ của danh sách theo thẻ (OGS-36) — OGS-337: chuyển về tab Dòng tiền & Công nợ. */
export const CEO_LIST_PATH = "/ceo/list";
/** Đích chuyển hướng của /ceo/list và link cũ ?tab=ops. */
export const CEO_CASH_PATH = `${CEO_PATH}?tab=cash`;

export type RawParams = Record<string, string | string[] | undefined>;

/** Tham số lọc của tab Dòng tiền & Công nợ (cũ OGS-36: from / to / team / customer; OGS-190: month / year / status / card). */
const OPS_FILTER_KEYS = ["from", "to", "team", "customer", "month", "year", "status", "card"] as const;

const firstOf = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Tab đang mở: ?tab= hợp lệ → tab đó; key cũ (ops / attendance) → tab mới (cash / people). Thiếu ?tab= mà URL mang tham số lọc của tab
 * Dòng tiền & Công nợ (link cũ của OGS-36 /ceo?from=…&to=…, hoặc ?month=…) → cash; còn lại → Mục tiêu kinh doanh (mặc định).
 */
export function resolveCeoTab(params: RawParams): CeoTab {
  const raw = firstOf(params.tab);
  if ((CEO_TABS as readonly unknown[]).includes(raw)) return raw as CeoTab;
  if (raw === undefined && OPS_FILTER_KEYS.some((k) => params[k] !== undefined && params[k] !== "")) return "cash";
  return parseCeoTab(raw);
}

/**
 * Link cũ cần đổi URL (OGS-337): ?tab=ops → ?tab=cash, ?tab=attendance → ?tab=people, link chỉ có bộ lọc tháng (không có tab) → ?tab=cash.
 * Giữ nguyên các tham số khác (tháng, trạng thái, thẻ…). Không phải link cũ → null.
 */
export function ceoLegacyRedirect(params: RawParams): string | null {
  const raw = firstOf(params.tab);
  const alias = raw !== undefined && Object.hasOwn(CEO_TAB_ALIASES, raw) ? CEO_TAB_ALIASES[raw] : null;
  const target = alias ?? (raw === undefined && resolveCeoTab(params) === "cash" ? "cash" : null);
  if (!target) return null;
  const sp = new URLSearchParams({ tab: target });
  for (const [k, v] of Object.entries(params)) {
    if (k === "tab" || v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) sp.append(k, one);
  }
  return `${CEO_PATH}?${sp.toString()}`;
}

/** Tham số breadcrumb (OGS-63) nhớ cho danh sách mở từ thẻ của tab Dòng tiền & Công nợ. */
export const CEO_URL_KEYS = OPS_URL_KEYS;

/** URL là danh sách mở từ 1 thẻ của tab Dòng tiền & Công nợ (/ceo?tab=cash&card=…; link cũ ?tab=ops&card=… cũng tính). */
export const isCeoCardList = (pathname: string, params: URLSearchParams): boolean =>
  pathname === CEO_PATH && (params.get("tab") === "cash" || params.get("tab") === "ops") && isOpsCard(params.get("card"));

/** Nhãn ngắn của danh sách trên breadcrumb bản ghi gốc (vd "Còn phải thu"). */
export const ceoListFilterLabel = (params: URLSearchParams): string | null => {
  const card = params.get("card");
  return isOpsCard(card) ? OPS_CARD_LABEL[card] : null;
};

/** 1 cấp sau "Tổng quan CEO" trên breadcrumb của khung: tab đang mở, rồi thẻ đang mở của tab Dòng tiền & Công nợ. */
export type CeoCrumbStep = { kind: "tab"; tab: CeoTab; href: string } | { kind: "card"; card: OpsCard };

/**
 * OGS-231: breadcrumb của /ceo do khung vẽ (khung là nơi duy nhất in tiêu đề trang — breadcrumb riêng của trang CEO nằm giữa tiêu đề
 * và dòng mô tả nên đã bỏ). Giữ đúng các cấp cũ: Tổng quan CEO › <tab> (› <thẻ> ở tab Dòng tiền & Công nợ). Link tab đó giữ tháng +
 * trạng thái HĐ trên URL (URL không có tháng → để máy chủ lấy tháng hiện tại, không đoán ngày ở trình duyệt).
 */
export function ceoCrumbSteps(params: RawParams): CeoCrumbStep[] {
  const tab = resolveCeoTab(params);
  if (tab !== "cash") return [{ kind: "tab", tab, href: ceoTabHref(tab) }];
  const q = parseOpsQuery(params, "");
  let href = CEO_CASH_PATH;
  if (q.month) href = opsHref({ month: q.month, status: q.status });
  else if (q.status) href = `${CEO_CASH_PATH}&status=${CONTRACT_STATUS_CODE[q.status]}`;
  const steps: CeoCrumbStep[] = [{ kind: "tab", tab, href }];
  if (q.card) steps.push({ kind: "card", card: q.card });
  return steps;
}
