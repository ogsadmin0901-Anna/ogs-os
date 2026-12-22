"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { InlineLoadError } from "@/components/screen-state";

// Lỗi tải 1 thẻ của Trang chủ (OGS-196): chỉ thẻ này báo lỗi, các thẻ khác vẫn hiện. Thử lại = tải lại dữ liệu trang (router.refresh).
export function HomeCardRetry() {
  const t = useTranslations("components.home");
  const router = useRouter();
  const [retrying, start] = useTransition();
  return <InlineLoadError message={t("cardError")} retrying={retrying} onRetry={() => start(() => router.refresh())} />;
}
