"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { updateWorkItem } from "@/actions/work-items";
import { useTranslations } from "next-intl";

interface BreadcrumbItem {
  id: string;
  taskNumber: number | null;
  workItemType: { id: string; name: string; color: string; icon: string } | null;
  parent: { id: string; title: string; taskNumber: number | null } | null;
}

interface ItemPanelBreadcrumbProps {
  item: BreadcrumbItem;
  epics: { id: string; title: string }[];
  spaceId: string;
  spaceKey?: string | null;
  /** Mở lại panel item sau khi đổi parent (refresh dữ liệu). */
  onOpenItem: (id: string) => void;
}

/** Mã hiển thị: SPACE-123 nếu có spaceKey, không thì #123. */
function keyOf(spaceKey: string | null | undefined, taskNumber: number | null): string | null {
  if (taskNumber == null) return null;
  return spaceKey ? `${spaceKey}-${taskNumber}` : `#${taskNumber}`;
}

/**
 * Breadcrumb đầu side-panel work item: [epic cha | + Add parent] / [mã item].
 * Dùng chung cho backlog / pipeline / sheet để header panel đồng nhất (kể cả CRM deal).
 */
export function ItemPanelBreadcrumb({ item, epics, spaceId, spaceKey, onOpenItem }: ItemPanelBreadcrumbProps) {
  const t = useTranslations("components.spaces.itemPanelBreadcrumb");
  const router = useRouter();
  const [epicPickerOpen, setEpicPickerOpen] = useState(false);
  const parent = item.parent;
  const epicKey = keyOf(spaceKey, parent?.taskNumber ?? null);
  const itemKey = keyOf(spaceKey, item.taskNumber);

  return (
    <div className="flex items-center gap-1.5 text-[12px]">
      {parent ? (
        <span className="flex items-center gap-1 text-blue-600" title={parent.title}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
          {epicKey ? <span className="font-mono font-semibold">{epicKey}</span> : <span className="font-semibold truncate max-w-[140px]">{parent.title}</span>}
        </span>
      ) : (
        <div className="relative">
          <button onClick={() => setEpicPickerOpen((p) => !p)} className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
            <span className="font-medium">{t("addParent")}</span>
          </button>
          {epicPickerOpen && (
            <div className="absolute left-0 top-full z-50 mt-1 w-[220px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg max-h-[240px] overflow-auto">
              {epics.length === 0 ? (
                <p className="px-3 py-2 text-[12px] text-slate-500">{t("chuaCoEpicTrongSpace")}</p>
              ) : epics.map((e) => (
                <button key={e.id} onClick={async () => {
                  setEpicPickerOpen(false);
                  await updateWorkItem(item.id, { parentId: e.id });
                  onOpenItem(item.id);
                  router.refresh();
                }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                  <span className="truncate">{e.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <span className="text-slate-300">/</span>
      <div className="flex items-center gap-1">
        <WorkItemTypeIcon type={item.workItemType} size={13} />
        {itemKey && <Link href={`/spaces/${spaceId}/work-items/${item.id}`} className="font-mono font-semibold text-blue-600 hover:underline">{itemKey}</Link>}
      </div>
    </div>
  );
}
