"use server";

import { ActionError } from "@/lib/action-error";
import { requireAllWorkViewer } from "@/lib/all-work/all-work-access";
import { loadAllWorkPage } from "@/lib/all-work/all-work-queries";
import { parseAllWorkQuery, parseOffset, type AllWorkPage } from "@/lib/all-work/all-work-model";

// Màn "Tất cả việc" (OGS-141): tải danh sách theo bộ lọc (chuỗi query của URL) từ vị trí `offset` — nút "Xem thêm" / đổi bộ lọc.
// Kiểm quyền "Xem tất cả việc" ở dòng đầu; không có quyền → ActionError, không trả dữ liệu.

export async function getAllWork(input: { query: string; offset: number }): Promise<AllWorkPage> {
  const session = await requireAllWorkViewer();
  const offset = parseOffset(input?.offset);
  if (offset === null || typeof input?.query !== "string" || input.query.length > 4000) throw new ActionError("Dữ liệu không hợp lệ");
  const params = Object.fromEntries(new URLSearchParams(input.query));
  return loadAllWorkPage(session, parseAllWorkQuery(params), offset);
}
