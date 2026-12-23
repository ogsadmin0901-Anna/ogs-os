"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Download } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { EXPORT_PURPOSES, type ExportPurpose } from "@/lib/finance/finance-export-model";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { cn } from "@/lib/utils";

// Nút Xuất Excel của /finance (OGS-203): menu 6 mục đích, mỗi mục là link tải GET /api/finance/export?purpose=…&<query đang xem>
// (tab, mục con, Client, Brand, Status, From–To, period…). Máy chủ kiểm finance.view lại; file đặt tên OGS_FIN_<mục đích>_<từ>_<đến>.xlsx.

export function FinanceExportMenu({ query }: { query: string }) {
  const t = useTranslations("components.finance.export");
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const { style } = useDropdownPosition(open, triggerRef, menuRef, { flipX: true });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !triggerRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const href = (purpose: ExportPurpose) => `/api/finance/export?purpose=${purpose}${query ? `&${query}` : ""}`;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className={cn(BTN_GHOST, "h-8 px-3 text-[12px]")}
      >
        <Download size={13} aria-hidden /> {t("xuatExcel")} <ChevronDown size={12} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={t("xuatExcel")}
            style={style}
            className="flex w-[300px] flex-col overflow-y-auto rounded-lg border border-os-line bg-white p-1 shadow-lg"
          >
            {EXPORT_PURPOSES.map((p, i) => (
              <a
                key={p}
                role="menuitem"
                href={href(p)}
                download
                onClick={() => setOpen(false)}
                className="flex flex-col rounded-md px-3 py-2 text-left hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
              >
                <span className="text-[12px] font-semibold text-slate-800">{`${i + 1}. ${t(`purpose.${p}`)}`}</span>
                <span className="text-[11px] text-slate-500">{t(`purposeHint.${p}`)}</span>
              </a>
            ))}
            <p className="border-t border-os-line px-3 py-2 text-[11px] text-slate-500">{t("theoBoLoc")}</p>
          </div>,
          document.body,
        )}
    </>
  );
}
