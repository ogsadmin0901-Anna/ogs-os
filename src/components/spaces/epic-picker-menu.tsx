"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

interface EpicOption {
  id: string;
  title: string;
}

interface EpicPickerMenuProps {
  epics: EpicOption[];
  /** Epic hiện đang gán (để highlight). */
  currentId?: string | null;
  /** Hiện mục "No Epic" để gỡ gán (backlog row). */
  includeNoEpic?: boolean;
  /** null = chọn "No Epic". */
  onPick: (epicId: string | null) => void;
  /** Đóng dropdown khi nhấn Escape. */
  onClose?: () => void;
}

/**
 * Nội dung dropdown chọn Epic CÓ Ô TÌM KIẾM — dùng chung cho inline picker ở backlog row
 * và nút "Add parent" trong side-panel. Parent tự render container absolute (vị trí + width),
 * component này lo phần search + danh sách lọc + scroll. Filter client-side theo title.
 * Enter = chọn kết quả đầu; Escape = đóng (qua onClose).
 */
export function EpicPickerMenu({ epics, currentId, includeNoEpic = false, onPick, onClose }: EpicPickerMenuProps) {
  const t = useTranslations("components.spaces.epicPickerMenu");
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const filtered = q ? epics.filter((e) => e.title.toLowerCase().includes(q)) : epics;

  return (
    <>
      <div className="border-b border-slate-100 p-1.5">
        <input
          autoFocus
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" && filtered.length > 0) { e.preventDefault(); onPick(filtered[0].id); }
            else if (e.key === "Escape") { e.preventDefault(); onClose?.(); }
          }}
          placeholder={t("timEpic")}
          aria-label={t("timEpic2")}
          className="w-full rounded-md bg-slate-50 px-2 py-1 text-[11px] text-slate-700 outline-none placeholder:text-slate-400 focus:bg-slate-100"
        />
      </div>
      <div role="listbox" className="max-h-[200px] overflow-y-auto py-1">
        {includeNoEpic && (
          <button
            type="button"
            role="option"
            aria-selected={!currentId}
            onClick={(e) => { e.stopPropagation(); onPick(null); }}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${!currentId ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-500 hover:bg-slate-50"}`}
          >
            {t("noEpic")}
          </button>
        )}
        {filtered.length === 0 ? (
          <div className="px-3 py-3 text-center text-[11px] text-slate-400">{t("khongTimThayEpic")}</div>
        ) : (
          filtered.map((ep) => (
            <button
              key={ep.id}
              type="button"
              role="option"
              aria-selected={currentId === ep.id}
              onClick={(e) => { e.stopPropagation(); onPick(ep.id); }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${currentId === ep.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" className="shrink-0">
                <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
              </svg>
              <span className="truncate">{ep.title}</span>
            </button>
          ))
        )}
      </div>
    </>
  );
}
