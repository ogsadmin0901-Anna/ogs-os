"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, ListChecks, Pencil } from "lucide-react";
import { toast } from "sonner";
import { getWorkload, setWeeklyCapacity, type WorkloadData, type WorkloadFilterOptions } from "@/actions/workload";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, SectionCard, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { actionErrorMessage } from "@/lib/action-error";
import { calendarWeekStart, formatWeekTitle, vnToday, type Ymd } from "@/lib/calendar-time";
import {
  formatHours,
  freeHours,
  parseCapacityInput,
  shiftWeek,
  type WorkloadMissingTask,
  type WorkloadRow,
} from "@/lib/projects/workload-model";
import { cn } from "@/lib/utils";
import { TaskTitleLink } from "../tasks/task-panel";
import { GHOST_BUTTON, INPUT, workItemHref } from "../project-ui";

// Tab "Workload" của space (OGS-79, spec 02.4): thanh lọc Tuần (lùi / tiến / Tuần này) · Dự án · Team → bảng theo PIC 7 cột (mobile: thẻ
// mỗi người) + dòng "Chưa giao" ở cuối · ô Năng lực sửa tại chỗ (người có quyền sửa dự án) · nút "Xem việc thiếu ước tính" mở bảng phụ.
// Số tính ở server (src/actions/workload.ts → lib/projects/workload-model.ts); đổi bộ lọc là tải lại.

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: WorkloadData };

const ALL = "";
const thisWeek = (): Ymd => calendarWeekStart(vnToday());

function CapacityCell({
  row,
  spaceId,
  canEdit,
  onSaved,
}: {
  row: WorkloadRow;
  spaceId: string;
  canEdit: boolean;
  onSaved: (userId: string, hours: number | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const shown = row.capacity === null ? "—" : formatHours(row.capacity);
  if (!row.personId) return <span className="text-slate-400">—</span>;
  if (!canEdit) return <span className="tabular-nums">{shown}</span>;

  const personId = row.personId;
  const start = () => {
    setText(row.capacity === null ? "" : formatHours(row.capacity));
    setError(null);
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setError(null);
  };
  const save = async () => {
    const parsed = parseCapacityInput(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await setWeeklyCapacity({ spaceId, userId: personId, hours: parsed.value });
      onSaved(res.userId, res.hours);
      setEditing(false);
      toast.success(`Đã lưu năng lực của ${row.name}`);
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được năng lực, thử lại"));
    } finally {
      setSaving(false);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={start}
        aria-label={`Sửa năng lực tuần của ${row.name}`}
        className="group inline-flex items-center gap-1 rounded px-1 py-0.5 tabular-nums text-slate-700 hover:bg-[#E8F0EA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A2B]/40"
      >
        {shown}
        <Pencil size={12} aria-hidden className="text-slate-400 group-hover:text-[#1E3A2B]" />
      </button>
    );
  }
  return (
    <div className="min-w-[150px]">
      <div className="flex items-center gap-1">
        <input
          autoFocus
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          disabled={saving}
          placeholder="Giờ / tuần"
          aria-label={`Năng lực tuần (giờ) của ${row.name}`}
          aria-invalid={error ? true : undefined}
          className={cn(INPUT, "h-7 w-20 px-2 text-[12px]", error && "border-red-400")}
        />
        <button type="button" onClick={() => void save()} disabled={saving} className={cn(OS_ACTION_CLASS, "text-[12px]")}>
          {saving ? "Đang lưu…" : "Lưu"}
        </button>
        <button type="button" onClick={cancel} disabled={saving} className={cn(GHOST_BUTTON, "h-7 px-2 text-[12px]")}>
          Huỷ
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 max-w-[220px] text-[11px] leading-snug text-red-600">
          {error}
        </p>
      )}
      <p className="mt-0.5 text-[10px] text-slate-400">Để trống = chưa nhập</p>
    </div>
  );
}

