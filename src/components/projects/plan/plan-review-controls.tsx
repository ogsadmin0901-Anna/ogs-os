"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Check, MessageSquareText, RotateCcw, X } from "lucide-react";
import { reviewPlanItems, type ReviewPlanItemsResult } from "@/actions/project-plan";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { isPlanItemHeld, type PlanItemState, type PlanReviewAction } from "@/lib/projects/plan-item";
import { cn } from "@/lib/utils";
import { PlanNoteDialog } from "../plan-changes-dialog";
import { FOCUS } from "../project-ui";
import { useProjectAction } from "../use-project-action";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Duyệt TỪNG việc Agent PO đề xuất trên danh sách Kế hoạch (src/lib/projects/plan-item.ts): chip "PO đề xuất" + trạng thái; người duyệt
// (PIC dự án / admin) thấy trên dòng: Duyệt · Góp ý (hộp ghi chú) · Bỏ, hoặc Khôi phục ở mục "Đã bỏ"; ô tick chọn nhiều + thanh nổi
// "Duyệt N việc đã chọn". Không có PlanReviewProvider (vd danh sách Projects) → chỉ hiện chip. Timeline của dự án (space-timeline.tsx)
// dùng bản `compact`: chip nhỏ + nút chỉ có icon (tên nút ở tooltip / nhãn đọc màn hình) cho dòng hẹp.

interface PlanReviewApi {
  /** Mọi việc (id) chọn được — chỉ việc chờ duyệt / cần sửa. */
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
  busy: boolean;
  run: (action: PlanReviewAction, ids: string[], note?: string) => Promise<boolean>;
}

const PlanReviewContext = createContext<PlanReviewApi | null>(null);

const usePlanReview = (): PlanReviewApi | null => useContext(PlanReviewContext);

const DONE_TEXT = (t: Translate): Record<PlanReviewAction, string> => ({
  approve: t("daDuyet"),
  changes: t("daGuiGopYCho"),
  drop: t("daBo"),
  restore: t("daKhoiPhucChoDuyet"),
});

const FAIL_TEXT = (t: Translate): Record<PlanReviewAction, string> => ({
  approve: t("khongDuyetDuoc"),
  changes: t("khongGuiDuocGopY"),
  drop: t("khongBoDuoc"),
  restore: t("khongKhoiPhucDuoc"),
});

/** Báo kết quả 1 lượt: số việc đã đổi, số việc chuyển Agent Dev, số việc "Cần người" vừa báo người xử lý, việc bị bỏ qua (kèm lý do). */
function report(t: Translate, action: PlanReviewAction, r: ReviewPlanItemsResult): void {
  const skipped = r.skipped.map((s) => `${s.label}: ${s.reason}`).join("\n");
  if (r.done === 0) {
    toast.error(r.skipped[0]?.reason ?? FAIL_TEXT(t)[action], skipped && r.skipped.length > 1 ? { description: skipped } : undefined);
    return;
  }
  const count = r.done > 1 ? t("viec", { done: r.done }) : "";
  const dev = r.toAgentDev > 0 ? t("viecChuyenChoAgentDev", { toAgentDev: r.toAgentDev }) : "";
  const human = r.needsHuman > 0 ? t("viecCanNguoiLamPO", { needsHuman: r.needsHuman }) : "";
  toast.success(`${DONE_TEXT(t)[action]}${count}${dev}${human}`, skipped ? { description: t("boQua", { skipped }) } : undefined);
}

export function PlanReviewProvider({ projectId, enabled, children }: { projectId: string; enabled: boolean; children: ReactNode }) {
  const t = useTranslations("components.projects.plan.planReviewControls");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const { busy, run: runAction } = useProjectAction();
  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const run = useCallback(
    async (action: PlanReviewAction, ids: string[], note?: string) => {
      const box: { result?: ReviewPlanItemsResult } = {};
      const ok = await runAction(
        async () => {
          box.result = await reviewPlanItems({ projectId, action, ids, note });
        },
        { fail: FAIL_TEXT(t)[action] },
      );
      if (ok && box.result) {
        report(t, action, box.result);
        setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))));
      }
      return ok;
    },
    [projectId, runAction, t],
  );
  const api = useMemo(() => ({ selected, toggle, busy, run }), [selected, toggle, busy, run]);
  if (!enabled) return <>{children}</>;
  return (
    <PlanReviewContext.Provider value={api}>
      {children}
      <SelectionBar />
    </PlanReviewContext.Provider>
  );
}

const STATE_TONE: Record<PlanItemState, string> = {
  "de-xuat": "bg-amber-50 text-amber-800 ring-amber-200",
  "can-sua": "bg-rose-50 text-rose-700 ring-rose-200",
  "da-duyet": "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "da-bo": "bg-slate-100 text-slate-600 ring-slate-200",
};

