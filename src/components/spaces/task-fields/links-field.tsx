"use client";

import { useState } from "react";
import { safeHttpUrl } from "@/lib/utils";
import { useTranslations } from "next-intl";

/** Danh sách link (đầu vào / kết quả — OGS-35): thêm bằng ô nhập + Enter, xoá từng link. Máy chủ kiểm http(s) + tối đa 20 link. */
export function LinksField({ label, value, onSave, disabled = false }: {
  label: string;
  value: readonly string[];
  onSave: (links: string[]) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("components.spaces.taskFields.linksField");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add() {
    const link = draft.trim();
    if (!link) return;
    if (!/^https?:\/\//i.test(link)) { setError(t("linkPhaiBatDauBang")); return; }
    setError(null);
    setDraft("");
    if (!value.includes(link)) onSave([...value, link]);
  }

  return (
    <div className="space-y-1">
      {value.length > 0 && (
        <ul className="space-y-1">
          {value.map((link) => (
            <li key={link} className="flex items-center gap-2 rounded-md bg-slate-50 px-2 py-1 text-[12px] max-md:min-h-10 max-md:text-[16px]">
              <a href={safeHttpUrl(link)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-blue-600 hover:underline" title={link}>{link}</a>
              {!disabled && (
                <button type="button" onClick={() => onSave(value.filter((l) => l !== link))} aria-label={t("xoaLink", { link })}
                  className="shrink-0 rounded px-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600 max-md:h-9 max-md:w-9">✕</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && (
        <div className="flex items-center gap-1">
          <input type="url" value={draft} onChange={(e) => { setDraft(e.target.value); setError(null); }} aria-label={t("them", { value: label.toLowerCase() })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            placeholder={t("https")}
            className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400 max-md:h-10 max-md:text-[16px]" />
          {/* OGS-262: nút "Thêm" luôn đủ chữ (không xuống dòng / bị co); điện thoại cao 40px, chữ 14px như các nút khác của panel. */}
          <button type="button" onClick={add} disabled={!draft.trim()}
            className="h-8 shrink-0 whitespace-nowrap rounded-md border border-slate-200 px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 max-md:h-10 max-md:min-w-16 max-md:px-3 max-md:text-[14px]">{t("them2")}</button>
        </div>
      )}
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {disabled && value.length === 0 && <p className="text-[12px] text-slate-400 max-md:text-[16px]">{t("chuaCo")}</p>}
    </div>
  );
}