export function WorkloadView({ spaceId, options }: { spaceId: string; options: WorkloadFilterOptions }) {
  const [weekStart, setWeekStart] = useState<Ymd>(thisWeek);
  const [projectId, setProjectId] = useState(ALL);
  const [teamId, setTeamId] = useState(ALL);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [showMissing, setShowMissing] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoad({ status: "loading" });
    getWorkload({ spaceId, weekStart, projectId: projectId || null, teamId: teamId || null })
      .then((data) => alive && setLoad({ status: "ready", data }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, "Không tải được Workload") }));
    return () => {
      alive = false;
    };
  }, [spaceId, weekStart, projectId, teamId, attempt]);

  const onCapacitySaved = (userId: string, hours: number | null) => {
    setLoad((prev) => {
      if (prev.status !== "ready") return prev;
      const rows = prev.data.rows.map((r) => (r.personId === userId ? { ...r, capacity: hours, free: freeHours(hours, r.hours) } : r));
      return { status: "ready", data: { ...prev.data, rows } };
    });
  };

  const projectOptions = useMemo(
    () => [{ value: ALL, label: "Tất cả dự án" }, ...options.projects.map((p) => ({ value: p.id, label: p.name }))],
    [options.projects],
  );
  const teamOptions = useMemo(
    () => [{ value: ALL, label: "Tất cả team" }, ...options.teams.map((t) => ({ value: t.id, label: t.name }))],
    [options.teams],
  );

  const columns: OsColumn<WorkloadRow>[] = [
    {
      key: "name",
      header: "Người phụ trách",
      mobile: "title",
      cell: (r) => <span className={cn("font-semibold", r.personId ? "text-[#1A2B20]" : "italic text-slate-500")}>{r.name}</span>,
    },
    { key: "open", header: "Việc mở", className: "text-right tabular-nums", cell: (r) => r.open },
    { key: "hours", header: "Giờ dự kiến", className: "text-right tabular-nums", cell: (r) => formatHours(r.hours) },
    {
      key: "missing",
      header: "Thiếu estimate",
      className: "text-right tabular-nums",
      cell: (r) => <span className={cn(r.missing > 0 && "font-semibold text-amber-700")}>{r.missing}</span>,
    },
    {
      key: "overdue",
      header: "Quá hạn",
      className: "text-right tabular-nums",
      cell: (r) => <span className={cn(r.overdue > 0 && "font-semibold text-red-600")}>{r.overdue}</span>,
    },
    {
      key: "capacity",
      header: "Năng lực",
      className: "text-right",
      cell: (r) => <CapacityCell row={r} spaceId={spaceId} canEdit={options.canEditCapacity} onSaved={onCapacitySaved} />,
    },
    {
      key: "free",
      header: "Còn trống",
      className: "text-right tabular-nums",
      cell: (r) =>
        r.free === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <span className={cn("font-semibold", r.free < 0 ? "text-red-600" : "text-[#1E3A2B]")} data-negative={r.free < 0 || undefined}>
            {formatHours(r.free)}
          </span>
        ),
    },
  ];

  const missingColumns: OsColumn<WorkloadMissingTask>[] = [
    {
      key: "title",
      header: "Tên việc",
      mobile: "title",
      cell: (t) => (
        <span className="inline-flex min-w-0 items-baseline gap-2">
          {t.code && <span className="shrink-0 font-mono text-[11px] font-normal text-slate-500">{t.code}</span>}
          <TaskTitleLink
            taskId={t.id}
            href={t.spaceId ? workItemHref(t.spaceId, t.id) : "#"}
            className="min-w-0 break-words font-medium text-[#1A2B20] hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            {t.title}
          </TaskTitleLink>
        </span>
      ),
    },
    { key: "project", header: "Dự án", cell: (t) => t.projectName ?? <span className="text-slate-400">—</span> },
    { key: "assignee", header: "Người phụ trách", cell: (t) => t.assigneeName },
  ];

  const isThisWeek = weekStart === thisWeek();
  const filtersBar = (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-workload-filters>
      <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
        <button type="button" onClick={() => setWeekStart((w) => shiftWeek(w, -1))} aria-label="Tuần trước" className={cn(GHOST_BUTTON, "h-7 w-7 px-0")}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <span className="min-w-[150px] px-1 text-center text-[13px] font-semibold tabular-nums text-[#1A2B20]" aria-live="polite">
          {formatWeekTitle(weekStart)}
        </span>
        <button type="button" onClick={() => setWeekStart((w) => shiftWeek(w, 1))} aria-label="Tuần sau" className={cn(GHOST_BUTTON, "h-7 w-7 px-0")}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={() => setWeekStart(thisWeek())}
        disabled={isThisWeek}
        className={cn(GHOST_BUTTON, "border border-slate-200 bg-white disabled:cursor-default disabled:opacity-50")}
      >
        Tuần này
      </button>
      <div className="w-full sm:w-[220px]">
        <CustomSelect aria-label="Lọc theo dự án" size="sm" value={projectId} onChange={setProjectId} options={projectOptions} placeholder="Tất cả dự án" emptyText="Không có dự án" />
      </div>
      <div className="w-full sm:w-[200px]">
        <CustomSelect aria-label="Lọc theo team" size="sm" value={teamId} onChange={setTeamId} options={teamOptions} placeholder="Tất cả team" emptyText="Không có team" />
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (load.status === "loading") {
    body = <ScreenLoading variant="table" rows={4} label="Đang tính Workload…" />;
  } else if (load.status === "error") {
    body = <ScreenError title="Không tải được Workload" message={load.message} onRetry={() => setAttempt((n) => n + 1)} />;
  } else {
    const { data } = load;
    const rows = data.unassigned ? [...data.rows, data.unassigned] : data.rows;
    body =
      rows.length === 0 ? (
        projectId !== ALL || teamId !== ALL ? (
          <ScreenNoResults
            hint="Không có việc mở của dự án / team đã chọn trong tuần này."
            onClear={() => {
              setProjectId(ALL);
              setTeamId(ALL);
            }}
          />
        ) : (
          <ScreenEmpty title="Chưa có việc mở trong tuần này" hint="Thử đổi tuần khác." />
        )
      ) : (
        <>
          <OsTable columns={columns} rows={rows} rowKey={(r) => r.personId ?? "__unassigned__"} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Việc mở loại Story / Task / Bug · có hạn trong tuần, đã quá hạn hoặc chưa có hạn · giờ Việt Nam
              {options.canEditCapacity ? " · bấm ô Năng lực để nhập giờ / tuần" : ""}
            </p>
            <button
              type="button"
              onClick={() => setShowMissing((v) => !v)}
              aria-expanded={showMissing}
              aria-controls="workload-missing"
              className={cn(GHOST_BUTTON, "border border-slate-200 bg-white")}
            >
              <ListChecks size={14} aria-hidden />
              {showMissing ? "Ẩn việc thiếu ước tính" : "Xem việc thiếu ước tính"}
              <span className="rounded-full bg-amber-50 px-1.5 text-[11px] font-semibold tabular-nums text-amber-700">{data.missing.length}</span>
            </button>
          </div>
        </>
      );
  }

  return (
    <div data-workload={spaceId}>
      <SectionCard title="Workload theo người phụ trách" subtitle="Tải việc của từng PIC so với năng lực tuần — lấy thẳng từ việc gốc">
        {filtersBar}
        {body}
      </SectionCard>
      {showMissing && load.status === "ready" && (
        <SectionCard id="workload-missing" title="Việc thiếu ước tính" subtitle="Ô Estimate trống hoặc bằng 0 — không tính vào Giờ dự kiến">
          <OsTable
            columns={missingColumns}
            rows={load.data.missing}
            rowKey={(t) => t.id}
            empty={<p className="py-6 text-center text-[12px] text-slate-500">Không có việc thiếu ước tính trong bộ lọc này</p>}
          />
        </SectionCard>
      )}
    </div>
  );
}
