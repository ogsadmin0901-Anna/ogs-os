"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Link2, MoreHorizontal, Trash2 } from "lucide-react";
import { deleteSubItem } from "@/actions/work-items";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { MENU_ITEM_CLASS, MenuPopover, stopReactBubble } from "@/components/spaces/work-item-actions-menu";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

/*
 * Xoá subtask kiểu Jira: nút "•••" trên dòng bảng Subtasks (+ chuột phải) và ở đầu panel subtask.
 * Quyền do SERVER quyết (deleteSubItem → assertSubtaskAccess "delete" = quyền SỬA item cha, docs/AUTHZ.md).
 * Client không có cờ quyền rẻ cho item cha → mục "Xoá" luôn bật; server từ chối → toast câu lỗi, dòng giữ nguyên.
 */

export interface SubtaskDeleteTarget {
  id: string;
  /** Mã kiểu Jira (KEY-12) hoặc null khi subtask chưa có số. */
  key: string | null;
  title: string;
}

interface Point { x: number; y: number }

const DELETE_DESCRIPTION = (t: Translate) => (t("subtaskSeBiXoaVinh"));
const DELETE_FALLBACK_ERROR = (t: Translate) => (t("khongXoaDuocSubtaskVui"));
const ROW_TRIGGER_CLASS = "flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-expanded:bg-slate-200/70 aria-expanded:text-slate-800";
const HEADER_TRIGGER_CLASS = "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-expanded:bg-slate-100 aria-expanded:text-slate-800";

export function subtaskKey(spaceKey: string | null | undefined, taskNumber: number | null | undefined): string | null {
  return taskNumber && spaceKey ? `${spaceKey}-${taskNumber}` : null;
}

function targetLabel(target: SubtaskDeleteTarget): string {
  return target.key ?? `"${target.title}"`;
}

/**
 * Hộp xác nhận + gọi xoá. `request(target)` mở hộp; `dialog` là portal, đặt ở đâu cũng được.
 * Xoá xong: toast "Đã xoá KEY" → onDeleted(target) (bỏ dòng / đóng panel) → router.refresh() (chip "x/y" của backlog).
 * Lỗi: toast câu của server, hộp vẫn mở (thử lại / Huỷ), không gọi onDeleted.
 */
export function useSubtaskDeleteDialog(onDeleted: (target: SubtaskDeleteTarget) => void) {
  const t = useTranslations("components.spaces.subtaskActionsMenu");
  const router = useRouter();
  const [target, setTarget] = useState<SubtaskDeleteTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  const cancel = useCallback(() => { if (!busyRef.current) setTarget(null); }, []);

  async function confirm() {
    if (!target || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await deleteSubItem(target.id);
      toast.success(t("daXoa", { value: targetLabel(target) }));
      setTarget(null);
      onDeleted(target);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, DELETE_FALLBACK_ERROR(t)));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  // Hộp là portal nhưng sự kiện React vẫn nổi bọt lên cây chứa nó (dòng / panel) → chặn tại đây.
  const dialog = (
    <span className="contents" onClick={stopReactBubble} onContextMenu={stopReactBubble}>
      <ConfirmDialog
        open={!!target}
        title={target ? t("xoa", { value: targetLabel(target) }) : ""}
        description={DELETE_DESCRIPTION(t)}
        confirmLabel={t("xoa2")}
        cancelLabel={t("huy")}
        busy={busy}
        busyLabel={t("dangXoa")}
        variant="danger"
        onConfirm={confirm}
        onCancel={cancel}
      />
    </span>
  );
  return { request: setTarget, dialog };
}

interface SubtaskActionsMenuProps {
  /** "row" = nút nhỏ trên dòng bảng Subtasks (mục "Xoá subtask"); "header" = đầu panel subtask (mục "Xoá"). */
  variant: "row" | "header";
  label: string;
  /** Không truyền = người xem không có quyền xoá subtask ("Sửa work item") → ẩn mục Xoá. */
  onDelete?: () => void;
  /** Có → thêm "Sao chép liên kết" (trang work item cha — subtask không có trang riêng). Đường dẫn bắt đầu bằng "/". */
  copyLinkPath?: string;
  /** Mở menu tại điểm chuột (chuột phải trên dòng). Phải là object ổn định (lấy từ state). */
  contextPoint?: Point | null;
  onContextClose?: () => void;
}

export function SubtaskActionsMenu({ variant, label, onDelete, copyLinkPath, contextPoint = null, onContextClose }: SubtaskActionsMenuProps) {
  const t = useTranslations("components.spaces.subtaskActionsMenu");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [buttonOpen, setButtonOpen] = useState(false);
  const open = buttonOpen || !!contextPoint;
  const hasItems = !!onDelete || !!copyLinkPath;

  const close = useCallback((restoreFocus: boolean) => {
    setButtonOpen(false);
    onContextClose?.();
    if (restoreFocus) triggerRef.current?.focus();
  }, [onContextClose]);

  async function copyLink(path: string) {
    close(false);
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      toast.success(t("daSaoChepLienKet"));
    } catch {
      toast.error(t("khongSaoChepDuocLien"));
    }
  }

  // Không còn mục nào (không có quyền xoá, không có link) → không hiện nút "•••".
  if (!hasItems) return null;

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
        className={variant === "row" ? ROW_TRIGGER_CLASS : HEADER_TRIGGER_CLASS}
      >
        <MoreHorizontal size={variant === "row" ? 14 : 16} strokeWidth={2} />
      </button>
      {open && (
        <MenuPopover anchorRef={triggerRef} point={contextPoint} label={label} onClose={close}>
          {copyLinkPath && (
            <>
              <button type="button" role="menuitem" data-menu-item onClick={() => copyLink(copyLinkPath)}
                className={`${MENU_ITEM_CLASS} text-[13px] text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50`}>
                <Link2 size={14} strokeWidth={2} className="shrink-0 text-slate-400" />
                <span className="min-w-0 flex-1">
                  <span className="block">{t("saoChepLienKet")}</span>
                  <span className="block text-[11px] text-slate-400">{t("trangWorkItemCha")}</span>
                </span>
              </button>
              {onDelete && <div role="separator" className="my-1 h-px bg-slate-100" />}
            </>
          )}
          {onDelete && (
            <button type="button" role="menuitem" data-menu-item onClick={() => { close(false); onDelete(); }}
              className={`${MENU_ITEM_CLASS} text-[13px] font-medium text-red-600 hover:bg-red-50 focus-visible:bg-red-50`}>
              <Trash2 size={14} strokeWidth={2} className="shrink-0" />
              {variant === "row" ? t("xoaSubtask") : t("xoa2")}
            </button>
          )}
        </MenuPopover>
      )}
    </>
  );
}
