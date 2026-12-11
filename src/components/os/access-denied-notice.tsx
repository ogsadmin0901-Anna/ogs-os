"use client";

// OGS-146: gõ thẳng URL khu không có quyền (space loại Dự án, Data Hub) → máy chủ đưa về Trang chủ kèm `?denied=<khu>`; ở đây hiện thông
// báo "Không có quyền" (toast như các thông báo khác của app) rồi bỏ tham số khỏi URL (tải lại trang không báo lần nữa).

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { DENIED_PARAM, parseDeniedArea, withoutDeniedParam } from "@/lib/rbac/project-gate-model";

export function AccessDeniedNotice() {
  const t = useTranslations("components.os.accessDenied");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const area = parseDeniedArea(searchParams?.get(DENIED_PARAM));

  useEffect(() => {
    if (!searchParams?.has(DENIED_PARAM)) return;
    if (area) toast.error(t("title"), { id: `access-denied-${area}`, description: t(`area.${area}`) });
    router.replace(withoutDeniedParam(pathname, searchParams.toString()), { scroll: false });
  }, [area, pathname, router, searchParams, t]);

  return null;
}
