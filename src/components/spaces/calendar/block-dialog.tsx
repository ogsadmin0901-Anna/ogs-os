"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Copy, LoaderCircle, Pencil, Trash2, Video } from "lucide-react";
import { toast } from "sonner";
import type { WorkItemStatus } from "@prisma/client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatBlockRange, formatDuration } from "@/lib/calendar-time";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { CalendarContext, CalendarPerson, CalendarTaskRef, TimeBlockItem } from "@/lib/time-block-types";
import { eventColor, personColor } from "./calendar-colors";
import { placeBlock, workItemHref } from "./calendar-constants";
import { BTN_DANGER_GHOST, BTN_PRIMARY, BTN_SECONDARY, CalendarModal, ModalBody, ModalFooter } from "./calendar-modal";
import { CalendarTypeIcon } from "./calendar-type-icon";
import type { DraftRange } from "./draft-store";
import { BlockForm, type BlockFormValues } from "./block-form";
import { CalendarDiscussion } from "./calendar-discussion";
import { MeetingMinutesSection } from "./meeting-minutes-section";
import { TaskDetailContent, type TaskScheduleHandlers } from "./task-detail-content";
import { TaskQuickProgress } from "./task-quick-progress";
import type { TaskProgressUpdate, TaskStatusChange } from "./use-task-detail";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";
import { useAppLocale } from "@/components/i18n/use-format";

export type CalendarDialogState =
  | { kind: "details"; blockId: string }
  | { kind: "form"; blockId: string | null; initial: BlockFormValues }
  /** Chi tiết 1 việc (tiến độ, checklist, thời gian). blockId = mở từ popup khối đó (có nút quay lại). */
  | { kind: "task"; blockId: string | null; task: CalendarTaskRef; title: string };

/** Việc gắn với khối để mở chi tiết: subtask ưu tiên, không thì work item. */
export function blockTaskRef(block: TimeBlockItem): { ref: CalendarTaskRef; title: string } | null {
  if (block.subtask) return { ref: { kind: "subtask", id: block.subtask.id }, title: block.subtask.title };
  return block.workItem ? { ref: { kind: "item", id: block.workItem.id }, title: block.workItem.title } : null;
}

const STATUS_BADGE = (t: Translate): Record<WorkItemStatus, { label: string; className: string }> => ({
  TODO: { label: t("toDo"), className: "border-slate-200 bg-slate-100 text-slate-700" },
  IN_PROGRESS: { label: t("inProgress"), className: "border-blue-200 bg-blue-50 text-blue-700" },
  DONE: { label: t("done"), className: "border-green-200 bg-green-50 text-green-700" },
  IN_REVIEW: { label: t("choDuyet"), className: "border-violet-200 bg-violet-50 text-violet-700" },
  BLOCKED: { label: t("biChan"), className: "border-red-200 bg-red-50 text-red-700" },
  CANCELLED: { label: t("huy"), className: "border-slate-200 bg-slate-50 text-slate-500" },
});

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1.5">
      <dt className="w-24 shrink-0 pt-0.5 text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 text-[13px] text-slate-700">{children}</dd>
    </div>
  );
}

function StatusBadge({ status }: { status: WorkItemStatus }) {
  const t = useTranslations("components.spaces.calendar.blockDialog");
  return (
    <span className={`rounded-full border px-1.5 text-[10px] font-semibold uppercase leading-4 tracking-wide ${STATUS_BADGE(t)[status].className}`}>
      {STATUS_BADGE(t)[status].label}
    </span>
  );
}

const LINK_CLASS =
  "inline-flex min-w-0 items-center gap-1.5 rounded text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

/** Subtask ưu tiên: tên subtask là tiêu đề popup. */
function blockHeadline(block: TimeBlockItem): string {
  return block.subtask?.title ?? block.title;
}

function blockSubtitle(block: TimeBlockItem, locale: AppLocale): string {
  const { startMin, endMin } = placeBlock(block);
  return `${formatBlockRange(new Date(block.startAt), new Date(block.endAt), locale)} · ${formatDuration(endMin - startMin)}`;
}

