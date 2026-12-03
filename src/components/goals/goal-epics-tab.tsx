"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarRange, ListChecks, Plus, Unlink } from "lucide-react";
import { setEpicGoal } from "@/actions/goal-epics";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { EpicGlyph, EpicStatusBadge, LinkEpicDialog } from "@/components/goals/link-epic-dialog";
import { fmtDateVN } from "@/lib/date-range";
import type { GoalEpicItem } from "@/lib/goal-types";
import { actionErrorMessage } from "@/lib/action-error";

// Tab "Epic" của goal: epic đang gắn, nhóm theo space. Gắn/gỡ = sửa epic → server kiểm quyền sửa epic.
// Số việc xong của epic CHỈ để tham khảo — không tác động trạng thái / điểm của goal.

export interface GoalEpicsTabProps {
  goalId: string;
  goalTitle: string;
  epics: GoalEpicItem[];
}

interface SpaceGroup {
  id: string;
  space: GoalEpicItem["space"];
  epics: GoalEpicItem[];
}

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

/** Nhóm theo space (giữ thứ tự epic từ server), space xếp theo tên. */
function groupBySpace(epics: GoalEpicItem[]): SpaceGroup[] {
  const byId = new Map<string, SpaceGroup>();
  for (const epic of epics) {
    const id = epic.space?.id ?? "";
    const group = byId.get(id);
    byId.set(id, group ? { ...group, epics: [...group.epics, epic] } : { id, space: epic.space, epics: [epic] });
  }
  return [...byId.values()].sort((a, b) => (a.space?.name ?? "").localeCompare(b.space?.name ?? "", "vi"));
}

function dateRangeLabel(start: Date | null, end: Date | null): string | null {
  const from = fmtDateVN(start);
  const to = fmtDateVN(end);
  if (from && to) return `${from} – ${to}`;
  if (from) return `Từ ${from}`;
  if (to) return `Đến ${to}`;
  return null;
}

function epicLabel(epic: GoalEpicItem): string {
  return epic.key ? `${epic.key} ${epic.title}` : epic.title;
}