const CHIP = "inline-flex shrink-0 items-center whitespace-nowrap rounded-full font-semibold ring-1 ring-inset";
const CHIP_SIZE = "h-5 px-2 text-[11px]";
const CHIP_SIZE_COMPACT = "h-[18px] px-1.5 text-[10px]";

/** "PO đề xuất" + trạng thái duyệt. Việc người tạo (null) → không có chip. Góp ý gần nhất hiện khi rê chuột. */
export function PlanItemChips({ state, note, compact = false }: { state: PlanItemState | null; note?: string | null; compact?: boolean }) {
  const tlPlanItemState = useTranslations("common.planItemState");
  const t = useTranslations("components.projects.plan.planReviewControls");
  if (state === null) return null;
  const hint = note?.trim() ? t("gopYGanNhat", { note: note.trim() }) : undefined;
  const size = compact ? CHIP_SIZE_COMPACT : CHIP_SIZE;
  // Dòng hẹp (Timeline): 1 chip trạng thái, "PO đề xuất" nằm ở tooltip — giữ dòng 1 hàng (owner 2026-11-18).
  if (compact) {
    return (
      <span data-plan-item={state} className={cn(CHIP, size, STATE_TONE[state])} title={[t("pODeXuat", { value: tlPlanItemState(state) }), hint].filter(Boolean).join("\n")}>
        {tlPlanItemState(state)}
      </span>
    );
  }
  return (
    <span data-plan-item={state} className="inline-flex shrink-0 items-center gap-1">
      <span className={cn(CHIP, size, "bg-violet-50 text-violet-700 ring-violet-200")}>{t("pODeXuat2")}</span>
      <span className={cn(CHIP, size, STATE_TONE[state])} title={hint}>
        {tlPlanItemState(state)}
      </span>
    </span>
  );
}

const ACTION_BUTTON = cn(
  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);
