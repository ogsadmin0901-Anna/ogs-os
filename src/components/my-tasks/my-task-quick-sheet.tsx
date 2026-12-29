"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, CalendarArrowUp, CheckCheck, ExternalLink, LoaderCircle, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { CustomSelect } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { updateSubItem, updateWorkItem } from "@/actions/work-items";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import type { ParentCloseOffer } from "@/lib/parent-close-model";
import { postponeMyTask } from "@/actions/my-task-quick";
import { allWorkItemHref } from "@/lib/all-work/all-work-model";
import { SUBTASK_STATUSES, WORK_ITEM_STATUSES, STATUS_DOT } from "@/lib/work-item-status";
import { duePatchOf, sameDue, type DueValue } from "@/lib/work-item-deadline-model";
import { PLAN_PRIORITIES, PLAN_PRIORITY_VALUE, planPriorityOf, type PlanPriority } from "@/lib/my-work-plan-model";
import { ddmm, spaceColor, spaceKeyOf } from "@/lib/my-work-space-model";
import { BLOCKED_REASON_MAX } from "@/lib/work-item-status-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { reviewStatusOptions } from "@/lib/task-review-model";
import { useCompleteMode } from "@/components/complete-task/complete-eligibility";
import { SpaceDot, useSpaceLabel } from "./my-work-spaces";
import { clearWorkItemWaiting, setWorkItemWaiting } from "@/actions/work-item-waiting";
import { hasWaiting } from "@/lib/work-waiting-model";
import { WaitingFields, sameWaitingForm, waitingFormInvalid, waitingFormOf, waitingPayload, type WaitingFormValue } from "@/components/work-waiting/waiting-fields";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";

// OGS-189 — tấm ⋯ trên dòng việc (máy tính: hộp nổi giữa màn; điện thoại: tấm từ dưới lên): tên việc + Không gian, Trạng thái (6 giá trị),
// Ưu tiên P0 / P1 / P2, Ngày (hạn, giữ giờ). Nút: Lưu ("Đã lưu.") · Dời sang ngày mai (máy chủ tính — src/lib/my-task-quick-model.ts) ·
// Mở chi tiết · Đóng · OGS-270: Lưu trữ / Bỏ lưu trữ + Xoá (theo quyền — cờ canDelete; màn cha hỏi xác nhận rồi xoá). Lưu qua updateWorkItem / updateSubItem (quyền sửa việc, khoá Chờ duyệt → Hoàn thành của OGS-172, luật minh chứng,
// Tạm hoãn cần lý do — đều ở máy chủ). QuickSheetShell dùng chung cho form gọn Quick Add (OGS-313).
// OGS-306: là hộp "Sửa" của dòng việc dùng chung (src/components/task-row) — trang Khách / Nhãn / Dự án dùng lại nguyên hộp này.
// OGS-311: + khối "Đang chờ" (đặt / sửa — lưu cùng nút Lưu; "Đã nhận" xoá ngay) cho việc có tải trạng thái chờ.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
export const QUICK_LABEL = "mb-1 block text-[12px] font-semibold text-slate-600";
export const QUICK_INPUT =
  "h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-[14px] text-slate-800 focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 min-[901px]:h-10 min-[901px]:text-[13px]";
export const QUICK_PRIMARY = `inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 min-[901px]:h-9 min-[901px]:text-[13px] ${FOCUS_RING}`;
export const QUICK_SECONDARY = `inline-flex h-11 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[14px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 min-[901px]:h-9 min-[901px]:text-[13px] ${FOCUS_RING}`;

/**
 * OGS-313: vùng nhìn thấy của trình duyệt (visualViewport) — iPhone mở bàn phím thì vùng này thấp lại còn khung cố định không đổi. Tấm bám
 * theo vùng này để form gọn vẫn nằm trọn trên bàn phím. Trình duyệt không có visualViewport → null (giữ kiểu cũ).
 */
function useVisibleViewport(active: boolean): { top: number; height: number } | null {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const vv = active && typeof window !== "undefined" ? window.visualViewport : null;
    if (!vv) return;
    const update = () => setBox({ top: vv.offsetTop, height: vv.height });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);
  return active ? box : null;
}

