"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";

/**
 * Tên hiển thị của trạng thái / nhóm trạng thái khách (OGS-113, OGS-288): 7 tên chuẩn chưa đổi (Pitching, Dealing contract, Sign off,
 * Active, Inactive/ Closed, Pending, Cancel) → chữ theo ngôn ngữ giao diện (messages common.profileStatusName, vd Pitching → Đang chào
 * dịch vụ); tên không gian tự thêm / đã đổi → hiện đúng tên đã lưu (OGS-234). Chỉ để HIỂN THỊ — so sánh / luật vẫn dùng tên gốc.
 */
export function useProfileStatusText(): (name: string) => string {
  const t = useTranslations("common.profileStatusName");
  return useCallback(
    (name: string) => {
      const key = profileStatusLabelKey(name);
      return key ? t(key) : name;
    },
    [t],
  );
}
