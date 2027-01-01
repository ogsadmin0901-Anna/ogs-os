"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { StudioWorkingFilesTab, type StudioWorkingFilesConfig } from "@/components/working-files/studio-working-files-tab";
import { savePeopleWorkingFileColumns } from "@/actions/people-working-files";
import type { PeopleWorkingFilesData } from "@/lib/working-files/working-file-server";
import { PEOPLE_FILE_LAYOUT, PEOPLE_TYPE_OTHER_ID, peopleDuplicateNames, peopleTypeTone } from "@/lib/working-files/people-working-file-model";

// OGS-424 — People Studio V1 · Tab 8 "Working File" (/hr/files): đúng bảng Working File của FIN (studio-working-files-tab.tsx) nhưng 6 cột
// Name | URL | Type | Source | Status | Created date (không Brand), không Xuất CSV (dữ liệu nhạy cảm). Dòng đã lọc theo quyền ở máy chủ
// (file Lương chỉ người có quyền xem lương). Link trùng: form báo ngay theo các dòng đang thấy, máy chủ chặn khi lưu ("Link này đã có").

export function PeopleWorkingFilesTab({ data }: { data: PeopleWorkingFilesData }) {
  const t = useTranslations("components.workingFiles.people");
  const tf = useTranslations("components.workingFiles");
  const config = useMemo<StudioWorkingFilesConfig>(
    () => ({
      area: "hr",
      layout: PEOPLE_FILE_LAYOUT,
      typeTone: peopleTypeTone,
      typeDefaultId: PEOPLE_TYPE_OTHER_ID,
      exportHref: null,
      duplicateWarning: (url, rows, editingId) => {
        const names = peopleDuplicateNames(url, rows, editingId);
        return names.length > 0 ? t("trungUrl", { names: names.slice(0, 2).join(", "), n: names.length }) : null;
      },
      saveColumns: savePeopleWorkingFileColumns,
      undeletable: (c) => c.key === "type",
      text: {
        description: t("moTa"),
        columnsDescription: t("cotMoTaCeo"),
        columnsAppliesTo: tf("apDung.hr"),
        columnsDialogCeo: t("suaCotMoTaCeo"),
        restored: t("daKhoiPhuc"),
      },
    }),
    [t, tf],
  );
  return <StudioWorkingFilesTab data={data} config={config} />;
}
