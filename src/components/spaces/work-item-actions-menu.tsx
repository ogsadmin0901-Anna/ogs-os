"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Link2, MoreHorizontal, Trash2, Undo2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { deleteWorkItemWithRelations, getWorkItemDeleteInfo, type WorkItemDeleteInfo } from "@/actions/work-item-delete";
import { getIntakeDecisionInfo } from "@/actions/work-item-intake";
import { type IntakeAction, type IntakeDecisionInfo, type WorkItemIntake } from "@/lib/intake";
import { sendWorkItemBackToDiscovery } from "@/components/spaces/intake/work-item-intake-bar";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

/*
 * "•••" (More actions) kiểu Jira cho work item: Sao chép liên kết · Đưa về Discovery · ─── · Xoá (đỏ, cuối menu).
 * Dùng ở header issue view (panel + trang chi tiết), dòng backlog (nút ••• + chuột phải), menu epic trên timeline.
 * Quyền xoá do SERVER quyết (getWorkItemDeleteInfo) → mục "Xoá" bị khoá kèm lý do khi không có quyền.
 * "Đưa về Discovery" (getIntakeDecisionInfo): chỉ hiện cho item đã quyết định làm thuộc loại / space có Discovery;
 * bị khoá kèm lý do khi đã vào sprint / gắn version / bắt đầu / có lịch Calendar / Bug liên kết.
 */

const MENU_WIDTH = 216;
const VIEWPORT_GAP = 8;

export type { WorkItemDeleteInfo };

function deleteTitle(t: Translate, info: WorkItemDeleteInfo): string {
  return t("xoa", { value: info.key ?? `"${info.title}"` });
}

function deleteDescription(t: Translate, info: WorkItemDeleteInfo): string {
  const name = info.key ?? t("mucNay");
  if (info.isEpic) {
    const children = info.childCount > 0 ? `${info.childCount} work item con` : t("cacWorkItemConNeu");
    const po = info.poChildCount > 0 ? ` ${t("leaveProjectNote")}` : "";
    return t("epicSeBiXoaVinh", { name, children, po });
  }
  const subtasks = info.subtaskCount > 0
    ? t("subtaskCuaNoCungBi", { subtaskCount: info.subtaskCount })
    : t("subtaskCuaNoNeuCo");
  const children = info.childCount > 0 ? t("workItemConKhongBi", { childCount: info.childCount }) : "";
  return t("seBiXoaVinhVien", { name, subtasks, children });
}

/**
 * Hộp xác nhận + gọi xoá. `request(info)` mở hộp; `dialog` render ở đâu cũng được (portal).
 * `onFailed` (tuỳ chọn): xoá lỗi (mất quyền / việc đã bị xoá ở chỗ khác) — sau khi đã báo lỗi, vd tải lại danh sách (Daily — OGS-20).
 */
export function useWorkItemDeleteDialog(onDeleted: (info: WorkItemDeleteInfo) => void, onFailed?: () => void) {
  const t = useTranslations("components.spaces.workItemActionsMenu");
  const [target, setTarget] = useState<WorkItemDeleteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const cancel = useCallback(() => { if (!busyRef.current) setTarget(null); }, []);

  async function confirm() {
    if (!target || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await deleteWorkItemWithRelations(target.id);
      toast.success(t("daXoa", { value: target.key ?? target.title }));
      setTarget(null);
      onDeleted(target);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocVuiLong")));
      if (onFailed) {
        setTarget(null);
        onFailed();
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={!!target}
      title={target ? deleteTitle(t, target) : ""}
      description={target ? deleteDescription(t, target) : undefined}
      confirmLabel={t("xoa2")}
      cancelLabel={t("huy")}
      busy={busy}
      busyLabel={t("dangXoa")}
      variant="danger"
      onConfirm={confirm}
      onCancel={cancel}
    />
  );
  return { request: setTarget, dialog };
}

/**
 * Sao chép liên kết việc (/spaces/{space}/work-items/{id}) + toast thành công / lỗi (trình duyệt chặn clipboard).
 * Dùng chung cho mục "Sao chép liên kết" trong menu "•••" và nút sao chép cạnh mã việc (OGS-324).
 * `t` = useTranslations("components.spaces.workItemActionsMenu").
 */
export async function copyWorkItemLink(t: Translate, spaceId: string, workItemId: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(`${window.location.origin}/spaces/${spaceId}/work-items/${workItemId}`);
    toast.success(t("daSaoChepLienKet"));
    return true;
  } catch {
    toast.error(t("khongSaoChepDuocLien"));
    return false;
  }
}

/** Nút biểu tượng "Sao chép liên kết" cạnh chip mã việc ở đầu màn chi tiết việc (OGS-324). Không co lại trong hàng chip cuộn ngang. */
export function WorkItemCopyLinkButton({ workItemId, spaceId, className }: { workItemId: string; spaceId: string; className?: string }) {
  const t = useTranslations("components.spaces.workItemActionsMenu");
  const label = t("saoChepLienKet");
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => { e.stopPropagation(); void copyWorkItemLink(t, spaceId, workItemId); }}
      className={className ?? "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 max-md:h-8 max-md:w-8"}
    >
      <Link2 size={15} strokeWidth={2} />
    </button>
  );
}

