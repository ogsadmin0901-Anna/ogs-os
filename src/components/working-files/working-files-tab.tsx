"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { WorkingLinkBoard, type WorkingLinkBoardCopy, type WorkingLinkRowApi } from "@/components/working-links/working-link-board";
import type { WorkingLinkColumnApi } from "@/components/working-links/working-link-columns";
import { createWorkingFile, deleteWorkingFile, setWorkingFileStatus, updateWorkingFile } from "@/actions/working-files";
import {
  createWorkingFileColumn,
  deleteWorkingFileColumn,
  reorderWorkingFileColumns,
  setWorkingFileColumnHidden,
  updateWorkingFileColumn,
} from "@/actions/working-file-columns";
import type { WorkingLinkBoardData } from "@/lib/crm/customer-working-link-model";
import type { WorkingFileArea } from "@/lib/working-files/working-file-model";

// Tab "Working File" (OGS-302) của trang Tài chính (/finance?tab=files) và trang Nhân sự (/hr/files): bảng link file dùng lại đúng bảng
// Working link của Khách hàng (src/components/working-links/ — kiểu Notion, cột tuỳ chỉnh, URL gọn icon + nhãn, điện thoại mỗi link 1 dòng,
// menu ⋯ có Copy link / Xem chi tiết). Không có ô chọn khách — lọc theo cột Nhóm (và mọi cột lựa chọn khác). Trang chỉ dựng tab này khi
// máy chủ đã xác nhận người xem là CEO / vai gộp Tài chính & Nhân sự (loadWorkingFiles trả null với người khác); action kiểm lại mỗi lượt.

export function WorkingFilesTab({ area, data }: { area: WorkingFileArea; data: WorkingLinkBoardData }) {
  const t = useTranslations("components.workingFiles");
  const api = useMemo<WorkingLinkRowApi>(
    () => ({
      create: (draft) => createWorkingFile(area, draft),
      update: (fileId, draft) => updateWorkingFile(area, fileId, draft),
      setStatus: (fileId, status) => setWorkingFileStatus(area, fileId, status),
      remove: (fileId) => deleteWorkingFile(area, fileId),
    }),
    [area],
  );
  const columnApi = useMemo<WorkingLinkColumnApi>(
    () => ({
      create: (draft) => createWorkingFileColumn(area, draft),
      update: (columnId, draft) => updateWorkingFileColumn(area, columnId, draft),
      setHidden: (columnId, hidden) => setWorkingFileColumnHidden(area, columnId, hidden),
      reorder: (ids) => reorderWorkingFileColumns(area, ids),
      remove: (columnId) => deleteWorkingFileColumn(area, columnId),
    }),
    [area],
  );
  const copy: WorkingLinkBoardCopy = {
    title: t("tieuDe"),
    description: t(`moTa.${area}`),
    tableLabel: t("bang"),
    empty: t("chuaCoFile"),
    emptyHintAdd: t("chuaCoFileGoiYThem"),
    emptyHint: t("chuaCoFileGoiY"),
    truncated: t("gioiHan"),
    note: t("ghiChuQuyen"),
    addTitle: t("themFile"),
    editTitle: t("suaFile"),
    deleteDescription: (name) => t("xoaMoTa", { name }),
    columns: {
      title: t("cotTieuDe"),
      description: t(`cotMoTa.${area}`),
      deleteDescription: t("xoaCotMoTa"),
      appliesTo: t(`apDung.${area}`),
    },
  };
  return <WorkingLinkBoard data={data} api={api} columnApi={columnApi} copy={copy} />;
}
