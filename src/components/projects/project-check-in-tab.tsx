"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, ClipboardCheck, Info } from "lucide-react";
import { getProjectWeeklyCheckIn, saveProjectWeeklyCheckIn } from "@/actions/project-activity";
import { CustomSelect } from "@/components/custom-select";
import { GoalStatusLozenge, PersonAvatar as GoalPersonAvatar } from "@/components/goals/goal-ui";
import { BTN_PRIMARY, BTN_SECONDARY, MODAL_TEXTAREA } from "@/components/goals/goal-modal";
import { KrNumberInput } from "@/components/goals/kr-number-input";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { fmtDateVN } from "@/lib/date-range";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { formatKrNumber, krNumberToInput, type KrNumberDraft } from "@/lib/kr-metric";
import { CHECK_IN_STATUSES, PROJECT_STATUS_NONE, type ProjectStatus } from "@/lib/projects/check-in";
import { formatAmount } from "@/lib/projects/format";
import type {
  ProjectCheckInItem,
  ProjectCheckInTargetItem,
  ProjectWeeklyCheckInItem,
  ProjectWeeklyData,
  ProjectWeeklyTargetRow,
  ProjectWeeklyTask,
} from "@/lib/projects/types";
import { achievedOf, effectiveAfter, fieldKey, NO_NEXT_SPRINT_NOTICE, NO_WEEK_TASKS, readWeeklyNumber, validateWeeklyDraft, WEEKLY_DIRECTION_MAX, WEEKLY_LEARNING_MAX, WEEKLY_STEPS, clipLabel, weekLabel, weekOptionLabel, weekShortLabel, weekSprintsLabel, type WeeklyField, type WeeklyTargetDraft } from "@/lib/projects/weekly-check-in-model";
import { vnDateOnly, vnTimeString } from "@/lib/vn-time";
import { cn } from "@/lib/utils";
import { KeyChip, workItemHref } from "./project-ui";
import { TargetStatusBadge, TargetStatusSelect } from "./project-status";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import type { AppLocale } from "@/i18n/locale";

// Tab Check-in của trang dự án — check-in THEO TUẦN nối plan tuần sau (EXC-1758, thay ô check-in tự do của EXC-1401). Một luồng 4 bước
// có thanh bước: (1) chỉ tiêu tuần này — "Đặt tuần này" (theo plan tuần trước thì chỉ xem, chưa có thì tự nhập), "Số thực tế mới",
// "Đạt" tự tính; (2) việc của dự án trong sprint tuần này — Xong / Chưa xong; (3) Learning; (4) plan tuần sau — mức tăng từng chỉ
// tiêu (bắt buộc, được 0), định hướng (bắt buộc), chọn US chưa xong. "Tiếp" / "Quay lại" giữ dữ liệu; "Gửi" ở bước 4 lưu tất cả
// (saveProjectWeeklyCheckIn). Mỗi tuần 1 check-in, sửa được đến hết CN; qua tuần mới thì tuần cũ chỉ xem ở "Check-in trước đây"
// (kèm các check-in kiểu cũ). Chỉ người sửa được dự án thấy ô nhập; server kiểm lại.
// EXC-1828: bước 1 có thêm ô "Trạng thái" cho từng chỉ tiêu (không bắt buộc; "Chưa chọn" = giữ trạng thái cũ), gửi lại trong tuần điền
// sẵn trạng thái đã chọn; tuần cũ hiện trạng thái đã chọn ở cột "Trạng thái".
// EXC-1948: ô "Tuần" (tuần đang chạy + 4 tuần đã qua, không trước tuần tạo dự án) — tuần đã qua chưa check-in có "Bổ sung check-in",
// đã check-in có "Sửa" (mở cùng luồng 4 bước, có "Huỷ"); "Check-in trước đây" thêm dòng "Chưa check-in" cho tuần thiếu; check-in gửi
// sau khi tuần đã hết ghi "Bổ sung ngày …". Tuần cũ hơn chỉ xem. Nút chỉ hiện cho người check-in được; server kiểm lại.

const NUMBER_INPUT =
  "h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 disabled:cursor-not-allowed disabled:opacity-50";
const FIELD_LABEL = "text-[12px] font-medium text-slate-500";
const FIELD_ERROR = "mt-1 text-[12px] font-medium text-red-600";

const showNumber = (v: number | null) => (v === null ? "—" : formatKrNumber(v));
const withUnit = (v: number | null, unit: string | null, locale: AppLocale) => (v === null ? "—" : formatAmount(v, unit ?? "", locale));
/** "+15" / "−3" / "0" cho cột Đạt. */
const signed = (v: number | null, unit: string | null, locale: AppLocale) =>
  v === null ? "—" : `${v > 0 ? "+" : ""}${formatAmount(v, unit ?? "", locale)}`;

const draft = (raw: string): KrNumberDraft => ({ raw, bad: false });

function whenLabel(iso: string): string {
  const at = new Date(iso);
  return `${fmtDateVN(vnDateOnly(at)) ?? ""} ${vnTimeString(at)}`;
}

// ---------- Ô chọn trạng thái dự án (không bắt buộc) ----------

