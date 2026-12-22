"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { InlineLoadError } from "@/components/screen-state";

// Lỗi tải 1 phần của Trang chủ People (OGS-198): chỉ phần này báo lỗi, phần khác vẫn hiện. Thử lại = tải lại dữ liệu trang.
export function PeopleHomeRetry() {
  const t = useTranslations("components.peopleHome");
  const router = useRouter();
  const [retrying, start] = useTransition();
  return <InlineLoadError message={t("sectionError")} retrying={retrying} onRetry={() => start(() => router.refresh())} />;
}
