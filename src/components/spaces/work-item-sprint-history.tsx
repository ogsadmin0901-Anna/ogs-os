"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { X } from "lucide-react";
import { changeWorkItemSprint, getWorkItemSprintChoices, getWorkItemSprints, removeWorkItemFromSprint } from "@/actions/work-item-sprints";
import { actionErrorMessage } from "@/lib/action-error";
import { toastActionError } from "@/lib/toast-helpers";
import {
  BACKLOG_CHOICE,
  sprintRangeLabel,
  sprintStatusLabel,
  type SprintChoice,
  type SprintHistoryEntry,
  type SprintHistoryStatus,
} from "@/lib/sprint-history";
import { FieldRow, PanelSection as Section } from "@/components/panel/panel-kit";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

// Mục "Sprint" trong panel work item / subtask (owner 2026-11-03): mọi sprint việc đã đi qua, cũ → mới — việc chưa xong bị
// kéo sang sprint sau vẫn thấy sprint trước. Ghi sai → gỡ (gỡ sprint hiện tại = việc về backlog). Subtask: xem sprint của
// việc cha, không gỡ ở đây. Dữ liệu: src/actions/work-item-sprints.ts.
// EXC-1789: ô "Sprint sẽ làm" (người sửa được việc, không ở subtask) — chọn Backlog / sprint đang chạy / sắp tới, không ra
// Backlog kéo thả. Sprint đã xong không bao giờ có trong ô chọn (hệ thống chặn đưa việc vào sprint đã xong).

const STATUS_CHIP: Record<SprintHistoryStatus, string> = {
  ACTIVE: "bg-blue-50 text-blue-700 ring-blue-200",
  PLANNING: "bg-amber-50 text-amber-700 ring-amber-200",
  COMPLETED: "bg-slate-100 text-slate-600 ring-slate-200",
};

interface Props {
  workItemId: string;
  /** Sprint hiện tại của việc — đổi (sửa trong form) → tải lại danh sách. */
  currentSprintId: string | null;
  canEdit: boolean;
  /** Subtask: tên việc cha → danh sách là của việc cha, chỉ xem. */
  inheritedFrom?: string | null;
}