// Dòng hẹp (Timeline): icon + chữ nhỏ — tooltip trình duyệt hiện chậm, owner rê chuột không biết nút là gì (2026-11-18).
const ACTION_ICON = cn(
  "inline-flex h-6 items-center gap-0.5 rounded-md px-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);

/** 1 nút thao tác: đủ chữ, hoặc (compact) chỉ icon — tên ở tooltip + nhãn đọc màn hình. */
function ActionButton({
  action,
  label,
  icon,
  tone,
  compact,
  itemLabel,
  disabled,
  title,
  onClick,
}: {
  action: PlanReviewAction;
  label: string;
  icon: ReactNode;
  tone: string;
  compact: boolean;
  itemLabel: string;
  disabled: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-plan-action={action}
      disabled={disabled}
      title={title}
      aria-label={compact ? `${label} ${itemLabel}` : undefined}
      onClick={onClick}
      className={cn(compact ? ACTION_ICON : ACTION_BUTTON, tone)}
    >
      {icon}
      {label}
    </button>
  );
}

export interface PlanItemRef {
  id: string;
  /** Mã / tên — cho nhãn đọc màn hình + tiêu đề hộp góp ý. */
  label: string;
  state: PlanItemState | null;
  started: boolean;
  isEpic: boolean;
  /** plan_state của Epic cha (US / Task). */
  parentState?: PlanItemState | null;
}

const approvable = (s: PlanItemState | null) => s === "de-xuat" || s === "can-sua";

/** Ô tick chọn nhiều — chỉ việc chờ duyệt / cần sửa, chỉ người duyệt. */
export function PlanSelectBox({ item }: { item: PlanItemRef }) {
  const t = useTranslations("components.projects.plan.planReviewControls");
  const review = usePlanReview();
  if (!review || !approvable(item.state)) return null;
  return (
    <input
      type="checkbox"
      data-plan-select={item.id}
      checked={review.selected.has(item.id)}
      onChange={() => review.toggle(item.id)}
      aria-label={t("chonDeDuyet", { label: item.label })}
      className="h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-blue-600 accent-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
    />
  );
}

/** Nút trên dòng cho người duyệt: chờ duyệt / cần sửa → Duyệt · Góp ý · Bỏ; đã duyệt chưa vào làm → Góp ý · Bỏ; đã bỏ → Khôi phục. */
export function PlanItemActions({ item, compact = false }: { item: PlanItemRef; compact?: boolean }) {
  const t = useTranslations("components.projects.plan.planReviewControls");
  const review = usePlanReview();
  const [asking, setAsking] = useState(false);
  const [dropping, setDropping] = useState(false);
  if (!review || item.state === null) return null;
  const { busy, run } = review;
  const state = item.state;
  const parentHeld = !item.isEpic && isPlanItemHeld(item.parentState ?? null);
  const canChange = state === "de-xuat" || (state === "da-duyet" && !item.started);
  const canDrop = approvable(state) || (state === "da-duyet" && !item.started);
  const common = { compact, itemLabel: item.label };
  if (state === "da-bo") {
    return (
      <ActionButton
        {...common}
        action="restore"
        label={t("khoiPhuc")}
        icon={<RotateCcw size={13} aria-hidden />}
        tone="text-slate-700 hover:bg-slate-100"
        disabled={busy}
        onClick={() => void run("restore", [item.id])}
      />
    );
  }
  if (!approvable(state) && !canDrop) return null;
  return (
    <span data-plan-actions className="inline-flex shrink-0 items-center gap-0.5">
      {approvable(state) && (
        <ActionButton
          {...common}
          action="approve"
          label={t("duyet")}
          icon={<Check size={13} aria-hidden />}
          tone="text-emerald-700 hover:bg-emerald-50"
          disabled={busy || parentHeld}
          title={parentHeld ? t("duyetEpicChuaViecNay") : undefined}
          onClick={() => void run("approve", [item.id])}
        />
      )}
      {canChange && (
        <ActionButton
          {...common}
          action="changes"
          label={t("gopY")}
          icon={<MessageSquareText size={13} aria-hidden />}
          tone="text-slate-700 hover:bg-slate-100"
          disabled={busy}
          onClick={() => setAsking(true)}
        />
      )}
      {canDrop && (
        <ActionButton
          {...common}
          action="drop"
          label={t("bo")}
          icon={<X size={13} aria-hidden />}
          tone="text-rose-700 hover:bg-rose-50"
          disabled={busy}
          onClick={() => setDropping(true)}
        />
      )}
      {asking && (
        <PlanNoteDialog
          title={t("gopYCho", { label: item.label })}
          subtitle={t("agentPOSuaDungViec")}
          placeholder={t("vDTachPhanThanhToan")}
          submitLabel={t("guiGopY")}
          busy={busy}
          onClose={() => setAsking(false)}
          onSubmit={(note) => run("changes", [item.id], note)}
        />
      )}
      <ConfirmDialog
        open={dropping}
        variant="danger"
        title={t("bo2", { label: item.label })}
        description={
          item.isEpic
            ? t("epicChuyenXuongMucDa")
            : t("viecChuyenXuongMucDa")
        }
        confirmLabel={t("bo")}
        cancelLabel={t("huy")}
        busy={busy}
        busyLabel={t("dangBo")}
        onConfirm={() => void run("drop", [item.id]).then((ok) => ok && setDropping(false))}
        onCancel={() => setDropping(false)}
      />
    </span>
  );
}

/** Thanh nổi cuối màn hình khi đã tick: "Duyệt N việc đã chọn" (xác nhận trước) · Bỏ chọn. */
function SelectionBar() {
  const t = useTranslations("components.projects.plan.planReviewControls");
  const review = usePlanReview();
  const [confirming, setConfirming] = useState(false);
  if (!review || review.selected.size === 0) return null;
  const ids = [...review.selected];
  const n = ids.length;
  const clear = () => ids.forEach((id) => review.toggle(id));
  return (
    <div
      data-plan-selection
      role="region"
      aria-label={t("viecDaChon")}
      className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-lg shadow-slate-900/10 sm:inset-x-0"
    >
      <span className="text-[13px] font-medium tabular-nums text-slate-700">{t("daChonViec", { n })}</span>
      <span className="flex items-center gap-1.5">
        <button type="button" onClick={clear} disabled={review.busy} className={cn(ACTION_BUTTON, "h-8 text-slate-600 hover:bg-slate-100")}>
          {t("boChon")}
        </button>
        <button
          type="button"
          data-plan-approve-selected
          onClick={() => setConfirming(true)}
          disabled={review.busy}
          className={cn(ACTION_BUTTON, "h-8 bg-blue-600 px-3 font-semibold text-white hover:bg-blue-700")}
        >
          <Check size={14} aria-hidden />
          {t("duyetViecDaChon", { n })}
        </button>
      </span>
      <ConfirmDialog
        open={confirming}
        title={t("duyetViecDaChon2", { n })}
        description={t("viecGiaoChoAgentSe")}
        confirmLabel={t("duyetViec", { n })}
        cancelLabel={t("huy")}
        busy={review.busy}
        busyLabel={t("dangDuyet")}
        onConfirm={() => void review.run("approve", ids).then((ok) => ok && setConfirming(false))}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
