"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, ListChecks, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { getWorkload, setWeeklyCapacity, type WorkloadData, type WorkloadFilterOptions } from "@/actions/workload";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, OsTable, SectionCard, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";
import { actionErrorMessage } from "@/lib/action-error";
import { calendarWeekStart, formatWeekTitle, vnToday, type Ymd } from "@/lib/calendar-time";
import {
  formatHours,
  freeHours,
  parseCapacityInput,
  shiftWeek,
  UNASSIGNED_LABEL,
  type WorkloadMissingTask,
  type WorkloadRow,
} from "@/lib/projects/workload-model";
import { cn } from "@/lib/utils";
import { TaskTitleLink } from "../tasks/task-panel";
import { GHOST_BUTTON, INPUT, workItemHref } from "../project-ui";

// Tab "Workload" của space (OGS-79, spec 02.4): thanh lọc Tuần (lùi / tiến / Tuần này) · Dự án · Team → bảng theo PIC 7 cột (mobile: thẻ
// mỗi người) + dòng "Chưa giao" ở cuối · ô Năng lực sửa tại chỗ (người có quyền sửa dự án) · nút "Xem việc thiếu ước tính" mở bảng phụ.
// Số tính ở server (src/actions/workload.ts → lib/projects/workload-model.ts); đổi bộ lọc là tải lại.
// Chữ: components.projects.workload (OGS-73). Dòng / tên "Chưa giao" từ server (UNASSIGNED_LABEL) hiện theo ngôn ngữ người xem.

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
  const t = useTranslations("components.projects.workload");
  const locale = useAppLocale();
  const shown = row.capacity === null ? "—" : formatHours(row.capacity, locale);
  if (!row.personId) return <span className="text-slate-400">—</span>;
  if (!canEdit) return <span className="tabular-nums">{shown}</span>;

  const personId = row.personId;
  const start = () => {
    setText(row.capacity === null ? "" : formatHours(row.capacity, locale));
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
      setError(t("nangLucKhongHopLe"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await setWeeklyCapacity({ spaceId, userId: personId, hours: parsed.value });
      onSaved(res.userId, res.hours);
      setEditing(false);
      toast.success(t("daLuuNangLuc", { name: row.name }));
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuocNangLuc")));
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
        aria-label={t("suaNangLucCua", { name: row.name })}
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
          placeholder={t("gioMoiTuan")}
          aria-label={t("nangLucTuanCua", { name: row.name })}
          aria-invalid={error ? true : undefined}
          className={cn(INPUT, "h-7 w-20 px-2 text-[12px]", error && "border-red-400")}
        />
        <button type="button" onClick={() => void save()} disabled={saving} className={cn(OS_ACTION_CLASS, "text-[12px]")}>
          {saving ? t("dangLuu") : t("luu")}
        </button>
        <button type="button" onClick={cancel} disabled={saving} className={cn(GHOST_BUTTON, "h-7 px-2 text-[12px]")}>
          {t("huy")}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 max-w-[220px] text-[11px] leading-snug text-red-600">
          {error}
        </p>
      )}
      <p className="mt-0.5 text-[10px] text-slate-400">{t("deTrongLaChuaNhap")}</p>
    </div>
  );
}