interface BlockDetailsProps {
  block: TimeBlockItem;
  /** Người xem — để biết mình là người được mời (chỉ xem). */
  meId: string;
  onEdit: () => void;
  onClose: () => void;
  onDelete: () => Promise<boolean>;
  onOpenTask: (ref: CalendarTaskRef, title: string) => void;
  /** Đổi trạng thái / checklist ngay trong popup → panel + lưới cập nhật. */
  onTaskChanged: (change: TaskStatusChange) => void;
  onTaskProgress: (updates: TaskProgressUpdate[]) => void;
}

/** Avatar + tên — bấm mở thẻ hồ sơ của người đó. */
function PersonChip({ person }: { person: { id: string; name: string; avatarUrl?: string | null } }) {
  return (
    <UserCardTrigger userId={person.id} name={person.name} className="max-w-full gap-2">
      <span aria-hidden className="inline-flex shrink-0">
        <UserAvatar
          name={person.name}
          avatarUrl={person.avatarUrl}
          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold ${personColor(person.id).fill}`}
        />
      </span>
      <span className="truncate hover:underline">{person.name}</span>
    </UserCardTrigger>
  );
}

/** Nút vào Google Meet + chép link (gửi cho người ngoài QMS). */
function MeetLink({ url }: { url: string }) {
  const t = useTranslations("components.spaces.calendar.blockDialog");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("daChepLinkMeet"));
    } catch {
      toast.error(t("khongChepDuocGiuChuot"));
    }
  };
  return (
    <span className="flex flex-wrap items-center gap-2">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-2"
      >
        <Video size={14} aria-hidden />
        {t("thamGiaGoogleMeet")}
      </a>
      <button
        type="button"
        onClick={copy}
        aria-label={t("chepLinkGoogleMeet")}
        title={url}
        className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <Copy size={13} aria-hidden />
        {t("chepLink")}
      </button>
    </span>
  );
}

function BlockDetails({ block, meId, onEdit, onClose, onDelete, onOpenTask, onTaskChanged, onTaskProgress }: BlockDetailsProps) {
  const tlCalendarEventColor = useTranslations("common.calendarEventColor");
  const t = useTranslations("components.spaces.calendar.blockDialog");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const item = block.workItem;
  const itemHref = item ? workItemHref(item.spaceId, item.id) : null;
  const chosenColor = block.color ? { ...eventColor(block.color), label: tlCalendarEventColor(block.color) } : null;
  const invited = block.user.id !== meId && block.attendees.some((person) => person.id === meId);
  const subtask = block.subtask ?? null;
  const linked = blockTaskRef(block);

  const confirmDelete = async () => {
    setConfirming(false);
    setDeleting(true);
    const ok = await onDelete();
    if (!ok) setDeleting(false);
  };

  return (
    <>
      <ModalBody>
        <dl className="divide-y divide-slate-100">
          {block.meetUrl && (
            <DetailRow label={t("hopOnline")}>
              <MeetLink url={block.meetUrl} />
            </DetailRow>
          )}
          <DetailRow label={t("lichCua")}>
            <PersonChip person={block.user} />
          </DetailRow>
          {block.attendees.length > 0 && (
            <DetailRow label={t("thamGia")}>
              <ul aria-label={t("nguoiThamGia")} className="space-y-1.5">
                {block.attendees.map((person) => (
                  <li key={person.id}>
                    <PersonChip person={person} />
                  </li>
                ))}
              </ul>
            </DetailRow>
          )}
          {chosenColor && (
            <DetailRow label={t("mau")}>
              <span className="flex items-center gap-2">
                <span aria-hidden className={`h-3.5 w-3.5 rounded-full ${chosenColor.dot}`} />
                {chosenColor.label}
              </span>
            </DetailRow>
          )}
          {subtask && (
            <DetailRow label={t("subtask")}>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="break-words font-medium text-slate-800">{subtask.title}</span>
                <StatusBadge status={subtask.status} />
              </span>
            </DetailRow>
          )}
          <DetailRow label={subtask ? t("viecCha") : t("congViec")}>
            {item ? (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {itemHref ? (
                  <Link href={itemHref} className={LINK_CLASS} title={item.key ? `${item.key} · ${item.title}` : item.title}>
                    <CalendarTypeIcon type={item.type} size={14} />
                    <span className="break-words">{item.title}</span>
                  </Link>
                ) : (
                  <span className="break-words">{item.title}</span>
                )}
                {!subtask && <StatusBadge status={item.status} />}
              </span>
            ) : (
              <span className="text-slate-500">{t("khongGanCongViec")}</span>
            )}
          </DetailRow>
          {block.product && (
            <DetailRow label={t("sanPham")}>
              <span data-block-product={block.product.id} className="font-medium text-slate-800">
                {block.product.name}
              </span>
            </DetailRow>
          )}
          {linked && (
            <DetailRow label={t("tienDo")}>
              <TaskQuickProgress task={linked.ref} onChanged={onTaskChanged} onProgress={onTaskProgress} onOpenFull={() => onOpenTask(linked.ref, linked.title)} />
            </DetailRow>
          )}
          {subtask && block.title !== subtask.title && <DetailRow label={t("tieuDeKhoi")}>{block.title}</DetailRow>}
          {block.createdBy.id !== block.user.id && (
            <DetailRow label={t("nguoiXep")}>
              <UserCardTrigger userId={block.createdBy.id} name={block.createdBy.name}>
                <span className="hover:underline">{block.createdBy.name}</span>
              </UserCardTrigger>
            </DetailRow>
          )}
          {/* Sự kiện riêng: mô tả của sự kiện = phần Mô tả bên dưới; gắn việc → Mô tả bên dưới là của việc. */}
          {linked && (
            <DetailRow label={t("moTaSuKien")}>
              {block.notes ? (
                <p className="whitespace-pre-wrap break-words leading-relaxed">{block.notes}</p>
              ) : (
                <span className="text-slate-500">{t("khongCoMoTa")}</span>
              )}
            </DetailRow>
          )}
        </dl>
        {/* Biên bản họp (OGS-165): ghi âm → chép lời → biên bản trong Bộ nhớ — chỉ sự kiện thuộc space. */}
        {block.spaceId && <MeetingMinutesSection key={`minutes-${block.id}`} block={block} />}
        {/* Mô tả + bình luận của việc gắn kèm (hoặc của chính sự kiện) — tự tải theo id khối. */}
        <CalendarDiscussion source={{ blockId: block.id }} />
      </ModalBody>
      <ModalFooter>
        {block.canEdit ? (
          <button type="button" onClick={() => setConfirming(true)} disabled={deleting} className={BTN_DANGER_GHOST}>
            {deleting ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : <Trash2 size={14} aria-hidden />}
            {t("xoa")}
          </button>
        ) : (
          <span className="text-[12px] text-slate-500">
            {invited ? t("banDuocMoiThamGia", { name: block.user.name }) : t("banChiCoQuyenXem")}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("dong")}
          </button>
          {block.canEdit && (
            <button type="button" onClick={onEdit} disabled={deleting} className={BTN_PRIMARY}>
              <Pencil size={14} aria-hidden />
              {t("sua")}
            </button>
          )}
        </div>
      </ModalFooter>
      <ConfirmDialog
        open={confirming}
        title={t("xoaSuKien")}
        description={t("seBiXoaKhoiLich", { title: block.title, value: block.user.id === meId ? t("ban") : block.user.name, value2: block.attendees.length > 0 ? t("vaNguoiThamGiaHo", { length: block.attendees.length }) : "" })}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy2")}
        variant="danger"
        onCancel={() => setConfirming(false)}
        onConfirm={confirmDelete}
      />
    </>
  );
}

interface BlockDialogProps {
  state: CalendarDialogState;
  /** Block đang xem / sửa (null khi tạo mới hoặc block không còn trên lưới). */
  block: TimeBlockItem | null;
  context: CalendarContext;
  /** Form tạo từ tab "Theo sản phẩm": các lịch xếp được → hiện ô "Lịch của". */
  ownerChoices?: CalendarPerson[];
  onClose: () => void;
  onEdit: (block: TimeBlockItem) => void;
  onDelete: (block: TimeBlockItem) => Promise<boolean>;
  onSubmit: (values: BlockFormValues, blockId: string | null) => Promise<boolean>;
  onRangeChange: (range: DraftRange | null) => void;
  /** Mở chi tiết việc (từ popup khối: `fromBlockId` để quay lại). */
  onOpenTask: (ref: CalendarTaskRef, title: string, fromBlockId: string | null) => void;
  /** Chi tiết việc đã tải → tiêu đề thật. */
  onTaskTitle: (title: string) => void;
  onTaskChanged: (change: TaskStatusChange) => void;
  /** Đã lưu trạng thái / % trong popup → % mới cho chip hạn chót / khối. */
  onTaskProgress: (updates: TaskProgressUpdate[]) => void;
  /** Đã đổi hạn (ngày + giờ — OGS-152) trong popup việc → tải lại tuần / danh sách. */
  onTaskDueChanged?: () => void;
  /** Quay lại popup chi tiết của 1 khối. */
  onShowBlock: (blockId: string) => void;
  /** Lịch tạo được khối → subtask trong popup việc kéo xuống lưới / Xếp lịch. */
  taskSchedule?: TaskScheduleHandlers;
}

/**
 * Popup của lịch: chi tiết ↔ form sửa dùng CHUNG 1 khung CalendarModal (cùng vị trí trong cây) →
 * chuyển chi tiết → sửa không đóng / mở lại khung, đóng popup trả focus về block đã bấm.
 */
export function BlockDialog({
  state,
  block,
  context,
  ownerChoices,
  onClose,
  onEdit,
  onDelete,
  onSubmit,
  onRangeChange,
  onOpenTask,
  onTaskTitle,
  onTaskChanged,
  onTaskProgress,
  onTaskDueChanged,
  onShowBlock,
  taskSchedule,
}: BlockDialogProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.blockDialog");
  const [dragging, setDragging] = useState(false);
  if (state.kind === "task") {
    const fromBlock = state.blockId;
    // Đang kéo subtask xuống lưới → popup ẩn, chuột xuyên qua; huỷ kéo → hiện lại (thả được → lưới đóng popup).
    const schedule: TaskScheduleHandlers | undefined = taskSchedule && {
      onSchedule: taskSchedule.onSchedule,
      onDrag: (task) => {
        setDragging(task !== null);
        taskSchedule.onDrag(task);
      },
    };
    return (
      <CalendarModal title={state.title} onClose={onClose} width="max-w-lg" passThrough={dragging}>
        <TaskDetailContent
          key={`task-${state.task.kind}-${state.task.id}`}
          task={state.task}
          onClose={onClose}
          onBack={fromBlock && block ? () => onShowBlock(fromBlock) : undefined}
          onTitle={onTaskTitle}
          onChanged={onTaskChanged}
          onProgress={onTaskProgress}
          onDueChanged={onTaskDueChanged}
          schedule={schedule}
        />
      </CalendarModal>
    );
  }
  if (state.kind === "details") {
    if (!block) return null;
    return (
      <CalendarModal title={blockHeadline(block)} subtitle={blockSubtitle(block, locale)} onClose={onClose} width="max-w-lg">
        <BlockDetails
          key={`details-${block.id}`}
          block={block}
          meId={context.me.id}
          onClose={onClose}
          onEdit={() => onEdit(block)}
          onDelete={() => onDelete(block)}
          onOpenTask={(ref, title) => onOpenTask(ref, title, block.id)}
          onTaskChanged={onTaskChanged}
          onTaskProgress={onTaskProgress}
        />
      </CalendarModal>
    );
  }

  const editing = state.blockId !== null;
  return (
    <CalendarModal title={editing ? t("suaSuKien") : t("taoSuKien")} onClose={onClose} width="max-w-lg">
      <BlockForm
        key={state.blockId ?? "create"}
        mode={editing ? "edit" : "create"}
        initial={state.initial}
        context={context}
        owners={ownerChoices}
        onCancel={onClose}
        onSubmit={(values) => onSubmit(values, state.blockId)}
        onRangeChange={editing ? undefined : onRangeChange}
      />
    </CalendarModal>
  );
}
