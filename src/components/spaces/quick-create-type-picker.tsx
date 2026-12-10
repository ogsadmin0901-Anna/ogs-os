"use client";

import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { useTranslations } from "next-intl";

interface WorkItemType {
  id: string;
  name: string;
  icon: string;
  color: string;
}

/**
 * Type picker cho ô tạo nhanh work item (Story/Task/Bug/Subtask…) — loại "Epic" bị ẩn
 * (epic quản lý ở Timeline). Dùng chung cho backlog quick-create và timeline "thêm việc con".
 */
export function QuickCreateTypePicker({
  workItemTypes,
  selectedId,
  onSelect,
  spaceId,
}: {
  workItemTypes: WorkItemType[];
  selectedId: string;
  onSelect: (id: string) => void;
  spaceId: string;
}) {
  const tr = useTranslations("components.spaces.quickCreateTypePicker");
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  // Ô tạo nhanh thường nằm cuối danh sách (sát đáy màn hình) → menu tự lật lên / cuộn trong.
  const { style: menuPosition } = useDropdownPosition(open, btnRef, menuRef);

  // Epic = container, Subtask = sub-item mặc định của mọi loại CV — không tạo trực tiếp ở đây.
  const creatableTypes = workItemTypes.filter((t) => {
    const n = t.name.toLowerCase();
    return n !== "epic" && n !== "subtask";
  });
  const selectedType = creatableTypes.find((t) => t.id === selectedId) ?? creatableTypes[0] ?? null;

  // selectedId của caller không phải loại tạo được (vd backlog mặc định = type đầu tiên theo sortOrder = Epic):
  // nút hiện loại dự phòng ("Story") nhưng caller vẫn giữ id Epic → tạo ra Epic rồi biến khỏi backlog.
  // Đồng bộ loại đang hiển thị lên caller để thứ được tạo luôn khớp thứ người dùng thấy.
  const shownTypeId = selectedType?.id;
  useEffect(() => {
    if (shownTypeId && shownTypeId !== selectedId) onSelect(shownTypeId);
  }, [shownTypeId, selectedId, onSelect]);

  return (
    <>
      <button ref={btnRef} type="button" onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 text-[12px] font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-1 focus:ring-blue-400 transition-colors">
        <WorkItemTypeIcon type={selectedType} size={14} />
        <span>{selectedType?.name ?? tr("type")}</span>
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-slate-400" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <>
          <div className="fixed inset-0 z-[9998]"
            onMouseDown={(e) => { e.preventDefault(); setOpen(false); }} />
          <div ref={menuRef}
            className="flex w-[160px] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            style={menuPosition}
            onMouseDown={(e) => e.preventDefault()}>
            <div className="min-h-0 overflow-y-auto overscroll-contain">
              {creatableTypes.map((t) => (
                <button key={t.id} type="button"
                  onClick={(e) => { e.preventDefault(); onSelect(t.id); setOpen(false); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] transition-colors ${selectedId === t.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                  <WorkItemTypeIcon type={t} size={14} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>
            <div className="mt-1 shrink-0 border-t border-slate-100 pt-1">
              <Link href={`/spaces/${spaceId}/settings`} onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-500 hover:bg-slate-50">
                <span className="text-[11px]" aria-hidden="true">⚙</span>
                {tr("manageTypes")}
              </Link>
            </div>
          </div>
        </>,
        document.body
      )}
    </>
  );
}
