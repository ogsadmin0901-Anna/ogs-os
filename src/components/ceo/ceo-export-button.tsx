"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { exportCeoListCsv } from "@/actions/ceo-overview";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Xuất CSV danh sách chung (OGS-36): máy chủ kiểm quyền + lấy đúng hàm chọn ID của thẻ → CSV khớp số trên thẻ và phạm vi được xem.

const REVOKE_DELAY_MS = 1000;

export function CeoExportButton({ params, disabled }: { params: Record<string, string>; disabled?: boolean }) {
  const t = useTranslations("components.ceo.ceoExportButton");
  const [busy, setBusy] = useState(false);

  async function onExport() {
    setBusy(true);
    try {
      const { filename, csv, count } = await exportCeoListCsv(params);
      const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
      toast.success(t("daXuatDong", { count }));
    } catch (e) {
      toast.error(actionErrorMessage(e, t("khongXuatDuocCSV")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={onExport}
      disabled={busy || disabled}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <Download size={14} aria-hidden />
      {busy ? t("dangXuat") : t("xuatCSV")}
    </button>
  );
}
