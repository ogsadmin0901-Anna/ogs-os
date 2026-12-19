"use server";

// Tìm chung trên thanh trên (OGS-62): khách (tên, mã CUS / KH… — OGS-93: bỏ tìm theo Mã cũ), deal (tên, mã DEAL, khoá OGS-…), dự án (tên), task (tên,
// khoá theo space OGS-…). LỌC QUYỀN Ở SERVER cho cả dòng gợi ý lẫn số đếm — mỗi nhóm đếm bằng ĐÚNG điều kiện dùng để lấy dòng:
//  - Khách / Deal: chỉ space CRM người xem là thành viên (ADMIN: mọi space CRM) — cùng luật tab CRM (getCustomers / requireSales);
//    deal còn qua security level (readableWorkItemWhere) như tab Deal.
//  - Dự án: readableProjectWhere (thành viên space + luật Riêng tư / Công khai) — như trang dự án.
//  - Task: readableWorkItemWhere (thành viên space + security level) — như trang việc; chỉ việc đã vào làm (IN_DELIVERY).
// OGS-181: phần tìm + lọc quyền nằm ở lõi chung src/lib/search/search-core.ts (GET /api/v1/search cũng gọi) — so chữ KHÔNG DẤU, việc
// Riêng tư (OGS-175) chỉ người tạo thấy. Logic thuần: src/lib/search/global-search-model.ts, search-core-model.ts.

import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { isSystemAdmin } from "@/lib/authz";
import { searchCore } from "@/lib/search/search-core";
import { orderSearchGroups, SEARCH_ERROR, SEARCH_GROUP_LIMIT, SEARCH_GROUP_ORDER, type GlobalSearchResult } from "@/lib/search/global-search-model";

/**
 * Tìm khách / deal / dự án / task người gọi xem được (lõi chung OGS-181 — gõ không dấu vẫn ra). Từ khoá dưới 2 ký tự → không tìm
 * (groups rỗng). Kết quả: mỗi nhóm tối đa 5 dòng (đúng mã đứng đầu) + tổng đã lọc quyền; nhóm không có dòng nào bị bỏ; nhóm có dòng
 * đúng mã đứng đầu.
 */
export async function searchGlobal(query: unknown): Promise<GlobalSearchResult> {
  const session = await requireAuth();
  try {
    const { query: q, groups } = await searchCore(session, query, { groups: SEARCH_GROUP_ORDER, limit: SEARCH_GROUP_LIMIT });
    return { query: q, groups: orderSearchGroups(groups) };
  } catch (err) {
    console.error("[global-search] lỗi tìm", { admin: isSystemAdmin(session), err });
    throw new ActionError(SEARCH_ERROR);
  }
}
