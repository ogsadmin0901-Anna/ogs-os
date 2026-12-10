"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CircleAlert, Pencil, Plus, Target, X } from "lucide-react";
import { setProjectTargetActual } from "@/actions/projects";
import { ClampText } from "@/components/ui/clamp-text";
import { formatAmount, formatNumber, formatPct } from "@/lib/projects/format";
import { targetPct } from "@/lib/projects/model";
import { planCoverage, showsCoverage } from "@/lib/projects/plan-coverage";
import type { ProjectDetail, ProjectEpicGroup, ProjectTarget } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import type { EditFocus } from "./project-edit-dialog";
import { NumberField } from "./project-fields";
import { BLOCK_TITLE, CARD, FOCUS, KeyChip, ProgressBar, SMALL_BUTTON, workItemHref } from "./project-ui";
import { TaskTitleLink } from "./tasks/task-panel";
import { TargetsDialog } from "./targets-dialog";
import { TargetStatusBadge } from "./project-status";
import { useProjectAction } from "./use-project-action";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Khối "Mục tiêu": ghi chú mục tiêu + các chỉ tiêu số (thực tế / cần đạt + đơn vị, thanh %; đạt từ 100% tô xanh lá). Bấm số thực
// tế → ô nhập ngay tại chỗ (Enter lưu, Esc huỷ). "Sửa chỉ tiêu" → hộp sửa cả bộ. Dự án có plan (Agent PO) hoặc đã gắn epic vào chỉ
// tiêu: dưới mỗi chỉ tiêu hiện các Epic phục vụ nó (bấm → side panel), chỉ tiêu chưa có Epic nào đánh dấu hổ phách — admin thấy
// plan có phủ đủ mục tiêu không trước khi duyệt. Dự án người tự quản lý, chưa gắn gì → giữ như cũ.
// EXC-1828: mỗi chỉ tiêu có nhãn trạng thái (chọn ở check-in tuần / Sửa chỉ tiêu; chưa chọn = "Chưa cập nhật").

const MINI_BUTTON = cn("inline-flex h-8 items-center justify-center rounded-md px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50", FOCUS);

function ActualEditor({ projectId, target, onDone }: { projectId: string; target: ProjectTarget; onDone: () => void }) {
  const tr = useTranslations("components.projects.projectGoals");
  const [value, setValue] = useState<number | null>(target.actual);
  const { busy, run } = useProjectAction();

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (value === target.actual) {
      onDone();
      return;
    }
    const ok = await run(() => setProjectTargetActual({ projectId, targetId: target.id, actual: value }), {
      ok: value === null ? tr("daXoaSoThucTe", { name: target.name }) : tr("daCapNhat", { name: target.name }),
      fail: tr("khongLuuDuocSoThuc"),
    });
    if (ok) onDone();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    onDone();
  };

  return (
    <form data-actual-editor onSubmit={(e) => void save(e)} className="mt-2 flex flex-wrap items-center gap-1.5">
      <NumberField
        autoFocus
        aria-label={tr("soThucTe", { name: target.name })}
        value={value}
        onChange={setValue}
        onKeyDown={onKeyDown}
        suffix={target.unit}
        placeholder={tr("chuaCo")}
        className="w-40"
      />
      <button type="submit" disabled={busy} className={cn(MINI_BUTTON, "bg-blue-600 px-3 font-semibold text-white hover:bg-blue-700")}>
        {busy ? tr("dangLuu") : tr("luu")}
      </button>
      <button type="button" onClick={onDone} disabled={busy} className={cn(MINI_BUTTON, "text-slate-700 hover:bg-slate-100")}>
        {tr("huy")}
      </button>
    </form>
  );
}

function TargetValue({ target }: { target: ProjectTarget }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectGoals");
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <span className={cn("text-[20px] font-semibold leading-tight tabular-nums", target.actual === null ? "text-slate-500" : "text-slate-900")}>
        {target.actual === null ? tr("chuaNhap") : formatNumber(target.actual, locale)}
      </span>
      <span className="text-[13px] tabular-nums text-slate-600">/ {formatAmount(target.target, target.unit, locale)}</span>
    </span>
  );
}

