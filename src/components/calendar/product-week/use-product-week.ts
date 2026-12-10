"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getProductWeek } from "@/actions/product-week";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { ALL_PRODUCTS, type ProductWeekView } from "@/lib/product-week/types";
import { withRiskFlagChange, type RiskFlagChange } from "@/lib/work-item-risk-model";
import { useTranslations } from "next-intl";

// Dữ liệu tab "Theo sản phẩm": tải theo (sản phẩm, tuần). Bản server đã render thì không tải lại lần đầu; chỉ lấy kết
// quả của lần tải mới nhất (bấm ◀ ▶ nhanh không bị ghi đè bởi kết quả cũ). Chỉ đọc — không cập nhật lạc quan.

export interface ProductWeekRequest {
  productId: string | null;
  weekStart: Ymd;
}

interface UseProductWeekOptions {
  /** Sản phẩm người dùng chọn — null = theo sản phẩm của bản đã tải (server tự chọn mặc định). */
  chosenProductId: string | null;
  weekStart: Ymd;
  initialView: ProductWeekView | null;
  initialError: string | null;
}

const sameRequest = (a: ProductWeekRequest, b: ProductWeekRequest) => a.productId === b.productId && a.weekStart === b.weekStart;

/** Yêu cầu tương ứng với 1 view đã tải (server có thể tự chọn sản phẩm khi productId = null). */
export function requestOfView(view: ProductWeekView, fallback: ProductWeekRequest): ProductWeekRequest {
  return { productId: view.product?.id ?? fallback.productId, weekStart: view.weekStart };
}

export function useProductWeek({ chosenProductId, weekStart, initialView, initialError }: UseProductWeekOptions) {
  const t = useTranslations("components.calendar.productWeek.useProductWeek");
  const [view, setView] = useState<ProductWeekView | null>(initialView);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(false);
  // Sản phẩm đã chọn không còn trong danh sách (bị xoá / link cũ) → theo sản phẩm server trả về. "Tất cả sản phẩm" luôn hợp lệ.
  const chosenValid =
    !!chosenProductId && (chosenProductId === ALL_PRODUCTS || !view || view.products.some((p) => p.id === chosenProductId));
  const productId = chosenValid ? chosenProductId : (view?.product?.id ?? chosenProductId ?? null);
  const request = useMemo<ProductWeekRequest>(() => ({ productId, weekStart }), [productId, weekStart]);
  const loadedRef = useRef<ProductWeekRequest | null>(initialView ? requestOfView(initialView, request) : null);
  const seqRef = useRef(0);

  const load = useCallback(async (req: ProductWeekRequest) => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const next = await getProductWeek({ productId: req.productId, weekStart: req.weekStart });
      if (seq !== seqRef.current) return;
      loadedRef.current = requestOfView(next, req);
      setView(next);
      setError(null);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(actionErrorMessage(err, t("khongTaiDuocCongViec")));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [t]);

  // Đổi sản phẩm / tuần → tải (trừ khi đúng bản đang có).
  useEffect(() => {
    if (loadedRef.current && sameRequest(loadedRef.current, request)) return;
    void load(request);
  }, [load, request]);

  const retry = useCallback(() => void load(request), [load, request]);

  // Gắn / gỡ cờ rủi ro trong khung chi tiết việc → icon trên dòng đổi ngay (EXC-1885), không đợi tải lại.
  const applyRiskFlag = useCallback((change: RiskFlagChange) => {
    setView((v) => {
      if (!v) return v;
      const tasks = withRiskFlagChange(v.tasks, change);
      return tasks === v.tasks ? v : { ...v, tasks: [...tasks] };
    });
  }, []);

  return { view, error, loading, retry, productId, applyRiskFlag };
}
