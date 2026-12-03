"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { getWorkItem } from "@/actions/work-items";
import { actionErrorMessage } from "@/lib/action-error";
import { intakeItemKey } from "@/lib/intake";
import { SidePanel } from "@/components/side-panel";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import type { IntakeEpic, IntakePerson, IntakeRef, IntakeWorkItemType } from "./types";

// Lazy — kéo theo editor @tiptap; chỉ nạp khi panel mở (như space-backlog.tsx).
const WorkItemDetailPanel = lazy(() =>
  import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })),
);

type PanelItem = NonNullable<Awaited<ReturnType<typeof getWorkItem>>>;
type DetailItem = Parameters<typeof WorkItemDetailPanel>[0]["item"];

function PanelSkeleton() {
  return (
    <div className="space-y-4 p-5" aria-busy="true" aria-label="Đang tải">
      <div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" />
      <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}

interface WorkItemIntakePanelProps {
  /** Item đang mở (null = đóng). */
  itemId: string | null;
  onOpenItem: (id: string) => void;
  onClose: () => void;
  spaceId: string;
  spaceKey: string;
  members: IntakePerson[];
  epics: IntakeEpic[];
  workItemTypes: IntakeWorkItemType[];
  sprints: IntakeRef[];
  releases: IntakeRef[];
}

/** Side panel của tab Discovery: cùng WorkItemDetailPanel với Backlog (thanh intake do panel tự hiện). */
export function WorkItemIntakePanel({
  itemId, onOpenItem, onClose, spaceId, spaceKey, members, epics, workItemTypes, sprints, releases,
}: WorkItemIntakePanelProps) {
  const [loaded, setLoaded] = useState<{ id: string; item: PanelItem } | null>(null);

  useEffect(() => {
    if (!itemId) return;
    let alive = true;
    getWorkItem(itemId)
      .then((item) => {
        if (!alive) return;
        if (item) setLoaded({ id: itemId, item });
        else { toast.error("Mục này không tồn tại hoặc đã bị xoá"); onClose(); }
      })
      .catch((err) => {
        if (!alive) return;
        toast.error(actionErrorMessage(err, "Không mở được mục này"));
        onClose();
      });
    return () => { alive = false; };
  }, [itemId, onClose]);

  const item = loaded && loaded.id === itemId ? loaded.item : null;
  const key = item ? intakeItemKey(spaceKey, item.taskNumber) : null;

  return (
    <SidePanel open={itemId !== null} onClose={onClose} width="w-full sm:w-[45vw] sm:min-w-[480px]"
      title={item ? (
        <div className="flex items-center gap-1.5 text-[12px]">
          {item.parent && (
            <>
              <button type="button" onClick={() => onOpenItem(item.parent!.id)} title={`Mở ${item.parent.title}`}
                className="max-w-[180px] truncate font-semibold text-blue-600 hover:underline">
                {intakeItemKey(spaceKey, item.parent.taskNumber) ?? item.parent.title}
              </button>
              <span className="text-slate-300" aria-hidden>/</span>
            </>
          )}
          <WorkItemTypeIcon type={item.workItemType} size={13} />
          {key && (
            <Link href={`/spaces/${spaceId}/work-items/${item.id}`} className="font-mono font-semibold text-blue-600 hover:underline">{key}</Link>
          )}
        </div>
      ) : null}>
      {item ? (
        <Suspense fallback={<PanelSkeleton />}>
          <WorkItemDetailPanel key={item.id} item={item as unknown as DetailItem} members={members} epics={epics}
            workItemTypes={workItemTypes} sprints={sprints} releases={releases}
            spaceId={spaceId} spaceKey={spaceKey} onOpenItem={onOpenItem} onDeleted={onClose} />
        </Suspense>
      ) : <PanelSkeleton />}
    </SidePanel>
  );
}