/** Epic phục vụ 1 chỉ tiêu (mã + tên, bấm → side panel như các link việc khác của trang), hoặc "Chưa có Epic nào". */
function TargetEpics({ spaceId, epics }: { spaceId: string; epics: readonly ProjectEpicGroup[] }) {
  const tr = useTranslations("components.projects.projectGoals");
  if (epics.length === 0) {
    return (
      <p data-target-uncovered className="mt-3 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        <CircleAlert size={12} aria-hidden className="shrink-0 text-amber-600" />
        {tr("chuaCoEpicNao")}
      </p>
    );
  }
  return (
    <div data-target-epics className="mt-3 border-t border-slate-100 pt-2.5">
      <p className="text-[12px] font-medium text-slate-500">{tr("epicPhucVu")}</p>
      <ul className="mt-1 space-y-1">
        {epics.map((epic) => (
          <li key={epic.id} className="flex min-w-0 items-center gap-1.5">
            <KeyChip value={epic.key} />
            <TaskTitleLink
              taskId={epic.id}
              href={workItemHref(spaceId, epic.id)}
              className={cn("min-w-0 truncate rounded text-[13px] text-slate-800 hover:text-blue-700 hover:underline", FOCUS)}
            >
              {epic.label}
            </TaskTitleLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TargetTile({
  projectId,
  spaceId,
  target,
  canEdit,
  epics,
}: {
  projectId: string;
  spaceId: string;
  target: ProjectTarget;
  canEdit: boolean;
  /** Epic phục vụ chỉ tiêu; null = không hiện phần này (dự án không có plan, chưa gắn epic vào chỉ tiêu). */
  epics: readonly ProjectEpicGroup[] | null;
}) {
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectGoals");
  const [editing, setEditing] = useState(false);
  const pct = targetPct(target.actual, target.target);
  const reached = pct !== null && pct >= 100;
  return (
    <li data-target={target.id} className={cn("min-w-0 rounded-xl border px-4 py-3.5", reached ? "border-emerald-200 bg-emerald-50/40" : "border-slate-200")}>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 break-words text-[13px] font-semibold text-slate-800">{target.name}</p>
        <span data-target-pct className={cn("shrink-0 text-[13px] font-semibold tabular-nums", reached ? "text-emerald-700" : "text-slate-700")}>
          {pct === null ? "" : formatPct(pct, locale)}
        </span>
      </div>
      <TargetStatusBadge status={target.status} className="mt-1.5" />
      {editing ? (
        <ActualEditor projectId={projectId} target={target} onDone={() => setEditing(false)} />
      ) : canEdit ? (
        <button
          type="button"
          data-actual-open
          onClick={() => setEditing(true)}
          aria-label={tr("nhapSoThucTeCho", { name: target.name, value: target.actual === null ? tr("chuaNhap2") : formatAmount(target.actual, target.unit, locale) })}
          className={cn("group/actual -mx-1.5 mt-1 flex max-w-full items-center gap-2 rounded-lg px-1.5 py-0.5 text-left transition-colors hover:bg-slate-100", FOCUS)}
        >
          <TargetValue target={target} />
          <Pencil size={13} aria-hidden className="shrink-0 text-slate-400 transition-colors group-hover/actual:text-blue-600" />
        </button>
      ) : (
        <p className="mt-1">
          <TargetValue target={target} />
        </p>
      )}
      <ProgressBar
        pct={pct}
        tone="goal"
        label={pct === null ? tr("chuaNhapSoThucTe", { name: target.name }) : tr("dat", { name: target.name, value: formatPct(pct, locale) })}
        className="mt-2.5"
      />
      {epics && <TargetEpics spaceId={spaceId} epics={epics} />}
    </li>
  );
}

function GoalNote({ detail, onEdit, readOnly = false }: { detail: ProjectDetail; onEdit: (focus: EditFocus) => void; readOnly?: boolean }) {
  const tr = useTranslations("components.projects.projectGoals");
  const note = detail.goalNote.trim();
  if (note) {
    return (
      <div data-goal-note className="min-w-0">
        <ClampText text={note} lines={4} className="text-[14px] leading-relaxed text-slate-800" />
      </div>
    );
  }
  if (readOnly || !detail.canEdit) return <p className="text-[13px] text-slate-500">{tr("chuaGhiMucTieuCho")}</p>;
  return (
    <button type="button" data-goal-note-add onClick={() => onEdit("goal")} className={cn(SMALL_BUTTON, "-ml-2.5 text-blue-700 hover:bg-blue-50")}>
      <Plus size={14} aria-hidden />
      {tr("ghiMucTieuCuaDu")}
    </button>
  );
}

function EmptyTargets({ canEdit, onAdd }: { canEdit: boolean; onAdd: () => void }) {
  const tr = useTranslations("components.projects.projectGoals");
  return (
    <div data-targets-empty className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-dashed border-slate-300 px-4 py-4">
      <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
        <Target size={18} />
      </span>
      <p className="min-w-0 flex-1 text-[13px] leading-relaxed text-slate-600">
        {canEdit
          ? tr("datCacConSoCan")
          : tr("duAnChuaDatChi")}
      </p>
      {canEdit && (
        <button type="button" data-targets-add onClick={onAdd} className={cn(SMALL_BUTTON, "border border-slate-200 bg-white text-blue-700 hover:bg-blue-50")}>
          <Plus size={14} aria-hidden />
          {tr("themChiTieu")}
        </button>
      )}
    </div>
  );
}

/**
 * `timeline`: dùng trên tab Timeline (chọn dự án) — chỉ xem + nhập số thực tế; ẩn sửa mục tiêu / chỉ tiêu / thêm,
 * có link "Mở trang dự án" và nút ✕ bỏ chọn dự án.
 */
export function ProjectGoals({ detail, onEdit, timeline }: { detail: ProjectDetail; onEdit: (focus: EditFocus) => void; timeline?: { onClear: () => void } }) {
  const tr = useTranslations("components.projects.projectGoals");
  const [editingTargets, setEditingTargets] = useState(false);
  const hasNote = detail.goalNote.trim().length > 0;
  const coverage = showsCoverage(detail.plan.status, detail.groups)
    ? new Map(planCoverage(detail.targets, detail.groups).items.map((i) => [i.target.id, i.epics]))
    : null;
  return (
    <section data-project-goals aria-labelledby="project-goals-title" className={cn(CARD, "p-4 sm:p-5")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="project-goals-title" className={BLOCK_TITLE}>
          {tr("mucTieu")}
        </h3>
        {timeline && (
          <div className="-my-1 flex items-center gap-1">
            <Link href={`/spaces/${detail.spaceId}/projects/${detail.id}`} className={SMALL_BUTTON}>
              {tr("moTrangDuAn")}
            </Link>
            <button type="button" aria-label={tr("boChonDuAn")} onClick={timeline.onClear} className={SMALL_BUTTON}>
              <X size={14} aria-hidden />
            </button>
          </div>
        )}
        {!timeline && detail.canEdit && (
          <div className="-my-1 flex items-center gap-1">
            {hasNote && (
              <button type="button" onClick={() => onEdit("goal")} className={SMALL_BUTTON}>
                <Pencil size={14} aria-hidden />
                {tr("suaMucTieu")}
              </button>
            )}
            {detail.targets.length > 0 && (
              <button type="button" data-targets-edit onClick={() => setEditingTargets(true)} className={SMALL_BUTTON}>
                <Pencil size={14} aria-hidden />
                {tr("suaChiTieu")}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="mt-2.5">
        <GoalNote detail={detail} onEdit={onEdit} readOnly={!!timeline} />
      </div>
      <div className="mt-4">
        {detail.targets.length === 0 ? (
          <EmptyTargets canEdit={detail.canEdit && !timeline} onAdd={() => setEditingTargets(true)} />
        ) : (
          <ul aria-label={tr("chiTieu")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {detail.targets.map((t) => (
              <TargetTile
                key={`${t.id}:${t.actual ?? ""}`}
                projectId={detail.id}
                spaceId={detail.spaceId}
                target={t}
                canEdit={detail.canEdit}
                epics={coverage?.get(t.id) ?? null}
              />
            ))}
          </ul>
        )}
      </div>
      {editingTargets && <TargetsDialog detail={detail} onClose={() => setEditingTargets(false)} />}
    </section>
  );
}

/** Khối Mục tiêu dưới thanh lọc Timeline: ✕ bỏ chọn dự án (xoá ?project=, giữ các param khác). */
export function TimelineProjectGoals({ detail }: { detail: ProjectDetail }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const clear = () => {
    const next = new URLSearchParams(search.toString());
    next.delete("project");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };
  return <ProjectGoals detail={detail} onEdit={() => {}} timeline={{ onClear: clear }} />;
}
