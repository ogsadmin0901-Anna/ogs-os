"use client";

import { useCallback, useEffect } from "react";
import { customerListSearchKey } from "@/lib/crm/customer-profile-model";

// OGS-210: danh sách khách ghi phần ?… (bộ lọc / sắp xếp / view — useUrlState) vào sessionStorage theo space, để nút "Danh sách" ở hồ
// sơ khách quay về đúng danh sách đang lọc. Ghi sau mỗi lần vẽ và ngay lúc bấm (trước khi chuyển trang). Lỗi bộ nhớ → bỏ qua.

function remember(spaceId: string): void {
  try {
    window.sessionStorage.setItem(customerListSearchKey(spaceId), window.location.search);
  } catch {
    // Trình duyệt chặn sessionStorage → nút Danh sách về trang gốc.
  }
}

export function useRememberCustomerListSearch(spaceId: string): () => void {
  useEffect(() => {
    remember(spaceId);
  });
  return useCallback(() => remember(spaceId), [spaceId]);
}
