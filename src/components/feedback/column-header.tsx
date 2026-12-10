"use client";

import { useCallback, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ListFilter, MoreVertical, Settings, X } from "lucide-react";
import { Popover } from "./popover";
import { ColumnIcon } from "./column-icon";
import type { ColumnDef, Sort, SortKey } from "./feedback-view";
import { useTranslations } from "next-intl";

interface Props {
  column: ColumnDef;
  sort: Sort;
  filtered: boolean;
  onSort: (s: Sort) => void;
  onFilter: () => void;
  onSettings: () => void;
  onHide: () => void;
}

/** Tiêu đề cột kiểu Jira: icon + tên (bấm để đảo chiều sắp xếp), ⋮ mở menu. */
export function ColumnHeader({ column, sort, filtered, onSort, onFilter, onSettings, onHide }: Props) {
  const t = useTranslations("components.feedback.columnHeader");
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const sortKey = column.key as SortKey;
  const active = column.sortable && sort.key === sortKey;

  const item = "flex w-full items-center gap-3 px-4 py-2 text-left text-[14px] text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent";
  const run = (fn: () => void) => () => {
    close();
    fn();
  };

  return (
    <div className={`group flex items-center gap-1 ${column.center ? "justify-center" : ""}`}>
      <button
        type="button"
        disabled={!column.sortable}
        onClick={() => onSort({ key: sortKey, dir: active && sort.dir === "desc" ? "asc" : "desc" })}
        className={`flex min-w-0 items-center gap-1.5 rounded px-1 py-0.5 enabled:hover:bg-slate-200/60 disabled:cursor-default ${active ? "text-slate-900" : ""}`}
      >
        <ColumnIcon column={column.key} />
        <span className="truncate">{column.label}</span>
        {active && (sort.dir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />)}
        {filtered && <ListFilter size={12} className="shrink-0 text-blue-600" aria-label={t("dangLoc")} />}
      </button>
      <button
        ref={btnRef}
        type="button"
        aria-label={t("menu", { label: column.label })}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 ${open ? "bg-slate-200/60 text-slate-700 opacity-100" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`}
      >
        <MoreVertical size={14} />
      </button>
      {open && (
        <Popover anchorRef={btnRef} onClose={close} width={230} maxHeight={260}>
          <div className="py-1.5 text-left font-normal normal-case tracking-normal">
            <button type="button" className={item} onClick={run(onSettings)}>
              <Settings size={16} /> {t("fieldSettings")}
            </button>
            <div className="my-1.5 border-t border-slate-100" />
            <button type="button" className={item} disabled={!column.sortable} onClick={run(() => onSort({ key: sortKey, dir: "asc" }))}>
              <ArrowUp size={16} /> {t("sortAscending")}
            </button>
            <button type="button" className={item} disabled={!column.sortable} onClick={run(() => onSort({ key: sortKey, dir: "desc" }))}>
              <ArrowDown size={16} /> {t("sortDescending")}
            </button>
            <div className="my-1.5 border-t border-slate-100" />
            <button type="button" className={item} disabled={!column.filterable} onClick={run(onFilter)}>
              <ListFilter size={16} /> {t("filter")}
            </button>
            <div className="my-1.5 border-t border-slate-100" />
            <button type="button" className={item} disabled={!column.hideable} onClick={run(onHide)}>
              <X size={16} /> {t("removeFromView")}
            </button>
          </div>
        </Popover>
      )}
    </div>
  );
}