/** Khung tấm: điện thoại = tấm từ dưới lên (rộng hết màn), máy tính = hộp nổi giữa màn. Esc / bấm nền = đóng (trừ khi đang lưu). */
export function QuickSheetShell({
  mobile,
  title,
  subtitle,
  busy,
  onClose,
  children,
  footer,
  dataAttr,
  fitKeyboard = false,
}: {
  mobile: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
  dataAttr: string;
  /** OGS-313: điện thoại — tấm bám vùng nhìn thấy (nằm trên bàn phím khi bàn phím mở). */
  fitKeyboard?: boolean;
}) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const visible = useVisibleViewport(mobile && fitKeyboard);

  useEffect(() => {
    // Esc của ô chọn đang mở (CustomSelect gọi preventDefault) chỉ đóng ô chọn.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || busy) return;
      e.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className={cn("fixed inset-0 z-[9999] flex bg-black/30", mobile ? "items-end" : "items-center justify-center px-4 py-6")}
      style={visible ? { top: visible.top, height: visible.height, bottom: "auto" } : undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        {...{ [dataAttr]: mobile ? "sheet" : "popover" }}
        className={cn(
          "flex w-full min-w-0 flex-col bg-white shadow-2xl",
          mobile ? "max-h-[88dvh] rounded-t-2xl pb-[env(safe-area-inset-bottom)]" : "max-h-full max-w-md rounded-xl border border-slate-200",
        )}
        style={visible ? { maxHeight: `min(88dvh, ${Math.max(0, visible.height - 8)}px)` } : undefined}
      >
        {mobile && <span aria-hidden className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300" />}
        <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="break-words text-[15px] font-semibold leading-snug text-slate-900">
              {title}
            </h2>
            {subtitle && <div className="mt-0.5 min-w-0 text-[12px] text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("dong")}
            title={t("dong")}
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">{children}</div>
        <div className="border-t border-slate-100 px-4 py-3">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

const STATUS_KEY: Record<WorkItemStatus, string> = {
  TODO: "stTODO",
  IN_PROGRESS: "stIN_PROGRESS",
  IN_REVIEW: "stIN_REVIEW",
  DONE: "stDONE",
  BLOCKED: "stBLOCKED",
  CANCELLED: "stCANCELLED",
};

const PRIORITY_KEY: Record<PlanPriority, string> = { P0: "uuTienP0", P1: "uuTienP1", P2: "uuTienP2" };

/** Kết quả lưu ở tấm (để màn cha đổi tại chỗ rồi tải lại). */
export interface QuickSheetSaved {
  status?: WorkItemStatus;
}

/** Đủ để sửa nhanh 1 việc / việc con (OGS-306: dùng chung cho Việc của tôi và các danh sách việc của trang Khách / Nhãn / Dự án). */
export type QuickSheetEntry = Pick<
  MyWorkEntry,
  "kind" | "id" | "title" | "status" | "priority" | "deadline" | "deadlineTime" | "deadlineFromParent" | "workItemId" | "archived" | "canDelete" | "waiting"
>;

/** Dòng Không gian (chấm màu + tên) dưới tên việc ở tấm ⋯ của Việc của tôi. */
export function MyEntrySpaceLine({ entry }: { entry: MyWorkEntry }) {
  const spaceLabel = useSpaceLabel();
  const key = spaceKeyOf(entry);
  const name = spaceLabel({
    key,
    workspace: ((entry.workspace as WorkWorkspaceValue | null | undefined) ?? "business"),
    customer: key.startsWith("client") ? entry.customer : null,
  });
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <SpaceDot color={spaceColor(key, key.startsWith("client") ? entry.customer : null)} />
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

/**
 * "Mở chi tiết" của 1 việc ở Việc của tôi. OGS-242: Task (không giao Agent AI) → màn việc gọn; Story / Bug / Epic → trang việc trong không gian.
 * Subtask → việc cha. Phạm vi Toàn công ty của người không là thành viên mọi space → trang chỉ xem (OGS-141).
 */
export function myEntryDetailHref(entry: MyWorkEntry, readOnlyOpen: boolean): string {
  return readOnlyOpen
    ? allWorkItemHref(entry.workItemId)
    : workItemOpenHref({
        spaceId: entry.space.id,
        workItemId: entry.workItemId,
        typeName: entry.kind === "item" ? (entry.type?.name ?? null) : undefined,
        spaceKey: entry.space.key,
      });
}

export function MyTaskQuickSheet<E extends QuickSheetEntry>({
  entry,
  mobile,
  subtitle,
  detailHref,
  onClose,
  onSaved,
  onArchive,
  onDelete,
}: {
  entry: E;
  mobile: boolean;
  /** Dòng nhỏ dưới tên việc (Việc của tôi: Không gian; danh sách khác: mã việc / PIC…). */
  subtitle?: ReactNode;
  /** Nút "Mở chi tiết". */
  detailHref: string;
  onClose: () => void;
  onSaved: (entry: E, saved: QuickSheetSaved) => void;
  /** OGS-270: Lưu trữ (true) / Bỏ lưu trữ (false) — riêng người xem. Thiếu = không có nút. */
  onArchive?: (entry: E, archived: boolean) => void;
  /** OGS-270: bấm Xoá (chỉ khi entry.canDelete) → màn cha mở hộp xác nhận. */
  onDelete?: (entry: E) => void;
}) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const tSwipe = useTranslations("components.myTasks.myTaskSwipe");
  const tWaiting = useTranslations("components.workWaiting");
  const router = useRouter();
  const ids = { status: useId(), priority: useId(), date: useId(), time: useId(), reason: useId() };
  const isSubtask = entry.kind === "subtask";
  const initialDue: DueValue = {
    date: entry.deadline && !entry.deadlineFromParent ? entry.deadline : "",
    time: entry.deadline && !entry.deadlineFromParent && !isSubtask ? (entry.deadlineTime ?? "") : "",
  };
  const [status, setStatus] = useState<WorkItemStatus>(entry.status);
  const [priority, setPriority] = useState<PlanPriority | "">(planPriorityOf(entry.priority) ?? "");
  const [due, setDue] = useState<DueValue>(initialDue);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "postpone" | "received" | null>(null);
  // OGS-311: "Đang chờ" — chỉ việc (không việc con) của danh sách có tải trạng thái chờ (`waiting` khác undefined).
  const showWaiting = entry.kind === "item" && entry.waiting !== undefined;
  const initialWaiting = waitingFormOf(entry.waiting);
  const [waitingForm, setWaitingForm] = useState<WaitingFormValue>(initialWaiting);
  const waitingChanged = showWaiting && !sameWaitingForm(waitingForm, initialWaiting);

  // Việc theo luồng Trình (có Người duyệt / HR & FIN — nút Hoàn thành ở chế độ "submit"): bỏ "Chờ duyệt" như ô trạng thái ở chi tiết việc
  // (Trình phải qua hộp có kết quả — OGS-153 / OGS-172). Chờ duyệt → Hoàn thành: máy chủ khoá (chỉ CEO / Admin).
  const reviewFlow = useCompleteMode({ kind: entry.kind, id: entry.id }) === "submit";
  const statuses = reviewStatusOptions(
    ((isSubtask ? SUBTASK_STATUSES : WORK_ITEM_STATUSES) as readonly WorkItemStatus[]).map((value) => ({ value })),
    { reviewFlow, status: entry.status },
  ).map((o) => o.value);
  const statusOptions = statuses.map((s) => ({
    value: s,
    label: t(STATUS_KEY[s]),
    leading: <span aria-hidden className={cn("h-2 w-2 rounded-full", STATUS_DOT[s])} />,
  }));
  const priorityOptions = PLAN_PRIORITIES.map((p) => ({ value: p, label: t(PRIORITY_KEY[p]) }));
  const needReason = status === "BLOCKED" && entry.status !== "BLOCKED";

  const save = async () => {
    if (busy) return;
    setError(null);
    const patch: Record<string, unknown> = {};
    if (status !== entry.status) {
      patch.status = status;
      if (status === "BLOCKED") {
        if (!reason.trim()) return setReasonError(t("nhapLyDoTamHoan"));
        patch.blockedReason = reason.trim();
      }
    }
    if (priority && PLAN_PRIORITY_VALUE[priority] !== entry.priority) patch.priority = PLAN_PRIORITY_VALUE[priority];
    const normalized = due.date ? due : { date: "", time: "" };
    if (!sameDue(normalized, initialDue)) {
      if (isSubtask) patch.deadline = normalized.date || null;
      else {
        const duePatch = duePatchOf(normalized);
        if (!duePatch) return setError(t("ngayKhongHopLe"));
        Object.assign(patch, duePatch);
      }
    }
    if (waitingChanged && waitingFormInvalid(waitingForm)) return;
    if (Object.keys(patch).length === 0 && !waitingChanged) {
      onClose();
      return;
    }
    setBusy("save");
    try {
      let parentReadyToClose: ParentCloseOffer | null = null;
      if (Object.keys(patch).length > 0) {
        if (isSubtask) parentReadyToClose = (await updateSubItem(entry.id, patch)).parentReadyToClose;
        else await updateWorkItem(entry.id, patch);
      }
      if (waitingChanged) await setWorkItemWaiting(entry.id, waitingPayload(waitingForm));
      toast.success(t("daLuu"));
      onSaved(entry, { status: patch.status as WorkItemStatus | undefined });
      onClose();
      offerParentClose(parentReadyToClose); // OGS-239: việc con cuối cùng vừa xong → hỏi "Đóng luôn việc cha?".
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaLuuDuoc")));
      setBusy(null);
    }
  };

  /** OGS-311: "Đã nhận" — xoá cả 3 ô "Đang chờ" ngay (lịch sử vẫn giữ). */
  const received = async () => {
    if (busy) return;
    setError(null);
    setBusy("received");
    try {
      await clearWorkItemWaiting(entry.id);
      toast.success(tWaiting("daNhanXong"));
      onSaved(entry, {});
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, tWaiting("chuaLuuDuoc")));
      setBusy(null);
    }
  };

  const postpone = async () => {
    if (busy) return;
    setError(null);
    setBusy("postpone");
    try {
      const next = await postponeMyTask({ kind: entry.kind, id: entry.id });
      toast.success(t("daDoiSang", { date: ddmm(next.deadline) }));
      onSaved(entry, {});
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaDoiDuoc")));
      setBusy(null);
    }
  };

  return (
    <QuickSheetShell
      mobile={mobile}
      busy={busy !== null}
      onClose={onClose}
      dataAttr="data-task-quick-sheet"
      title={entry.title}
      subtitle={subtitle}
      footer={
        <div className={cn("gap-2", mobile ? "grid grid-cols-2" : "flex flex-wrap items-center")}>
          <button type="button" onClick={() => void save()} disabled={busy !== null} className={cn(QUICK_PRIMARY, mobile && "col-span-2")} data-quick-save>
            {busy === "save" && <LoaderCircle size={14} aria-hidden className="animate-spin" />}
            {t("luu")}
          </button>
          <button type="button" onClick={() => void postpone()} disabled={busy !== null} className={cn(QUICK_SECONDARY, mobile && "col-span-2")} data-quick-postpone>
            {busy === "postpone" ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : <CalendarArrowUp size={14} aria-hidden />}
            {t("doiSangNgayMai")}
          </button>
          <button type="button" onClick={() => router.push(detailHref)} disabled={busy !== null} className={QUICK_SECONDARY} data-quick-open>
            <ExternalLink size={14} aria-hidden />
            {t("moChiTiet")}
          </button>
          <button type="button" onClick={onClose} disabled={busy !== null} className={cn(QUICK_SECONDARY, !mobile && "ml-auto")}>
            {t("dong")}
          </button>
          {(onArchive || (onDelete && entry.canDelete)) && (
            <div className={cn("flex gap-2 border-t border-slate-100 pt-2", mobile ? "col-span-2" : "w-full")} data-quick-archive-row>
              {onArchive && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onArchive(entry, !entry.archived);
                  }}
                  disabled={busy !== null}
                  className={cn(QUICK_SECONDARY, "flex-1")}
                  data-quick-archive={entry.archived ? "unarchive" : "archive"}
                >
                  {entry.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                  {entry.archived ? tSwipe("boLuuTru") : tSwipe("luuTru")}
                </button>
              )}
              {onDelete && entry.canDelete && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDelete(entry);
                  }}
                  disabled={busy !== null}
                  className={cn(QUICK_SECONDARY, "flex-1 border-red-200 text-red-700 hover:bg-red-50")}
                  data-quick-delete
                >
                  <Trash2 size={14} aria-hidden />
                  {tSwipe("xoa")}
                </button>
              )}
            </div>
          )}
        </div>
      }
    >
      <div>
        <span id={ids.status} className={QUICK_LABEL}>
          {t("trangThai")}
        </span>
        <CustomSelect
          aria-labelledby={ids.status}
          value={status}
          onChange={(v) => {
            setStatus(v as WorkItemStatus);
            setReasonError(null);
          }}
          options={statusOptions}
          disabled={busy !== null}
        />
      </div>
      {needReason && (
        <div>
          <label htmlFor={ids.reason} className={QUICK_LABEL}>
            {t("lyDoTamHoan")} <span className="text-red-600">*</span>
          </label>
          <textarea
            id={ids.reason}
            value={reason}
            maxLength={BLOCKED_REASON_MAX}
            rows={2}
            onChange={(e) => {
              setReason(e.target.value);
              setReasonError(null);
            }}
            aria-invalid={reasonError ? true : undefined}
            className={cn(QUICK_INPUT, "h-auto py-2")}
          />
          {reasonError && (
            <p role="alert" className="mt-1 text-[12px] text-red-600">
              {reasonError}
            </p>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
        <div className="min-w-0">
          <span id={ids.priority} className={QUICK_LABEL}>
            {t("uuTien")}
          </span>
          <CustomSelect
            aria-labelledby={ids.priority}
            value={priority}
            onChange={(v) => setPriority(v as PlanPriority)}
            options={priorityOptions}
            placeholder={t("uuTienKhac")}
            disabled={busy !== null}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={ids.date} className={QUICK_LABEL}>
            {t("ngay")}
          </label>
          <div className="flex min-w-0 gap-1.5">
            <input
              id={ids.date}
              type="date"
              value={due.date}
              disabled={busy !== null}
              onChange={(e) => setDue((d) => ({ date: e.target.value, time: e.target.value ? d.time : "" }))}
              className={cn(QUICK_INPUT, "flex-1 px-2")}
            />
            {!isSubtask && (
              <input
                id={ids.time}
                type="time"
                value={due.time}
                aria-label={t("gio")}
                title={t("deTrongGio")}
                disabled={busy !== null || !due.date}
                onChange={(e) => setDue((d) => ({ ...d, time: e.target.value }))}
                className={cn(QUICK_INPUT, "w-[96px] shrink-0 px-2")}
              />
            )}
          </div>
          {entry.deadlineFromParent && !due.date && <p className="mt-1 text-[12px] text-slate-500">{t("dangTheoHanViecCha")}</p>}
        </div>
      </div>
      {showWaiting && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3" data-quick-waiting>
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold text-slate-700">{tWaiting("tieuDe")}</span>
            {hasWaiting(entry.waiting) && (
              <button
                type="button"
                onClick={() => void received()}
                disabled={busy !== null}
                className={cn(QUICK_SECONDARY, "ml-auto h-9 border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 min-[901px]:h-8")}
                data-quick-waiting-received
              >
                {busy === "received" ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : <CheckCheck size={14} aria-hidden />}
                {tWaiting("daNhan")}
              </button>
            )}
          </div>
          <WaitingFields value={waitingForm} onChange={setWaitingForm} disabled={busy !== null} compact />
        </div>
      )}
      <p className="text-[12px] text-slate-500" data-quick-note>
        {t("chuThich")}
      </p>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
          {error}
        </p>
      )}
    </QuickSheetShell>
  );
}
