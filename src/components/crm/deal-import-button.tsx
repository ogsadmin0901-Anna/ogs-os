"use client";

import { useState } from "react";
import { Upload } from "lucide-react";
import { DealImportDialog } from "@/components/crm/deal-import-dialog";
import { useTranslations } from "next-intl";

/** Nút "Import deal (Excel)" — file Sale Funnel export từ Jira hoặc file mẫu (đặt ở tab Sheets của space CRM). */
export function DealImportButton({ spaceId }: { spaceId: string }) {
  const t = useTranslations("components.crm.dealImportButton");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
        <Upload size={13} aria-hidden /> {t("importDealExcel")}
      </button>
      {open && <DealImportDialog spaceId={spaceId} onClose={() => setOpen(false)} />}
    </>
  );
}
