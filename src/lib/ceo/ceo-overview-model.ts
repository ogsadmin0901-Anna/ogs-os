// Tổng quan CEO (CEO Overview — OGS-36 → OGS-188 / OGS-190) — hằng + luật THUẦN dùng chung trang, menu, breadcrumb và test.
// OGS-190 bỏ 4 thẻ cũ của OGS-36 (Deal cần chốt, Dự án đang chạy, Task quá hạn / chờ duyệt, Dự kiến thu), trang danh sách /ceo/list và
// Xuất CSV; tab Điều hành giờ là 5 thẻ tiền (ceo-ops-model.ts), khối Khách hàng của OGS-135 tách ra tab Client Overview (ceo-clients-model.ts).
// Test: ceo-overview-model.test.ts.

import { CEO_TABS, ceoTabHref, parseCeoTab, type CeoTab } from "@/lib/ceo/goal-business-model";
import { CONTRACT_STATUS_CODE } from "@/lib/finance/finance-catalog";
import { OPS_CARD_LABEL, OPS_URL_KEYS, isOpsCard, opsHref, parseOpsQuery, type OpsCard } from "@/lib/ceo/ceo-ops-model";

/** Quyền "Xem Tổng quan CEO" (catalog RBAC). Admin hệ thống luôn có (bypass của can()). */
export const CEO_PERMISSION = "ceo.view" as const;
/** OGS-188: trang /ceo (mọi tab) mở cho người có ÍT NHẤT 1 quyền: "Xem CEO Overview" (V6.3) hoặc "Xem Tổng quan CEO". Admin qua bypass. */
export const CEO_PAGE_PERMISSIONS = ["ceo.overview", "ceo.view"] as const;
export const CEO_PATH = "/ceo";
/** Đường dẫn cũ của danh sách theo thẻ (OGS-36) — OGS-190: chuyển về tab Điều hành. */
export const CEO_LIST_PATH = "/ceo/list";
/** Đích chuyển hướng của /ceo/list. */
export const CEO_OPS_PATH = `${CEO_PATH}?tab=ops`;

export type RawParams = Record<string, string | string[] | undefined>;

/** Tham số lọc của tab Điều hành (cũ OGS-36: from / to / team / customer; mới OGS-190: month / status / card). */
const OPS_FILTER_KEYS = ["from", "to", "team", "customer", "month", "year", "status", "card"] as const;

/**
 * Tab đang mở: ?tab= hợp lệ → tab đó (parseCeoTab). Thiếu ?tab= mà URL mang tham số lọc của tab Điều hành (link cũ của OGS-36
 * /ceo?from=…&to=…, hoặc ?month=…) → Điều hành; còn lại → Mục tiêu kinh doanh (mặc định).
 */
export function resolveCeoTab(params: RawParams): CeoTab {
  const raw = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  if ((CEO_TABS as readonly unknown[]).includes(raw)) return raw as CeoTab;
  if (raw === undefined && OPS_FILTER_KEYS.some((k) => params[k] !== undefined && params[k] !== "")) return "ops";
  return parseCeoTab(raw);
}

/** Tham số breadcrumb (OGS-63) nhớ cho danh sách mở từ thẻ của tab Điều hành. */
export const CEO_URL_KEYS = OPS_URL_KEYS;

/** URL là danh sách mở từ 1 thẻ của tab Điều hành (/ceo?tab=ops&card=…). */
export const isCeoCardList = (pathname: string, params: URLSearchParams): boolean =>
  pathname === CEO_PATH && params.get("tab") === "ops" && isOpsCard(params.get("card"));

/** Nhãn ngắn của danh sách trên breadcrumb bản ghi gốc (vd "Còn phải thu"). */
export const ceoListFilterLabel = (params: URLSearchParams): string | null => {
  const card = params.get("card");
  return isOpsCard(card) ? OPS_CARD_LABEL[card] : null;
};

/** 1 cấp sau "Tổng quan CEO" trên breadcrumb của khung: tab đang mở, rồi thẻ đang mở của tab Điều hành. */
export type CeoCrumbStep = { kind: "tab"; tab: CeoTab; href: string } | { kind: "card"; card: OpsCard };

/**
 * OGS-231: breadcrumb của /ceo do khung vẽ (khung là nơi duy nhất in tiêu đề trang — breadcrumb riêng của trang CEO nằm giữa tiêu đề
 * và dòng mô tả nên đã bỏ). Giữ đúng các cấp cũ: Tổng quan CEO › <tab> (› <thẻ> ở tab Điều hành). Link tab Điều hành giữ tháng +
 * trạng thái HĐ trên URL (URL không có tháng → để máy chủ lấy tháng hiện tại, không đoán ngày ở trình duyệt).
 */
export function ceoCrumbSteps(params: RawParams): CeoCrumbStep[] {
  const tab = resolveCeoTab(params);
  if (tab !== "ops") return [{ kind: "tab", tab, href: ceoTabHref(tab) }];
  const q = parseOpsQuery(params, "");
  let href = CEO_OPS_PATH;
  if (q.month) href = opsHref({ month: q.month, status: q.status });
  else if (q.status) href = `${CEO_OPS_PATH}&status=${CONTRACT_STATUS_CODE[q.status]}`;
  const steps: CeoCrumbStep[] = [{ kind: "tab", tab, href }];
  if (q.card) steps.push({ kind: "card", card: q.card });
  return steps;
}