const ITEM_CLASS = "flex w-full items-center gap-2 px-3 py-1.5 text-left outline-none transition-colors";

/** Mục "Xoá" (đỏ, cuối menu, có vạch ngăn). Tự hỏi server quyền + số subtask/item con khi mount. */
export function WorkItemDeleteMenuItem({ workItemId, onPick, size = "md" }: {
  workItemId: string;
  onPick: (info: WorkItemDeleteInfo) => void;
  /** "sm" = cỡ chữ 12px cho menu nhỏ có sẵn (vd menu epic trên timeline). */
  size?: "sm" | "md";
}) {
  const t = useTranslations("components.spaces.workItemActionsMenu");
  const [info, setInfo] = useState<WorkItemDeleteInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getWorkItemDeleteInfo(workItemId)
      .then((r) => { if (alive) setInfo(r); })
      .catch((err) => { if (alive) setError(actionErrorMessage(err, t("khongKiemTraDuocQuyen"))); });
    return () => { alive = false; };
  }, [t, workItemId]);

  const reason = error ?? (info && !info.canDelete ? info.deniedReason : null);
  const enabled = !!info?.canDelete;
  return (
    <>
      <div role="separator" className="my-1 h-px bg-slate-100" />
      <button
        type="button"
        role="menuitem"
        aria-disabled={!enabled}
        data-menu-item
        title={reason ?? undefined}
        onClick={() => { if (enabled && info) onPick(info); }}
        className={`${ITEM_CLASS} ${size === "sm" ? "text-[12px]" : "text-[13px]"} ${enabled
          ? "text-red-600 hover:bg-red-50 focus-visible:bg-red-50"
          : "cursor-not-allowed text-slate-400"}`}
      >
        <Trash2 size={14} strokeWidth={2} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{t("xoa2")}</span>
          {!info && !error && <span className="block text-[11px] text-slate-400">{t("dangKiemTraQuyen")}</span>}
          {reason && <span className="block text-[11px] leading-snug text-slate-400">{reason}</span>}
        </span>
      </button>
    </>
  );
}

/**
 * Mục "Đưa về Discovery" (ACCEPTED → PROPOSED). Tự hỏi server khi mount; item không áp dụng (Epic, Bug, Deal, space
 * không có Discovery, item chưa quyết định làm) → không hiện gì. Bị chặn → hiện mờ kèm lý do.
 */
function WorkItemSendBackMenuItem({ workItemId, onPick }: {
  workItemId: string;
  onPick: (info: IntakeDecisionInfo) => void;
}) {
  const tlIntakeDecision = useTranslations("common.intake.decision");
  const t = useTranslations("components.spaces.workItemActionsMenu");
  const [info, setInfo] = useState<IntakeDecisionInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getIntakeDecisionInfo(workItemId)
      .then((r) => { if (alive) setInfo(r); })
      .catch((err) => { if (alive) setError(actionErrorMessage(err, t("khongKiemTraDuocDiscovery"))); });
    return () => { alive = false; };
  }, [t, workItemId]);

  const action: IntakeAction | undefined = info?.actions.find((a) => a.decision === "SEND_BACK");
  // Chưa tải xong → chưa hiện (đa số item không áp dụng: tránh nháy). Lỗi tải chỉ hiện khi không biết gì hơn.
  if (!action && !error) return null;
  const enabled = !!action?.enabled;
  const reason = error ?? action?.reason ?? null;
  return (
    <button
      type="button"
      role="menuitem"
      aria-disabled={!enabled}
      data-menu-item
      title={reason ?? undefined}
      onClick={() => { if (enabled && info) onPick(info); }}
      className={`${ITEM_CLASS} text-[13px] ${enabled
        ? "text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50"
        : "cursor-not-allowed text-slate-400"}`}
    >
      <Undo2 size={14} strokeWidth={2} className={`shrink-0 ${enabled ? "text-violet-500" : ""}`} />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{tlIntakeDecision("SEND_BACK")}</span>
        {reason && <span className="block text-[11px] leading-snug text-slate-500">{reason}</span>}
      </span>
    </button>
  );
}

interface Point { x: number; y: number }

interface WorkItemActionsMenuProps {
  workItemId: string;
  spaceId: string;
  /** Sau khi xoá xong (đã toast). Parent đóng panel / refresh / điều hướng. */
  onDeleted: (info: WorkItemDeleteInfo) => void;
  /** Sau khi "Đưa về Discovery" thành công (đã toast). Không truyền → router.refresh(). */
  onIntakeChanged?: (next: WorkItemIntake) => void;
  /** Mở menu tại điểm chuột (chuột phải trên dòng backlog). */
  contextPoint?: Point | null;
  onContextClose?: () => void;
  triggerClassName?: string;
  label?: string;
}