export function WorkloadView({ spaceId, options }: { spaceId: string; options: WorkloadFilterOptions }) {
  const t = useTranslations("components.projects.workload");
  const locale = useAppLocale();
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
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, weekStart, projectId, teamId, attempt, t]);

  const onCapacitySaved = (userId: string, hours: number | null) => {
    setLoad((prev) => {
      if (prev.status !== "ready") return prev;
      const rows = prev.data.rows.map((r) => (r.personId === userId ? { ...r, capacity: hours, free: freeHours(hours, r.hours) } : r));
      return { status: "ready", data: { ...prev.data, rows } };
    });
  };

  const projectOptions = useMemo(
    () => [{ value: ALL, label: t("tatCaDuAn") }, ...options.projects.map((p) => ({ value: p.id, label: p.name }))],
    [options.projects, t],
  );
  const teamOptions = useMemo(
    () => [{ value: ALL, label: t("tatCaNhom") }, ...options.teams.map((team) => ({ value: team.id, label: team.name }))],
    [options.teams, t],
  );

  const columns: OsColumn<WorkloadRow>[] = [
    {
      key: "name",
      header: t("nguoiPhuTrach"),
      mobile: "title",
      cell: (r) => <span className={cn("font-semibold", r.personId ? "text-[#1A2B20]" : "italic text-slate-500")}>{r.personId ? r.name : t("chuaGiao")}</span>,
    },
    { key: "open", header: t("viecMo"), className: "text-right tabular-nums", cell: (r) => r.open },
    { key: "hours", header: t("gioDuKien"), className: "text-right tabular-nums", cell: (r) => formatHours(r.hours, locale) },
    {
      key: "missing",
      header: t("thieuUocTinh"),
      className: "text-right tabular-nums",
      cell: (r) => <span className={cn(r.missing > 0 && "font-semibold text-amber-700")}>{r.missing}</span>,
    },
    {
      key: "overdue",
      header: t("quaHan"),
      className: "text-right tabular-nums",
      cell: (r) => <span className={cn(r.overdue > 0 && "font-semibold text-red-600")}>{r.overdue}</span>,
    },
    {
      key: "capacity",
      header: t("nangLuc"),
      className: "text-right",
      cell: (r) => <CapacityCell row={r} spaceId={spaceId} canEdit={options.canEditCapacity} onSaved={onCapacitySaved} />,
    },
    {
      key: "free",
      header: t("conTrong"),
      className: "text-right tabular-nums",
      cell: (r) =>
        r.free === null ? (
          <span className="text-slate-400">—</span>
        ) : (
          <span className={cn("font-semibold", r.free < 0 ? "text-red-600" : "text-[#1E3A2B]")} data-negative={r.free < 0 || undefined}>
            {formatHours(r.free, locale)}
          </span>
        ),
    },
  ];

  const missingColumns: OsColumn<WorkloadMissingTask>[] = [
    {
      key: "title",
      header: t("tenViec"),
      mobile: "title",
      cell: (task) => (
        <span className="inline-flex min-w-0 items-baseline gap-2">
          {task.code && <span className="shrink-0 font-mono text-[11px] font-normal text-slate-500">{task.code}</span>}
          <TaskTitleLink
            taskId={task.id}
            href={task.spaceId ? workItemHref(task.spaceId, task.id) : "#"}
            className="min-w-0 break-words font-medium text-[#1A2B20] hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            {task.title}
          </TaskTitleLink>
        </span>
      ),
    },
    { key: "project", header: t("duAn"), cell: (task) => task.projectName ?? <span className="text-slate-400">—</span> },
    {
      key: "assignee",
      header: t("nguoiPhuTrach"),
      cell: (task) => (task.assigneeName === UNASSIGNED_LABEL ? t("chuaGiao") : task.assigneeName),
    },
  ];

  const isThisWeek = weekStart === thisWeek();
  const filtersBar = (
    <div className="mb-3 flex flex-wrap items-center gap-2" data-workload-filters>
      <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
        <button type="button" onClick={() => setWeekStart((w) => shiftWeek(w, -1))} aria-label={t("tuanTruoc")} className={cn(GHOST_BUTTON, "h-7 w-7 px-0")}>
          <ChevronLeft size={16} aria-hidden />
        </button>
        <span className="min-w-[150px] px-1 text-center text-[13px] font-semibold tabular-nums text-[#1A2B20]" aria-live="polite">
          {formatWeekTitle(weekStart, locale)}
        </span>
        <button type="button" onClick={() => setWeekStart((w) => shiftWeek(w, 1))} aria-label={t("tuanSau")} className={cn(GHOST_BUTTON, "h-7 w-7 px-0")}>
          <ChevronRight size={16} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={() => setWeekStart(thisWeek())}
        disabled={isThisWeek}
        className={cn(GHOST_BUTTON, "border border-slate-200 bg-white disabled:cursor-default disabled:opacity-50")}
      >
        {t("tuanNay")}
      </button>
      <div className="w-full sm:w-[220px]">
        <CustomSelect
          aria-label={t("locTheoDuAn")}
          size="sm"
          value={projectId}
          onChange={setProjectId}
          options={projectOptions}
          placeholder={t("tatCaDuAn")}
          emptyText={t("khongCoDuAn")}
        />
      </div>
      <div className="w-full sm:w-[200px]">
        <CustomSelect
          aria-label={t("locTheoNhom")}
          size="sm"
          value={teamId}
          onChange={setTeamId}
          options={teamOptions}
          placeholder={t("tatCaNhom")}
          emptyText={t("khongCoNhom")}
        />
      </div>
    </div>
  );

  let body: React.ReactNode;
  if (load.status === "loading") {
    body = <ScreenLoading variant="table" rows={4} label={t("dangTinh")} />;
  } else if (load.status === "error") {
    body = <ScreenError title={t("khongTaiDuoc")} message={load.message} onRetry={() => setAttempt((n) => n + 1)} />;
  } else {
    const { data } = load;
    const rows = data.unassigned ? [...data.rows, data.unassigned] : data.rows;
    body =
      rows.length === 0 ? (
        projectId !== ALL || teamId !== ALL ? (
          <ScreenNoResults
            hint={t("khongCoViecMoDuAnTeam")}
            onClear={() => {
              setProjectId(ALL);
              setTeamId(ALL);
            }}
          />
        ) : (
          <ScreenEmpty title={t("chuaCoViecMoTuanNay")} hint={t("thuDoiTuanKhac")} />
        )
      ) : (
        <>
          <OsTable columns={columns} rows={rows} rowKey={(r) => r.personId ?? "__unassigned__"} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              {t("ghiChuCachTinh")}
              {options.canEditCapacity ? t("ghiChuSuaNangLuc") : ""}
            </p>
            <button
              type="button"
              onClick={() => setShowMissing((v) => !v)}
              aria-expanded={showMissing}
              aria-controls="workload-missing"
              className={cn(GHOST_BUTTON, "border border-slate-200 bg-white")}
            >
              <ListChecks size={14} aria-hidden />
              {showMissing ? t("anViecThieuUocTinh") : t("xemViecThieuUocTinh")}
              <span className="rounded-full bg-amber-50 px-1.5 text-[11px] font-semibold tabular-nums text-amber-700">{data.missing.length}</span>
            </button>
          </div>
        </>
      );
  }

  return (
    <div data-workload={spaceId}>
      <SectionCard title={t("tieuDe")} subtitle={t("moTa")}>
        {filtersBar}
        {body}
      </SectionCard>
      {showMissing && load.status === "ready" && (
        <SectionCard id="workload-missing" title={t("tieuDeThieuUocTinh")} subtitle={t("moTaThieuUocTinh")}>
          <OsTable
            columns={missingColumns}
            rows={load.data.missing}
            rowKey={(task) => task.id}
            empty={<p className="py-6 text-center text-[12px] text-slate-500">{t("khongCoViecThieuUocTinh")}</p>}
          />
        </SectionCard>
      )}
    </div>
  );
}