export function GoalEpicsTab({ goalId, goalTitle, epics }: GoalEpicsTabProps) {
  const router = useRouter();
  const [linkOpen, setLinkOpen] = useState(false);
  const [confirmEpic, setConfirmEpic] = useState<GoalEpicItem | null>(null);
  const [unlinkingId, setUnlinkingId] = useState<string | null>(null);
  const groups = useMemo(() => groupBySpace(epics), [epics]);

  async function unlink(epic: GoalEpicItem) {
    setConfirmEpic(null);
    setUnlinkingId(epic.id);
    try {
      await setEpicGoal(epic.id, null);
      toast.success("Đã gỡ epic khỏi goal");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không gỡ được epic"));
    } finally {
      setUnlinkingId(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-semibold text-slate-800">{epics.length} epic</h3>
          {epics.length > 0 && (
            <p className="text-[12px] text-slate-500">Tiến độ epic chỉ để tham khảo, không tự cập nhật goal.</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setLinkOpen(true)}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 ${FOCUS_RING}`}
        >
          <Plus size={14} aria-hidden />
          Gắn epic
        </button>
      </div>

      {epics.length === 0 ? (
        <EmptyState />
      ) : (
        groups.map((group) => (
          <section key={group.id} aria-label={group.space ? `Space ${group.space.name}` : "Không thuộc space"}>
            <SpaceHeader group={group} />
            <ul>
              {group.epics.map((epic) => (
                <EpicRow
                  key={epic.id}
                  epic={epic}
                  busy={unlinkingId === epic.id}
                  onUnlink={epic.canEdit ? () => setConfirmEpic(epic) : undefined}
                />
              ))}
            </ul>
          </section>
        ))
      )}

      {linkOpen && <LinkEpicDialog goalId={goalId} goalTitle={goalTitle} onClose={() => setLinkOpen(false)} />}
      <ConfirmDialog
        open={confirmEpic !== null}
        title="Gỡ epic khỏi goal?"
        description={confirmEpic ? `“${epicLabel(confirmEpic)}” sẽ không còn gắn với goal này. Epic không bị xoá.` : undefined}
        confirmLabel="Gỡ khỏi goal"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={() => confirmEpic && unlink(confirmEpic)}
        onCancel={() => setConfirmEpic(null)}
      />
    </div>
  );
}

function SpaceHeader({ group }: { group: SpaceGroup }) {
  const { space } = group;
  return (
    <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-1.5">
      <span className="min-w-0 truncate text-[12px] font-semibold text-slate-700">{space?.name ?? "Không thuộc space"}</span>
      {space && (
        <>
          <span className="text-[12px] text-slate-400" aria-hidden>·</span>
          <span className="shrink-0 font-mono text-[11px] text-slate-600">{space.key}</span>
          <Link
            href={`/spaces/${space.id}/timeline`}
            className={`ml-auto shrink-0 rounded text-[12px] font-medium text-blue-600 hover:underline ${FOCUS_RING}`}
          >
            Xem Timeline
          </Link>
        </>
      )}
    </div>
  );
}

/** onUnlink undefined = user không sửa được epic (edit_issue) → không hiện nút gỡ. */
function EpicRow({ epic, busy, onUnlink }: { epic: GoalEpicItem; busy: boolean; onUnlink?: () => void }) {
  const range = dateRangeLabel(epic.startDate, epic.endDate);
  const titleClass = "min-w-0 truncate text-[13px] font-medium text-slate-800";
  return (
    <li
      aria-busy={busy}
      className={`flex items-start gap-3 border-b border-slate-100 px-4 py-2.5 transition-colors last:border-b-0 hover:bg-slate-50 ${busy ? "opacity-50" : ""}`}
    >
      <span className="mt-0.5 shrink-0">
        <EpicGlyph />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          {epic.key && <span className="shrink-0 font-mono text-[11px] text-slate-600">{epic.key}</span>}
          {epic.space ? (
            <Link
              href={`/spaces/${epic.space.id}/work-items/${epic.id}`}
              className={`${titleClass} rounded transition-colors hover:text-blue-600 hover:underline ${FOCUS_RING}`}
            >
              {epic.title}
            </Link>
          ) : (
            <span className={titleClass}>{epic.title}</span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
          <EpicStatusBadge status={epic.status} />
          {range && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarRange size={13} className="text-slate-400" aria-hidden />
              {range}
            </span>
          )}
          <span className="inline-flex items-center gap-1" title="Chỉ để tham khảo, không ảnh hưởng goal">
            <ListChecks size={13} className="text-slate-400" aria-hidden />
            {epic.childTotal > 0 ? `${epic.childDone}/${epic.childTotal} việc xong` : "Chưa có việc con"}
          </span>
        </div>
      </div>
      <PersonAvatar person={epic.assignee} size={22} className="mt-0.5" />
      {onUnlink ? (
        <button
          type="button"
          onClick={onUnlink}
          disabled={busy}
          aria-label={`Gỡ khỏi goal: ${epicLabel(epic)}`}
          title="Gỡ khỏi goal"
          className={`-my-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed ${FOCUS_RING}`}
        >
          <Unlink size={15} aria-hidden />
        </button>
      ) : (
        <span aria-hidden className="h-8 w-8 shrink-0" />
      )}
    </li>
  );
}

function EmptyState() {
  return (
    <div className="px-4 py-10 text-center">
      <span className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-violet-50">
        <EpicGlyph size={18} />
      </span>
      <p className="text-[13px] font-semibold text-slate-800">Chưa có epic nào gắn với goal này</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">
        Bấm “Gắn epic” ở trên, hoặc chọn goal ngay trong epic (trường Goal). Goal sẽ hiện trên Timeline của các space có epic được gắn.
      </p>
    </div>
  );
}
