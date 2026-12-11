"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenForbidden, ScreenLoading } from "@/components/screen-state";
import { resolveMovedProjectHref } from "@/actions/space-links";
import { projectIdOfPath } from "@/lib/spaces/space-link-model";

/**
 * Trang báo chung khi link /spaces/<id>/… không mở được (OGS-149): không phải thành viên / space không còn / dự án không thuộc space
 * trên link. Một câu chung (không cho biết space có thật hay không) + nút "Về Việc của tôi" — thay trang 404.
 * Link dự án: dự án đã chuyển sang space người xem vào được → tự chuyển tới trang dự án ở space mới.
 * `movedHref`: server đã tính sẵn (string = chuyển, null = báo luôn); không truyền → hỏi server khi đang ở link dự án.
 */
export function SpaceUnavailable({ spaceId, movedHref }: { spaceId: string; movedHref?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const projectId = movedHref === undefined ? projectIdOfPath(pathname) : null;
  // Link đã hỏi xong (không có chỗ chuyển) — theo khoá để đổi link là hỏi lại.
  const askKey = projectId ? `${spaceId}/${projectId}` : null;
  const [answeredKey, setAnsweredKey] = useState<string | null>(null);
  const target = movedHref ?? null;

  useEffect(() => {
    if (target) router.replace(target);
  }, [target, router]);

  useEffect(() => {
    if (!askKey || !projectId) return;
    let alive = true;
    resolveMovedProjectHref(spaceId, projectId, window.location.search)
      .then((href) => {
        if (!alive) return;
        if (href) router.replace(href);
        else setAnsweredKey(askKey);
      })
      .catch(() => {
        if (alive) setAnsweredKey(askKey);
      });
    return () => {
      alive = false;
    };
  }, [askKey, spaceId, projectId, router]);

  if (target || (askKey && answeredKey !== askKey)) return <ScreenLoading variant="page" />;
  return <SpaceUnavailableNotice />;
}

/** Câu báo chung + nút "Về Việc của tôi" (ScreenForbidden). */
export function SpaceUnavailableNotice() {
  const t = useTranslations("components.spaces.spaceUnavailable");
  return (
    <div data-space-unavailable>
      <ScreenForbidden title={t("tieuDe")} message={t("lienHeQuanTri")} />
    </div>
  );
}