export function WorkItemSprintHistory({ workItemId, currentSprintId, canEdit, inheritedFrom = null }: Props) {
  const router = useRouter();
  const [entries, setEntries] = useState<SprintHistoryEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<SprintHistoryEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const removable = canEdit && !inheritedFrom;
  const [choices, setChoices] = useState<SprintChoice[] | null>(null);
  const [choicesError, setChoicesError] = useState(false);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (!removable) return;
    let cancelled = false;
    getWorkItemSprintChoices(workItemId)
      .then((rows) => { if (!cancelled) { setChoices(rows); setChoicesError(false); } })
      .catch(() => { if (!cancelled) { setChoices([]); setChoicesError(true); } });
    return () => { cancelled = true; };
  }, [workItemId, removable]);

  // Sprint hiện tại lấy từ danh sách vừa tải (lưu lỗi → danh sách không đổi → ô chọn giữ sprint cũ).
  const currentEntry = entries?.find((entry) => entry.current) ?? null;
  const currentId = entries ? currentEntry?.sprintId ?? null : currentSprintId;
  const options = useMemo<CustomSelectOption[]>(
    () => [
      { value: BACKLOG_CHOICE, label: "Backlog" },
      ...(choices ?? []).map((choice) => ({ value: choice.id, label: `${choice.name} · ${sprintStatusLabel(choice.status)}` })),
    ],
    [choices],
  );
  const selectValue = currentId ?? BACKLOG_CHOICE;
  // Việc còn nằm ở sprint đã xong: sprint đó không có trong ô chọn → hiện tên làm chữ mờ, chọn sprint khác để chuyển.
  const selectPlaceholder = currentEntry ? `${currentEntry.name} · ${sprintStatusLabel(currentEntry.status)}` : "Chọn sprint";

  async function changeSprint(value: string) {
    const targetId = value === BACKLOG_CHOICE ? null : value;
    if (targetId === currentId) return;
    const targetName = targetId ? choices?.find((choice) => choice.id === targetId)?.name ?? "sprint" : null;
    setMoving(true);
    try {
      setEntries(await changeWorkItemSprint(workItemId, targetId));
      toast.success(targetName ? `Đã chuyển việc vào ${targetName}` : "Đã đưa việc về Backlog");
      router.refresh();
    } catch (err) {
      toastActionError(err, "Không đổi được sprint — thử lại sau");
    } finally {
      setMoving(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    getWorkItemSprints(workItemId)
      .then((rows) => { if (!cancelled) { setEntries(rows); setLoadError(null); } })
      .catch((err) => { if (!cancelled) setLoadError(actionErrorMessage(err, "Không tải được danh sách sprint")); });
    return () => { cancelled = true; };
  }, [workItemId, currentSprintId]);

  async function confirmRemove() {
    if (!pending) return;
    setBusy(true);
    try {
      setEntries(await removeWorkItemFromSprint(workItemId, pending.sprintId));
      toast.success(pending.current ? `Đã gỡ khỏi ${pending.name} — việc về backlog` : `Đã gỡ ${pending.name} khỏi danh sách`);
      setPending(null);
      if (pending.current) router.refresh();
    } catch (err) {
      toastActionError(err, "Không gỡ được sprint");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Sprint" action={entries && entries.length > 0 ? `${entries.length} sprint` : undefined}>
      <div data-sprint-history className="px-1">
        {inheritedFrom && <p className="pb-1.5 text-[11px] text-slate-500">Theo việc cha · {inheritedFrom}</p>}
        {removable && (
          <div data-sprint-picker className="-mx-1 pb-1">
            <FieldRow label="Sprint sẽ làm">
              <CustomSelect
                value={selectValue}
                onChange={changeSprint}
                options={options}
                placeholder={selectPlaceholder}
                size="sm"
                disabled={moving || choices === null || entries === null}
                aria-label="Sprint sẽ làm"
                emptyText="Không có sprint nào"
              />
            </FieldRow>
            {choicesError && <p className="px-1 text-[11px] text-red-600">Không tải được danh sách sprint để chọn — tải lại trang.</p>}
          </div>
        )}
        {loadError ? (
          <p className="text-[12px] text-red-600">{loadError}</p>
        ) : entries === null ? (
          <p className="text-[12px] text-slate-400">Đang tải…</p>
        ) : entries.length === 0 ? (
          <p className="text-[12px] text-slate-500">Chưa vào sprint nào</p>
        ) : (
          <ol className="divide-y divide-slate-100">
            {entries.map((entry) => (
              <li key={entry.sprintId} data-sprint-entry={entry.sprintId} className="group flex min-h-9 items-center gap-2 py-1.5">
                <span className={`text-[13px] ${entry.current ? "font-semibold text-slate-900" : "text-slate-700"}`}>{entry.name}</span>
                <span className={`rounded px-1.5 py-px text-[10.5px] font-medium ring-1 ring-inset ${STATUS_CHIP[entry.status]}`}>
                  {sprintStatusLabel(entry.status)}
                </span>
                {entry.current && <span className="text-[10.5px] font-medium uppercase tracking-wide text-blue-600">Hiện tại</span>}
                <span className="ml-auto text-[11.5px] tabular-nums text-slate-500">{sprintRangeLabel(entry.startDate, entry.endDate)}</span>
                {removable && (
                  <button
                    type="button"
                    onClick={() => setPending(entry)}
                    aria-label={`Gỡ khỏi ${entry.name}`}
                    title={`Gỡ khỏi ${entry.name}`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 active:bg-red-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
      <ConfirmDialog
        open={pending !== null}
        title={pending ? `Gỡ khỏi ${pending.name}?` : ""}
        description={
          pending?.current
            ? "Đây là sprint hiện tại — việc sẽ về backlog."
            : "Chỉ xoá dòng này khỏi danh sách sprint đã qua; việc vẫn ở sprint hiện tại."
        }
        confirmLabel="Gỡ"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        busyLabel="Đang gỡ…"
        onConfirm={confirmRemove}
        onCancel={() => setPending(null)}
      />
    </Section>
  );
}
