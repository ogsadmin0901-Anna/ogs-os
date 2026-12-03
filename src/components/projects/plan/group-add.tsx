"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { addProjectGroup, linkProjectEpic } from "@/actions/projects";
import { CustomSelect } from "@/components/custom-select";
import type { AvailableEpic, ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { isValidRange, NO_VALUE, PersonSelect } from "../project-fields";
import { FOCUS, INPUT, SECONDARY_BUTTON, SUBMIT_BUTTON } from "../project-ui";
import { useProjectAction } from "../use-project-action";

// "Thêm epic" cuối kế hoạch (dạng danh sách): tạo epic mới (tên giữ nguyên như gõ, người phụ trách + ngày không bắt buộc — sản
// phẩm theo dự án) hoặc lấy 1 epic có sẵn của space chưa thuộc dự án nào. Epic vẫn hiện ở Backlog / Timeline chung.

const SUB_LABEL = "mb-1 block text-[12px] font-medium text-slate-600";

type Mode = "new" | "existing";

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const name = useId();
  const options: { value: Mode; label: string }[] = [
    { value: "new", label: "Epic mới" },
    { value: "existing", label: "Chọn epic có sẵn" },
  ];
  return (
    <div role="radiogroup" aria-label="Cách thêm epic" className="inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5">
      {options.map((o) => {
        const on = mode === o.value;
        return (
          <label
            key={o.value}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-500/60",
              on ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            <input type="radio" name={name} value={o.value} checked={on} onChange={() => onChange(o.value)} className="sr-only" />
            {o.label}
          </label>
        );
      })}
    </div>
  );
}

const epicOption = (e: AvailableEpic) => ({ value: e.id, label: `${e.key} · ${e.title}` });

function NewEpicFields({
  detail,
  title,
  onTitle,
  assigneeId,
  onAssignee,
  start,
  onStart,
  end,
  onEnd,
}: {
  detail: ProjectDetail;
  title: string;
  onTitle: (v: string) => void;
  assigneeId: string;
  onAssignee: (v: string) => void;
  start: string;
  onStart: (v: string) => void;
  end: string;
  onEnd: (v: string) => void;
}) {
  const titleId = useId();
  const startId = useId();
  const endId = useId();
  const invalidRange = !isValidRange(start, end);
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_180px]">
        <div className="min-w-0">
          <label htmlFor={titleId} className={SUB_LABEL}>
            Tên epic
          </label>
          <input
            id={titleId}
            autoFocus
            maxLength={WORK_ITEM_TITLE_MAX}
            value={title}
            onChange={(e) => onTitle(e.target.value)}
            placeholder="VD: Chuẩn bị sân khấu, Truyền thông, Tài trợ"
            className={INPUT}
          />
        </div>
        <div className="min-w-0">
          <span className={SUB_LABEL}>Người phụ trách</span>
          <PersonSelect aria-label="Người phụ trách epic" members={detail.members} value={assigneeId} onChange={onAssignee} emptyLabel="Chưa chọn" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:max-w-sm">
        <div className="min-w-0">
          <label htmlFor={startId} className={SUB_LABEL}>
            Bắt đầu
          </label>
          <input id={startId} type="date" value={start} onChange={(e) => onStart(e.target.value)} className={cn(INPUT, "tabular-nums")} />
        </div>
        <div className="min-w-0">
          <label htmlFor={endId} className={SUB_LABEL}>
            Kết thúc
          </label>
          <input
            id={endId}
            type="date"
            min={start || undefined}
            value={end}
            aria-invalid={invalidRange}
            onChange={(e) => onEnd(e.target.value)}
            className={cn(INPUT, "tabular-nums")}
          />
        </div>
      </div>
      {invalidRange && (
        <p role="alert" className="text-[12px] font-medium text-rose-700">
          Ngày kết thúc phải từ ngày bắt đầu trở đi
        </p>
      )}
    </div>
  );
}

export function GroupAdd({ detail, primary = false }: { detail: ProjectDetail; primary?: boolean }) {
  const { busy, run } = useProjectAction();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("new");
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState(NO_VALUE);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [epicId, setEpicId] = useState(NO_VALUE);
  const available = detail.availableEpics;

  const close = () => {
    setOpen(false);
    setMode("new");
    setTitle("");
    setAssigneeId(NO_VALUE);
    setStart("");
    setEnd("");
    setEpicId(NO_VALUE);
  };

  if (!open) {
    return (
      <button
        type="button"
        data-group-add-open
        onClick={() => setOpen(true)}
        className={cn(
          "flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-3 text-[13px] font-semibold transition-colors",
          primary ? "border-blue-300 bg-blue-50/50 text-blue-700 hover:bg-blue-50" : "border-slate-300 text-slate-700 hover:border-blue-300 hover:text-blue-700",
          FOCUS,
        )}
      >
        <Plus size={15} aria-hidden />
        {primary ? "Tạo epic đầu tiên" : "Thêm epic"}
      </button>
    );
  }

  const createNew = async () => {
    const name = title.trim();
    if (!name || !isValidRange(start, end)) return;
    const ok = await run(
      () =>
        addProjectGroup({
          projectId: detail.id,
          title: name,
          assigneeId: assigneeId || null,
          startDate: start || null,
          endDate: end || null,
        }),
      { ok: `Đã thêm epic “${name}”`, fail: "Không thêm được epic" },
    );
    if (ok) close();
  };
  const linkExisting = async () => {
    const epic = available.find((e) => e.id === epicId);
    if (!epic) return;
    const ok = await run(() => linkProjectEpic({ projectId: detail.id, epicId: epic.id }), {
      ok: `Đã thêm “${epic.title}” vào dự án`,
      fail: "Không thêm được epic",
    });
    if (ok) close();
  };
  const canSubmit =
    !busy && (mode === "new" ? title.trim().length > 0 && isValidRange(start, end) : available.some((e) => e.id === epicId));

  return (
    <form
      data-group-add
      aria-label="Thêm epic"
      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        void (mode === "new" ? createNew() : linkExisting());
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented && !busy) {
          e.preventDefault();
          close();
        }
      }}
    >
      {available.length > 0 && <ModeSwitch mode={mode} onChange={setMode} />}
      {mode === "new" ? (
        <NewEpicFields
          detail={detail}
          title={title}
          onTitle={setTitle}
          assigneeId={assigneeId}
          onAssignee={setAssigneeId}
          start={start}
          onStart={setStart}
          end={end}
          onEnd={setEnd}
        />
      ) : (
        <div className="space-y-1.5 sm:max-w-md">
          <span className={SUB_LABEL}>Epic có sẵn trong space</span>
          <CustomSelect
            size="sm"
            aria-label="Chọn epic có sẵn"
            placeholder="Chọn epic…"
            value={epicId}
            onChange={setEpicId}
            menuMinWidth={320}
            options={available.map(epicOption)}
          />
          <p className="text-[12px] text-slate-500">Epic và các việc bên trong được đưa vào dự án, vẫn giữ nguyên ở Backlog và Timeline.</p>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={close} disabled={busy} className={cn(SECONDARY_BUTTON, "h-8 px-3")}>
          Huỷ
        </button>
        <button type="submit" disabled={!canSubmit} className={cn(SUBMIT_BUTTON, "h-8 px-3.5")}>
          {busy ? "Đang thêm…" : mode === "new" ? "Tạo epic" : "Thêm vào dự án"}
        </button>
      </div>
    </form>
  );
}