export function WorkItemActionsMenu({
  workItemId, spaceId, onDeleted, onIntakeChanged, contextPoint = null, onContextClose, triggerClassName, label: labelProp,
}: WorkItemActionsMenuProps) {
  const tWorkItemIntakeBar = useTranslations("components.spaces.intake.workItemIntakeBar");
  const t = useTranslations("components.spaces.workItemActionsMenu");
  const label = labelProp ?? t("thaoTacKhac");
  const router = useRouter();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [buttonOpen, setButtonOpen] = useState(false);
  const { request, dialog } = useWorkItemDeleteDialog(onDeleted);
  const open = buttonOpen || !!contextPoint;

  const close = useCallback((restoreFocus: boolean) => {
    setButtonOpen(false);
    onContextClose?.();
    if (restoreFocus) triggerRef.current?.focus();
  }, [onContextClose]);

  const sendingBackRef = useRef(false);
  async function sendBack(info: IntakeDecisionInfo) {
    close(false);
    if (sendingBackRef.current) return;
    sendingBackRef.current = true;
    try {
      const ok = await sendWorkItemBackToDiscovery(tWorkItemIntakeBar, workItemId, info.key ?? t("mucNay2"));
      if (!ok) return;
      if (onIntakeChanged) onIntakeChanged("PROPOSED");
      else router.refresh();
    } finally {
      sendingBackRef.current = false;
    }
  }

  async function copyLink() {
    close(false);
    await copyWorkItemLink(t, spaceId, workItemId);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); onContextClose?.(); setButtonOpen((v) => !v); }}
        className={triggerClassName ?? "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-expanded:bg-slate-100 aria-expanded:text-slate-800"}
      >
        <MoreHorizontal size={16} strokeWidth={2} />
      </button>
      {open && (
        <MenuPopover anchorRef={triggerRef} point={contextPoint} label={label} onClose={close}>
          <button type="button" role="menuitem" data-menu-item onClick={copyLink}
            className={`${ITEM_CLASS} text-[13px] text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50`}>
            <Link2 size={14} strokeWidth={2} className="shrink-0 text-slate-400" />
            {t("saoChepLienKet")}
          </button>
          <WorkItemSendBackMenuItem workItemId={workItemId} onPick={sendBack} />
          <WorkItemDeleteMenuItem workItemId={workItemId} onPick={(info) => { close(false); request(info); }} />
        </MenuPopover>
      )}
      {/* Hộp xác nhận là portal nhưng sự kiện React vẫn nổi bọt lên dòng chứa menu → chặn tại đây. */}
      <span className="contents" onClick={stopReactBubble} onContextMenu={stopReactBubble} onDragStart={stopReactBubble}>
        {dialog}
      </span>
    </>
  );
}

function stopReactBubble(e: React.SyntheticEvent) {
  e.stopPropagation();
}

/** Popover menu render qua portal (không bị overflow của bảng/panel cắt), định vị theo nút hoặc điểm chuột. */
function MenuPopover({ anchorRef, point, label, onClose, children }: {
  anchorRef: React.RefObject<HTMLElement | null>;
  point: Point | null;
  label: string;
  onClose: (restoreFocus: boolean) => void;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const height = menu?.offsetHeight ?? 0;
    const maxLeft = window.innerWidth - MENU_WIDTH - VIEWPORT_GAP;
    let top: number;
    let left: number;
    if (point) {
      top = point.y;
      left = point.x;
    } else {
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      top = rect.bottom + 4;
      left = rect.right - MENU_WIDTH;
      if (top + height > window.innerHeight - VIEWPORT_GAP) top = Math.max(VIEWPORT_GAP, rect.top - height - 4);
    }
    if (top + height > window.innerHeight - VIEWPORT_GAP) top = Math.max(VIEWPORT_GAP, window.innerHeight - height - VIEWPORT_GAP);
    setPos({ top, left: Math.min(Math.max(VIEWPORT_GAP, left), maxLeft) });
  }, [anchorRef, point]);

  // Focus mục đầu tiên khi mở (bàn phím dùng được ngay).
  useEffect(() => {
    if (!pos) return;
    menuRef.current?.querySelector<HTMLElement>("[data-menu-item]")?.focus();
  }, [pos]);

  useEffect(() => {
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose(false);
    }
    // Capture trên window → chạy trước Esc của side-panel (document) và chặn nó: Esc chỉ đóng menu.
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(true); return; }
      if (e.key === "Tab") { onClose(false); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
      items[next].focus();
    }
    function onScroll(e: Event) {
      if (menuRef.current?.contains(e.target as Node)) return;
      onClose(false);
    }
    const onResize = () => onClose(false);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [anchorRef, onClose]);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      // Portal vẫn nổi bọt sự kiện React lên dòng chứa nút → chặn để không mở lại menu / kích hoạt dòng.
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: MENU_WIDTH }}
      className="fixed z-[55] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.18),0_2px_6px_-2px_rgba(15,23,42,0.08)]"
    >
      {children}
    </div>,
    document.body,
  );
}

// Dùng lại cho menu "•••" của subtask (subtask-actions-menu.tsx).
export { ITEM_CLASS as MENU_ITEM_CLASS, MenuPopover, stopReactBubble };
