"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { StudioWorkingFilesTab, type StudioWorkingFilesConfig } from "@/components/working-files/studio-working-files-tab";
import { saveFinWorkingFileColumns } from "@/actions/fin-working-files";
import type { FinWorkingFilesData } from "@/lib/working-files/working-file-server";
import { FIN_FILE_ALL, FIN_FILE_LAYOUT, FIN_TYPE_OTHER_ID, finDuplicateNames, finTypeTone, type FinFileQuery } from "@/lib/working-files/fin-working-file-model";

// OGS-396 — FIN Studio V4 · tab "Working File" của trang Tài chính (/finance?tab=files). OGS-424: thân bảng tách sang
// components/working-files/studio-working-files-tab.tsx (dùng chung với People /hr/files) — file này chỉ truyền cấu hình của Tài chính, hành
// vi giữ nguyên: 7 cột có Brand (OGS-431), Xuất CSV (route máy chủ kiểm quyền + lọc theo bộ lọc đang chọn), cảnh báo URL trùng (không chặn),
// Type chọn sẵn Other, Type / Brand không xoá được, Sửa cột lưu theo người (saveFinWorkingFileColumns).

/** Link Xuất CSV theo bộ lọc đang chọn. */
function exportHref(q: FinFileQuery): string {
  const p = new URLSearchParams();
  if (q.q.trim()) p.set("q", q.q.trim());
  if (q.brand !== FIN_FILE_ALL) p.set("brand", q.brand);
  if (q.type !== FIN_FILE_ALL) p.set("type", q.type);
  if (q.source !== FIN_FILE_ALL) p.set("source", q.source);
  p.set("status", q.status);
  return `/api/finance/working-files/export?${p.toString()}`;
}

export function FinWorkingFilesTab({ data }: { data: FinWorkingFilesData }) {
  const t = useTranslations("components.workingFiles.fin");
  const tf = useTranslations("components.workingFiles");
  const config = useMemo<StudioWorkingFilesConfig>(
    () => ({
      area: "finance",
      layout: FIN_FILE_LAYOUT,
      typeTone: finTypeTone,
      typeDefaultId: FIN_TYPE_OTHER_ID,
      exportHref,
      duplicateWarning: (url, rows, editingId) => {
        const names = finDuplicateNames(url, rows, editingId);
        return names.length > 0 ? t("trungUrl", { names: names.slice(0, 2).join(", "), n: names.length }) : null;
      },
      saveColumns: saveFinWorkingFileColumns,
      undeletable: (c) => c.key === "type" || c.type === "BRAND",
      text: {
        description: t("moTa"),
        columnsDescription: t("cotMoTaCeo"),
        columnsAppliesTo: tf("apDung.finance"),
        columnsDialogCeo: t("suaCotMoTaCeo"),
        restored: t("daKhoiPhuc"),
      },
    }),
    [t, tf],
  );
  return <StudioWorkingFilesTab data={data} config={config} />;
}