function StatusPicker({ value, disabled, onChange }: { value: ProjectStatus | null; disabled: boolean; onChange: (s: ProjectStatus | null) => void }) {
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const tr = useTranslations("components.projects.projectCheckInTab");
  const labelId = useId();
  return (
    <div>
      <p id={labelId} className={FIELD_LABEL}>
        {tr("tinhHinhDuAn")} <span className="font-normal text-slate-500">{tr("khongBatBuoc")}</span>
      </p>
      <div role="radiogroup" aria-labelledby={labelId} className="mt-1.5 flex flex-wrap gap-1.5">
        {CHECK_IN_STATUSES.map((s) => {
          const checked = value === s;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={checked}
              data-check-in-status={s}
              disabled={disabled}
              // Bấm lại nút đang chọn = bỏ chọn (giữ nguyên trạng thái dự án).
              onClick={() => onChange(checked ? null : s)}
              title={tlCheckInStatus(s)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-[12px] transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
                checked ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500" : "border-slate-200 bg-white hover:bg-slate-50",
              )}
            >
              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", GOAL_STATUS_META[s].dot)} />
              <GoalStatusLozenge status={s} />
              <span className="text-slate-600">{tlCheckInStatus(s)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------- Thanh bước ----------

function Stepper({ step, onSelect, disabled }: { step: number; onSelect: (i: number) => void; disabled: boolean }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <ol aria-label={tr("cacBuocCheckIn")} className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {WEEKLY_STEPS.map((label, i) => {
        const active = i === step;
        const passed = i < step;
        return (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className={cn("h-px w-5 sm:w-8", passed || active ? "bg-blue-300" : "bg-slate-200")} />}
            <button
              type="button"
              data-weekly-step={i + 1}
              aria-current={active ? "step" : undefined}
              disabled={disabled}
              onClick={() => onSelect(i)}
              className={cn(
                "inline-flex h-8 items-center gap-2 rounded-full pl-1 pr-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60",
                active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex h-6 w-6 items-center justify-center rounded-full text-[12px] font-semibold",
                  active ? "bg-blue-600 text-white" : passed ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600",
                )}
              >
                {passed ? <Check size={13} /> : i + 1}
              </span>
              {label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

// ---------- Ô số có báo lỗi ----------

function NumberField({
  id,
  label,
  value,
  onChange,
  error,
  disabled,
  placeholder,
  unit,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (raw: string) => void;
  error: string | null;
  disabled: boolean;
  placeholder?: string;
  unit: string;
  required?: boolean;
}) {
  const errorId = `${id}-error`;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={FIELD_LABEL}>
        {label}
        {required && <span className="text-red-600"> *</span>}
      </label>
      <span className="mt-1 flex items-center gap-1.5">
        <KrNumberInput
          id={id}
          value={draft(value)}
          onChange={(d) => onChange(d.raw)}
          invalid={error !== null}
          describedBy={error ? errorId : undefined}
          disabled={disabled}
          placeholder={placeholder}
          className={NUMBER_INPUT}
        />
        {unit.trim() && <span className="max-w-[56px] shrink-0 truncate text-[12px] text-slate-500">{unit}</span>}
      </span>
      {error && (
        <p id={errorId} role="alert" className={FIELD_ERROR}>
          {error}
        </p>
      )}
    </div>
  );
}

function ReadOnlyField({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className={FIELD_LABEL}>{label}</p>
      <p className="mt-1 flex h-8 items-center text-[13px] font-semibold tabular-nums text-slate-900">{value}</p>
      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

// ---------- Bước 1: chỉ tiêu tuần này ----------

type Drafts = Record<string, WeeklyTargetDraft>;

function StepTargets({
  rows,
  drafts,
  errorOf,
  disabled,
  idPrefix,
  onChange,
  onTargetStatus,
  status,
  onStatus,
  past,
}: {
  past: boolean;
  rows: readonly ProjectWeeklyTargetRow[];
  drafts: Drafts;
  errorOf: (targetId: string, field: WeeklyField) => string | null;
  disabled: boolean;
  idPrefix: string;
  onChange: (targetId: string, field: "planned" | "actualAfter", raw: string) => void;
  onTargetStatus: (targetId: string, status: ProjectStatus | null) => void;
  status: ProjectStatus | null;
  onStatus: (s: ProjectStatus | null) => void;
}) {
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <div className="space-y-4">
      {rows.length === 0 ? (
        <p className="text-[13px] text-slate-500">{tr("duAnChuaCoChi")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {rows.map((r) => {
            const d = drafts[r.targetId];
            const entered = readWeeklyNumber(d?.actualAfter ?? "", true).value;
            const achieved = achievedOf(r.actualBefore, effectiveAfter(entered, r.fallbackAfter));
            return (
              <li key={r.targetId} data-weekly-target={r.name} className="px-3 py-3">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[13px] font-semibold text-slate-800">{r.name}</span>
                  <TargetStatusBadge status={r.currentStatus} />
                </p>
                <p className="text-[12px] tabular-nums text-slate-500">
                  {tr("hienTaiMucTieuDau", { value: withUnit(r.actual, r.unit, locale), value2: formatAmount(r.target, r.unit, locale), value3: withUnit(r.actualBefore, r.unit, locale) })}
                </p>
                <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {r.plannedFromPlan ? (
                    <ReadOnlyField label={tr("datTuanNay")} value={withUnit(r.planned, r.unit, locale)} hint={tr("theoPlanTuanTruoc")} />
                  ) : (
                    <NumberField
                      id={`${idPrefix}-${r.targetId}-planned`}
                      label={tr("datTuanNay")}
                      value={d?.planned ?? ""}
                      onChange={(raw) => onChange(r.targetId, "planned", raw)}
                      error={errorOf(r.targetId, "planned")}
                      disabled={disabled}
                      placeholder={tr("chuaCoPlanTuNhap")}
                      unit={r.unit}
                    />
                  )}
                  <NumberField
                    id={`${idPrefix}-${r.targetId}-actualAfter`}
                    label={tr("soThucTeMoi")}
                    value={d?.actualAfter ?? ""}
                    onChange={(raw) => onChange(r.targetId, "actualAfter", raw)}
                    error={errorOf(r.targetId, "actualAfter")}
                    disabled={disabled}
                    placeholder={
                      r.fallbackAfter === null ? tr("nhapSo") : past ? tr("deTrong", { value: showNumber(r.fallbackAfter) }) : tr("hienTai", { value: showNumber(r.fallbackAfter) })
                    }
                    unit={r.unit}
                  />
                  <ReadOnlyField
                    label={tr("dat")}
                    value={
                      <span data-weekly-achieved className={cn(achieved !== null && r.planned !== null && achieved >= r.planned && "text-emerald-700")}>
                        {signed(achieved, r.unit, locale)}
                        {r.planned !== null && achieved !== null && <span className="font-normal text-slate-500"> {tr("dat2", { value: withUnit(r.planned, r.unit, locale) })}</span>}
                      </span>
                    }
                    hint={tr("soMoiTruSoDau")}
                  />
                  <div className="min-w-0">
                    <label htmlFor={`${idPrefix}-${r.targetId}-status`} className={FIELD_LABEL}>
                      {tr("trangThai")}
                    </label>
                    <div className="mt-1">
                      <TargetStatusSelect
                        id={`${idPrefix}-${r.targetId}-status`}
                        value={d?.status ?? null}
                        onChange={(next) => onTargetStatus(r.targetId, next)}
                        targetName={r.name}
                        disabled={disabled}
                      />
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <StatusPicker value={status} disabled={disabled} onChange={onStatus} />
    </div>
  );
}

// ---------- Bước 2: việc trong tuần ----------

function TaskLine({ spaceId, task, trailing }: { spaceId: string; task: ProjectWeeklyTask; trailing?: ReactNode }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <KeyChip value={task.key} />
      <span className="shrink-0 text-[11px] font-medium text-slate-500">{task.typeLabel}</span>
      <Link href={workItemHref(spaceId, task.id)} className="min-w-0 truncate text-[13px] text-slate-800 hover:text-blue-700 hover:underline" title={task.title}>
        {task.title}
      </Link>
      {trailing}
    </span>
  );
}

function DoneBadge({ done }: { done: boolean }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <span
      className={cn(
        "ml-auto inline-flex h-5 shrink-0 items-center rounded px-1.5 text-[11px] font-semibold",
        done ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600",
      )}
    >
      {done ? tr("xong") : tr("chuaXong")}
    </span>
  );
}

function StepTasks({ spaceId, weekly }: { spaceId: string; weekly: ProjectWeeklyData }) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.projectCheckInTab");
  if (weekly.weekTasks.length === 0) return <p className="text-[13px] text-slate-500">{tlLibText("NO_WEEK_TASKS")}</p>;
  const done = weekly.weekTasks.filter((t) => t.done).length;
  const sprintLabel = weekSprintsLabel(weekly.weekSprints);
  return (
    <div>
      <p className="text-[12px] text-slate-500">
        {sprintLabel ? `${sprintLabel} · ` : ""}
        <span className="tabular-nums">
          {tr("viecXong", { done, length: weekly.weekTasks.length })}
        </span>
      </p>
      <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200">
        {weekly.weekTasks.map((t) => (
          <li key={t.id} data-weekly-task={t.key} className="flex items-center px-3 py-2">
            <TaskLine spaceId={spaceId} task={t} trailing={<DoneBadge done={t.done} />} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Bước 4: plan tuần sau ----------

function StepPlan({
  spaceId,
  weekly,
  drafts,
  errorOf,
  directionError,
  disabled,
  idPrefix,
  onIncrease,
  direction,
  onDirection,
  selected,
  onToggle,
  past,
}: {
  past: boolean;
  spaceId: string;
  weekly: ProjectWeeklyData;
  drafts: Drafts;
  errorOf: (targetId: string, field: WeeklyField) => string | null;
  directionError: string | null;
  disabled: boolean;
  idPrefix: string;
  onIncrease: (targetId: string, raw: string) => void;
  direction: string;
  onDirection: (v: string) => void;
  selected: ReadonlySet<string>;
  onToggle: (id: string) => void;
}) {
  const tlLibText = useTranslations("common.libText");
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectCheckInTab");
  const directionId = `${idPrefix}-direction`;
  return (
    <div className="space-y-5">
      <section aria-label={tr("mucTangTuanSau")}>
        <p className="text-[13px] font-semibold text-slate-800">{tr("tuanSauMoiChiTieu", { value: weekLabel(weekly.nextWeekStart) })}</p>
        {weekly.targets.length === 0 ? (
          <p className="mt-1 text-[13px] text-slate-500">{tr("duAnChuaCoChi")}</p>
        ) : (
          <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {weekly.targets.map((r) => (
              <li key={r.targetId} className="grid grid-cols-1 items-start gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_220px]">
                <div className="min-w-0 pt-5">
                  <p className="truncate text-[13px] font-medium text-slate-800">{r.name}</p>
                  <p className="text-[12px] tabular-nums text-slate-500">
                    {tr("hienTaiMucTieu", { value: withUnit(r.actual, r.unit, locale), value2: formatAmount(r.target, r.unit, locale) })}
                  </p>
                </div>
                <NumberField
                  id={`${idPrefix}-${r.targetId}-nextIncrease`}
                  label={tr("tuanSauTangThem")}
                  value={drafts[r.targetId]?.nextIncrease ?? ""}
                  onChange={(raw) => onIncrease(r.targetId, raw)}
                  error={errorOf(r.targetId, "nextIncrease")}
                  disabled={disabled}
                  placeholder={tr("vD10DuocNhap0")}
                  unit={r.unit}
                  required
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div>
        <label htmlFor={directionId} className={FIELD_LABEL}>
          {tr("dinhHuongTuanSau")} <span className="text-red-600">*</span>
        </label>
        <textarea
          id={directionId}
          value={direction}
          onChange={(e) => onDirection(e.target.value)}
          maxLength={WEEKLY_DIRECTION_MAX}
          rows={3}
          readOnly={disabled}
          aria-invalid={directionError !== null || undefined}
          aria-describedby={directionError ? `${directionId}-error` : undefined}
          placeholder={tr("tuanSauTapTrungVao")}
          className={cn(MODAL_TEXTAREA, "mt-1.5 block min-h-[76px] leading-relaxed", directionError && "border-red-400")}
        />
        {directionError && (
          <p id={`${directionId}-error`} role="alert" className={FIELD_ERROR}>
            {directionError}
          </p>
        )}
      </div>

      <section aria-label={tr("uSLamTuanSau")}>
        <p className="text-[13px] font-semibold text-slate-800">
          {tr("uSLamTuanSau")} <span className="font-normal tabular-nums text-slate-500">{tr("daChon", { size: selected.size })}</span>
        </p>
        {past ? (
          <p data-weekly-past-plan className="mt-1.5 flex items-start gap-1.5 rounded-md bg-slate-100 px-2.5 py-1.5 text-[12px] text-slate-700">
            <Info size={14} aria-hidden className="mt-px shrink-0" />
            {tlLibText("PAST_WEEK_PLAN_NOTICE")}
          </p>
        ) : (
          <p
            data-weekly-next-sprint={weekly.nextSprint ? weekly.nextSprint.id : "none"}
            className={cn(
              "mt-1.5 flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-[12px]",
              weekly.nextSprint ? "bg-blue-50 text-blue-800" : "bg-amber-50 text-amber-800",
            )}
          >
            <Info size={14} aria-hidden className="mt-px shrink-0" />
            {weekly.nextSprint ? tr("viecChonSeDuocDua", { name: weekly.nextSprint.name }) : tlLibText("NO_NEXT_SPRINT_NOTICE")}
          </p>
        )}
        {weekly.candidates.length === 0 ? (
          <p className="mt-2 text-[13px] text-slate-500">{tr("duAnKhongConUS")}</p>
        ) : (
          <ul className="mt-1.5 max-h-[320px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {weekly.candidates.map((t) => {
              const checked = selected.has(t.id);
              const inputId = `${idPrefix}-pick-${t.id}`;
              return (
                <li key={t.id} data-weekly-candidate={t.key} className="flex items-center gap-2.5 px-3 py-2">
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => onToggle(t.id)}
                    aria-label={tr("chon", { key: t.key, title: t.title })}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 accent-blue-600"
                  />
                  <TaskLine
                    spaceId={spaceId}
                    task={t}
                    trailing={
                      t.done ? (
                        <DoneBadge done />
                      ) : t.inNextSprint ? (
                        <span className="ml-auto shrink-0 text-[11px] text-slate-500">{tr("daOSprintTuanSau")}</span>
                      ) : null
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---------- Luồng 4 bước ----------

function initialDrafts(weekly: ProjectWeeklyData): Drafts {
  const sent = weekly.current !== null;
  return Object.fromEntries(
    weekly.targets.map((r) => [
      r.targetId,
      {
        targetId: r.targetId,
        planned: r.plannedFromPlan ? "" : krNumberToInput(r.planned),
        plannedFromPlan: r.plannedFromPlan,
        actualAfter: sent ? krNumberToInput(r.actualAfter) : "",
        nextIncrease: r.nextIncrease === null ? "" : krNumberToInput(r.nextIncrease),
        status: r.status,
      },
    ]),
  );
}

function WeeklyCheckInFlow({
  projectId,
  spaceId,
  weekly,
  onCancel,
  onSaved,
}: {
  projectId: string;
  spaceId: string;
  weekly: ProjectWeeklyData;
  /** Tuần đã qua: nút "Huỷ" đóng form (tuần đang chạy luôn mở form, không có Huỷ). */
  onCancel?: () => void;
  onSaved?: () => void;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.projects.projectCheckInTab");
  const router = useRouter();
  const past = weekly.weekStart < weekly.runningWeekStart;
  const idPrefix = useId();
  const [step, setStep] = useState(0);
  const [drafts, setDrafts] = useState<Drafts>(() => initialDrafts(weekly));
  const [status, setStatus] = useState<ProjectStatus | null>(
    () => weekly.current?.status ?? (weekly.projectStatus === PROJECT_STATUS_NONE ? null : weekly.projectStatus),
  );
  const [learning, setLearning] = useState(() => weekly.current?.learning ?? "");
  const [direction, setDirection] = useState(() => weekly.current?.direction ?? "");
  // Chỉ lấy sẵn US còn trong danh sách chọn — US đã rời dự án không hiện để bỏ chọn, gửi lên sẽ bị từ chối.
  const [selected, setSelected] = useState<Set<string>>(() => {
    const candidateIds = new Set(weekly.candidates.map((t) => t.id));
    return new Set((weekly.current?.planItems ?? []).map((p) => p.id).filter((id) => candidateIds.has(id)));
  });
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  // Thứ tự ô theo thứ tự chỉ tiêu (drafts có thể thiếu chỉ tiêu vừa thêm khi trang được làm mới).
  const draftList: WeeklyTargetDraft[] = weekly.targets.map(
    (r) => drafts[r.targetId] ?? { targetId: r.targetId, planned: "", plannedFromPlan: r.plannedFromPlan, actualAfter: "", nextIncrease: "", status: null },
  );
  const validation = validateWeeklyDraft(draftList, direction);
  // Ô đã gõ sai báo ngay; ô trống bắt buộc chỉ báo sau khi bấm Gửi.
  const errorOf = (targetId: string, field: WeeklyField): string | null => {
    if (validation.ok) return null;
    const error = validation.errors.fields[fieldKey(targetId, field)] ?? null;
    if (!error) return null;
    const raw = draftList.find((d) => d.targetId === targetId)?.[field] ?? "";
    return showErrors || raw.trim() !== "" ? error : null;
  };
  const directionError = !validation.ok && showErrors ? validation.errors.direction : null;

  const setField = (targetId: string, field: "planned" | "actualAfter" | "nextIncrease", raw: string) =>
    setDrafts((cur) => {
      const base = cur[targetId] ?? draftList.find((d) => d.targetId === targetId);
      return base ? { ...cur, [targetId]: { ...base, [field]: raw } } : cur;
    });

  const setTargetStatus = (targetId: string, next: ProjectStatus | null) =>
    setDrafts((cur) => {
      const base = cur[targetId] ?? draftList.find((d) => d.targetId === targetId);
      return base ? { ...cur, [targetId]: { ...base, status: next } } : cur;
    });

  const toggle = (id: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  function focusFirstError(firstStep: number) {
    // Đợi bước có lỗi hiện ra rồi mới focus ô lỗi đầu tiên.
    requestAnimationFrame(() => {
      const root = document.querySelector<HTMLElement>(`[data-weekly-panel="${firstStep}"]`);
      root?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    });
  }

  async function submit() {
    if (saving) return;
    if (!validation.ok) {
      setShowErrors(true);
      const firstStep = validation.errors.firstStep ?? 3;
      setStep(firstStep);
      focusFirstError(firstStep);
      return;
    }
    setSaving(true);
    try {
      const result = await saveProjectWeeklyCheckIn({
        projectId,
        weekStart: weekly.weekStart,
        status,
        targets: validation.values.targets,
        learning: learning.trim() || null,
        direction: validation.values.direction,
        planItemIds: [...selected],
      });
      if (past) {
        toast.success(tr("daLuuCheckInTuan", { value: weekShortLabel(weekly.weekStart) }));
      } else {
        toast.success(weekly.current ? tr("daCapNhatCheckIn") : tr("daGuiCheckInTuan"));
        if (result.moved > 0 && result.nextSprint) toast.success(tr("daDuaViecVao", { moved: result.moved, name: result.nextSprint.name }));
        if (!result.nextSprint && selected.size > 0) toast.info(tlLibText("NO_NEXT_SPRINT_NOTICE"));
        if (result.failed.length > 0) toast.warning(tr("chuaDuaVaoSprintTuan", { value: result.failed.join("; ") }));
      }
      setShowErrors(false);
      setStep(0);
      router.refresh();
      onSaved?.();
    } catch (err) {
      // Giữ nguyên dữ liệu đang nhập.
      toast.error(actionErrorMessage(err, tr("khongGuiDuocCheckIn")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div data-weekly-check-in-form className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
      <Stepper step={step} onSelect={setStep} disabled={saving} />
      <div data-weekly-panel={step} className="min-h-[120px]">
        <h4 className="mb-3 text-[14px] font-semibold text-slate-900">
          {tr("buoc", { value: step + 1, value2: WEEKLY_STEPS[step] })}
        </h4>
        {step === 0 && (
          <StepTargets
            rows={weekly.targets}
            drafts={drafts}
            errorOf={errorOf}
            disabled={saving}
            idPrefix={idPrefix}
            onChange={setField}
            onTargetStatus={setTargetStatus}
            status={status}
            onStatus={setStatus}
            past={past}
          />
        )}
        {step === 1 && <StepTasks spaceId={spaceId} weekly={weekly} />}
        {step === 2 && (
          <div>
            <label htmlFor={`${idPrefix}-learning`} className={FIELD_LABEL}>
              {tr("learning")}
            </label>
            <textarea
              id={`${idPrefix}-learning`}
              value={learning}
              onChange={(e) => setLearning(e.target.value)}
              maxLength={WEEKLY_LEARNING_MAX}
              rows={5}
              readOnly={saving}
              placeholder={tr("tuanNayRutRaDuoc")}
              className={cn(MODAL_TEXTAREA, "mt-1.5 block min-h-[120px] leading-relaxed")}
            />
            <p className="mt-1 text-[12px] text-slate-500">{tr("learningDuocLuuVaoTab")}</p>
          </div>
        )}
        {step === 3 && (
          <StepPlan
            spaceId={spaceId}
            weekly={weekly}
            drafts={drafts}
            errorOf={errorOf}
            directionError={directionError}
            disabled={saving}
            idPrefix={idPrefix}
            onIncrease={(id, raw) => setField(id, "nextIncrease", raw)}
            direction={direction}
            onDirection={setDirection}
            selected={selected}
            onToggle={toggle}
            past={past}
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
        {step > 0 ? (
          <button type="button" onClick={() => setStep(step - 1)} disabled={saving} className={BTN_SECONDARY}>
            {tr("quayLai")}
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          {onCancel && (
            <button type="button" data-weekly-cancel onClick={onCancel} disabled={saving} className={BTN_SECONDARY}>
              {tr("huy")}
            </button>
          )}
          {step < WEEKLY_STEPS.length - 1 ? (
            <button type="button" data-weekly-next onClick={() => setStep(step + 1)} disabled={saving} className={BTN_PRIMARY}>
              {tr("tiep")}
            </button>
          ) : (
            <button type="button" data-weekly-submit onClick={submit} disabled={saving} className={BTN_PRIMARY}>
              {saving ? tr("dangGui") : tr("gui")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Check-in tuần đã gửi (chỉ xem) ----------

/** "Bổ sung ngày 02/12/2026" — check-in gửi sau khi tuần đã hết. */
function SupplementedNote({ on }: { on: string | null }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  if (!on) return null;
  return (
    <span data-weekly-supplemented={on} className="inline-flex h-5 items-center rounded bg-amber-50 px-1.5 text-[11px] font-semibold text-amber-800">
      {tr("boSungNgay", { value: fmtDateVN(on) ?? "" })}
    </span>
  );
}

/** EXC-2042: tên sprint của tuần ở "Check-in trước đây" — để tìm lại tuần theo sprint; tuần không có sprint thì không hiện gì. */
function WeekSprintName({ label }: { label: string }) {
  if (!label) return null;
  return (
    <span data-weekly-sprints={label} title={label} className="min-w-0 max-w-full truncate text-[12px] font-medium text-slate-600">
      {clipLabel(label)}
    </span>
  );
}

function WeeklyEntry({ item, spaceId, action }: { item: ProjectWeeklyCheckInItem; spaceId: string; action?: ReactNode }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  const locale = useAppLocale();
  const by = item.updatedBy ?? item.author;
  return (
    <li data-weekly-entry={item.weekStart} className="min-w-0 rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
        <span className="text-[13px] font-semibold text-slate-900">{tr("tuan", { value: weekLabel(item.weekStart) })}</span>
        <WeekSprintName label={item.sprintLabel} />
        <span aria-hidden>·</span>
        <UserCardTrigger userId={by.id} name={by.name} className="gap-1.5">
          <GoalPersonAvatar person={by} size={20} />
          <span className="font-medium text-slate-800 hover:underline">{by.name}</span>
        </UserCardTrigger>
        <time dateTime={item.updatedAt} className="tabular-nums">
          {whenLabel(item.updatedAt)}
        </time>
        {item.status && <GoalStatusLozenge status={item.status} className="ml-1" />}
        <SupplementedNote on={item.supplementedOn} />
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {item.targets.length > 0 && (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-[12px]">
            <thead className="text-slate-500">
              <tr>
                <th className="py-1 pr-3 font-medium">{tr("chiTieu")}</th>
                <th className="py-1 pr-3 font-medium">{tr("dat3")}</th>
                <th className="py-1 pr-3 font-medium">{tr("dat")}</th>
                <th className="py-1 pr-3 font-medium">{tr("thucTe")}</th>
                <th className="py-1 pr-3 font-medium">{tr("tuanSauTang")}</th>
                <th className="py-1 font-medium">{tr("trangThai")}</th>
              </tr>
            </thead>
            <tbody className="tabular-nums text-slate-700">
              {item.targets.map((t) => (
                <tr key={t.id} className="border-t border-slate-100">
                  <td className="py-1 pr-3 font-medium text-slate-800">{t.name}</td>
                  <td className="py-1 pr-3">{withUnit(t.planned, t.unit, locale)}</td>
                  <td className="py-1 pr-3 font-semibold text-slate-900">{signed(achievedOf(t.actualBefore, t.actualAfter), t.unit, locale)}</td>
                  <td className="py-1 pr-3">
                    {showNumber(t.actualBefore)} <span aria-hidden>→</span>
                    <span className="sr-only"> {tr("chuyenSang")} </span> {withUnit(t.actualAfter, t.unit, locale)}
                  </td>
                  <td className="py-1 pr-3">{withUnit(t.nextIncrease, t.unit, locale)}</td>
                  <td className="py-1">{t.status ? <TargetStatusBadge status={t.status} /> : <span className="text-slate-400">{tr("khongChon")}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {item.learning && (
        <div className="mt-2">
          <p className={FIELD_LABEL}>{tr("learning")}</p>
          <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-800">{item.learning}</p>
        </div>
      )}
      {item.direction && (
        <div className="mt-2">
          <p className={FIELD_LABEL}>{tr("dinhHuongTuanSau")}</p>
          <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-800">{item.direction}</p>
        </div>
      )}
      {item.planItems.length > 0 && (
        <div className="mt-2">
          <p className={FIELD_LABEL}>{tr("uSTuanSau")}</p>
          <ul className="mt-1 space-y-1">
            {item.planItems.map((p) => (
              <li key={p.id} className="flex items-center gap-2">
                <KeyChip value={p.key} />
                <Link href={workItemHref(spaceId, p.id)} className="min-w-0 truncate text-[13px] text-slate-800 hover:text-blue-700 hover:underline">
                  {p.title}
                </Link>
                {p.done && <span className="shrink-0 text-[11px] font-semibold text-emerald-700">{tr("xong")}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

// ---------- Check-in kiểu cũ (EXC-1401, chỉ xem) ----------

function TargetChange({ t }: { t: ProjectCheckInTargetItem }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <li className="text-[12px] text-slate-600">
      <span className="font-medium text-slate-700">{t.name}</span>: <span className="tabular-nums">{t.before === null ? tr("chuaCo") : formatKrNumber(t.before)}</span>
      <span aria-hidden> → </span>
      <span className="sr-only"> {tr("chuyenSang")} </span>
      <span className="font-semibold tabular-nums text-slate-900">{formatKrNumber(t.after)}</span>
      {t.unit && <span> {t.unit}</span>}
    </li>
  );
}

function CheckInEntry({ item }: { item: ProjectCheckInItem }) {
  return (
    <li data-check-in-entry={item.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-500">
        <UserCardTrigger userId={item.author.id} name={item.author.name} className="gap-1.5">
          <GoalPersonAvatar person={item.author} size={20} />
          <span className="font-medium text-slate-800 hover:underline">{item.author.name}</span>
        </UserCardTrigger>
        <span aria-hidden>·</span>
        <time dateTime={item.createdAt} className="tabular-nums">
          {whenLabel(item.createdAt)}
        </time>
        <GoalStatusLozenge status={item.status} className="ml-1" />
      </div>
      {item.targets.length > 0 && <ul className="mt-2 space-y-0.5">{item.targets.map((t) => <TargetChange key={t.id} t={t} />)}</ul>}
      {item.note && <p className="mt-2 whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-800">{item.note}</p>}
    </li>
  );
}

function StateBadge({ sent, past }: { sent: boolean; past: boolean }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <span
      data-weekly-state={sent ? "sent" : "none"}
      className={cn(
        "inline-flex h-5 items-center rounded px-1.5 text-[11px] font-semibold",
        sent ? "bg-emerald-50 text-emerald-700" : past ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600",
      )}
    >
      {past ? (sent ? tr("daCheckIn") : tr("chuaCheckIn")) : sent ? tr("daGui") : tr("chuaCo2")}
    </span>
  );
}

const WEEK_STATE_DOT: Record<ProjectWeeklyData["weeks"][number]["state"], string> = {
  running: "bg-blue-500",
  sent: "bg-emerald-500",
  missing: "bg-amber-500",
};

/** Dòng "Chưa check-in" của tuần thiếu trong "Check-in trước đây". */
function MissingWeekEntry({ weekStart, sprintLabel, onSupplement }: { weekStart: string; sprintLabel: string; onSupplement: (() => void) | null }) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  return (
    <li data-weekly-missing={weekStart} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-dashed border-slate-300 bg-white px-4 py-3">
      <span className="text-[13px] font-semibold text-slate-900">{tr("tuan", { value: weekLabel(weekStart) })}</span>
      <WeekSprintName label={sprintLabel} />
      <StateBadge sent={false} past />
      {onSupplement && (
        <button type="button" data-weekly-supplement={weekStart} onClick={onSupplement} className={cn(BTN_SECONDARY, "ml-auto h-8 border border-slate-200")}>
          {tr("boSungCheckIn")}
        </button>
      )}
    </li>
  );
}

export function ProjectCheckInTab({
  projectId,
  spaceId,
  weekly,
  checkIns,
  canCheckIn,
}: {
  projectId: string;
  spaceId: string;
  weekly: ProjectWeeklyData;
  checkIns: readonly ProjectCheckInItem[];
  canCheckIn: boolean;
}) {
  const tr = useTranslations("components.projects.projectCheckInTab");
  const weekLabelId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const requestRef = useRef(0);
  // null = tuần đang chạy (theo dữ liệu mới nhất của trang — qua tuần mới vẫn đúng sau khi tải lại).
  const [picked, setPicked] = useState<string | null>(null);
  const selectedWeek = picked ?? weekly.runningWeekStart;
  const [pastData, setPastData] = useState<ProjectWeeklyData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const isRunning = selectedWeek === weekly.runningWeekStart;
  const shown = isRunning ? weekly : pastData?.weekStart === selectedWeek ? pastData : null;
  const editableWeeks = new Set(weekly.weeks.map((w) => w.weekStart));

  async function loadWeek(weekStart: string) {
    const request = ++requestRef.current;
    setLoadError(null);
    try {
      const data = await getProjectWeeklyCheckIn({ projectId, weekStart });
      if (request === requestRef.current) setPastData(data);
    } catch (err) {
      if (request === requestRef.current) setLoadError(actionErrorMessage(err, tr("khongTaiDuocCheckIn")));
    }
  }

  function selectWeek(weekStart: string, edit: boolean) {
    setEditing(edit);
    if (weekStart !== weekly.runningWeekStart) {
      setPicked(weekStart);
      void loadWeek(weekStart);
    } else {
      setPicked(null);
      requestRef.current += 1;
    }
  }

  /** Bấm "Bổ sung check-in" / "Sửa" ở "Check-in trước đây": chọn tuần đó ở ô "Tuần", mở form và cuộn lên. */
  function openWeekForm(weekStart: string) {
    selectWeek(weekStart, true);
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const canWriteShown = canCheckIn && shown !== null && shown.writable;
  const sent = Boolean(shown?.current);

  const missingWeeks = weekly.weeks.filter((w) => w.state === "missing");
  const historyRows = [
    ...weekly.history.map((c) => ({ weekStart: c.weekStart, sprintLabel: c.sprintLabel, item: c as ProjectWeeklyCheckInItem | null })),
    ...missingWeeks.map((w) => ({ weekStart: w.weekStart, sprintLabel: w.sprintLabel, item: null })),
  ].sort((a, b) => b.weekStart.localeCompare(a.weekStart));
  const hasHistory = historyRows.length > 0 || checkIns.length > 0;

  let body: ReactNode;
  if (isRunning) {
    body = canCheckIn ? (
      <WeeklyCheckInFlow key={weekly.weekStart} projectId={projectId} spaceId={spaceId} weekly={weekly} />
    ) : weekly.current ? (
      <ul>
        <WeeklyEntry item={weekly.current} spaceId={spaceId} />
      </ul>
    ) : (
      <p className="text-[13px] text-slate-500">{tr("tuanNayChuaCheckIn")}</p>
    );
  } else if (!shown) {
    body = loadError ? (
      <p role="alert" className="text-[13px] text-red-600">
        {loadError}
      </p>
    ) : (
      <p className="text-[13px] text-slate-500">{tr("dangTai")}</p>
    );
  } else if (editing && canWriteShown) {
    body = (
      <WeeklyCheckInFlow
        key={`${shown.weekStart}:${shown.current?.updatedAt ?? "new"}`}
        projectId={projectId}
        spaceId={spaceId}
        weekly={shown}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          void loadWeek(shown.weekStart);
        }}
      />
    );
  } else if (shown.current) {
    body = (
      <ul>
        <WeeklyEntry
          item={shown.current}
          spaceId={spaceId}
          action={
            canWriteShown ? (
              <button type="button" data-weekly-edit onClick={() => setEditing(true)} className={cn(BTN_SECONDARY, "h-8 border border-slate-200")}>
                {tr("sua")}
              </button>
            ) : null
          }
        />
      </ul>
    );
  } else {
    body = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-slate-300 px-4 py-3">
        <p className="text-[13px] text-slate-700">{tr("tuanNayChuaCheckIn2")}</p>
        {canWriteShown ? (
          <button type="button" data-weekly-supplement={shown.weekStart} onClick={() => setEditing(true)} className={cn(BTN_PRIMARY, "h-8")}>
            {tr("boSungCheckIn")}
          </button>
        ) : canCheckIn ? null : (
          <p className="text-[12px] text-slate-500">{tr("pICNguoiTaoDuAn")}</p>
        )}
      </div>
    );
  }

  return (
    <div data-project-check-ins className="space-y-5 p-4">
      <section ref={sectionRef} aria-label={tr("checkInTheoTuan")} className="scroll-mt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h3 className="text-[14px] font-semibold text-slate-900">{tr("checkInTuan", { value: weekLabel(selectedWeek) })}</h3>
            {shown && <StateBadge sent={sent} past={!isRunning} />}
            {shown?.current && (
              <span className="text-[12px] text-slate-500">
                {tr("guiLuc", { name: (shown.current.updatedBy ?? shown.current.author).name, value: whenLabel(shown.current.updatedAt) })}
                {isRunning && canCheckIn && tr("suaDuocDenHetChu")}
              </span>
            )}
          </div>
          {weekly.weeks.length > 0 && (
            <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
              <span id={weekLabelId} className={FIELD_LABEL}>
                {tr("tuan2")}
              </span>
              <div data-weekly-week-select className="min-w-0 flex-1 sm:w-[320px] sm:flex-none">
                <CustomSelect
                  size="sm"
                  aria-labelledby={weekLabelId}
                  value={selectedWeek}
                  onChange={(v) => selectWeek(v, false)}
                  options={weekly.weeks.map((w) => ({
                    value: w.weekStart,
                    label: weekOptionLabel(w.weekStart, w.state, w.sprintLabel),
                    leading: <span className={cn("h-2 w-2 rounded-full", WEEK_STATE_DOT[w.state])} />,
                  }))}
                />
              </div>
            </div>
          )}
        </div>
        {body}
      </section>

      <section aria-label={tr("checkInTruocDay")} className="space-y-2">
        <h3 className="text-[13px] font-semibold text-slate-800">{tr("checkInTruocDay")}</h3>
        {!hasHistory ? (
          <div className="flex flex-col items-center px-4 py-8 text-center">
            <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
              <ClipboardCheck size={18} />
            </span>
            <p className="mt-3 text-[13px] font-semibold text-slate-800">{tr("chuaCoCheckInNao")}</p>
          </div>
        ) : (
          <ul className="space-y-2">
            {historyRows.map((row) =>
              row.item ? (
                <WeeklyEntry
                  key={row.item.id}
                  item={row.item}
                  spaceId={spaceId}
                  action={
                    canCheckIn && editableWeeks.has(row.weekStart) ? (
                      <button
                        type="button"
                        data-weekly-edit={row.weekStart}
                        onClick={() => openWeekForm(row.weekStart)}
                        className={cn(BTN_SECONDARY, "h-8 border border-slate-200")}
                      >
                        {tr("sua")}
                      </button>
                    ) : null
                  }
                />
              ) : (
                <MissingWeekEntry
                  key={row.weekStart}
                  weekStart={row.weekStart}
                  sprintLabel={row.sprintLabel}
                  onSupplement={canCheckIn ? () => openWeekForm(row.weekStart) : null} />
              ),
            )}
            {checkIns.map((c) => (
              <CheckInEntry key={c.id} item={c} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
