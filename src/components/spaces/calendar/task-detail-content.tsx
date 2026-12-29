"use client";

import { useEffect, useId, useRef } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, LoaderCircle, RotateCw } from "lucide-react";
import { formatDayMonth } from "@/lib/calendar-time";
import { taskTimeMetrics } from "@/lib/calendar-task-metrics";
import type { CalendarTask, CalendarTaskDetail, CalendarTaskRef } from "@/lib/time-block-types";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { checklistAsTask, setTaskDragData, workItemHref } from "./calendar-constants";
import { useNowMinute } from "./calendar-hooks";
import { BTN_OUTLINE, BTN_SECONDARY, ModalBody, ModalFooter } from "./calendar-modal";
import { CalendarItemIcon } from "./calendar-type-icon";
import { CalendarDiscussion } from "./calendar-discussion";
import { TaskColorField, useTaskColors } from "./calendar-task-colors";
import { Checklist, EventList, Section, StatusControl, TimeStats, checklistAside } from "./task-detail-sections";
import { useTaskDetail, type TaskProgressUpdate, type TaskStatusChange } from "./use-task-detail";
import { WeekProgressControl } from "@/components/calendar/work-week/week-progress-control";
import { detailProgress } from "./task-quick-progress";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import { TaskDueField } from "@/components/spaces/task-fields/task-due-field";
import { withDueTime } from "@/lib/work-item-deadline-model";
import type { CompleteTaskChange, CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskDetailReview } from "@/components/task-review/task-detail-review";
import { TaskBatchProgress } from "@/components/task-batch/task-batch-progress";

// Nội dung popup chi tiết 1 việc trên Calendar (nằm trong khung CalendarModal của BlockDialog): mã + loại + việc cha,
// TIẾN ĐỘ (trạng thái + checklist = subtask, tick được), THỜI GIAN (Ước lượng · Đã làm · Còn lại · Sắp tới — tính từ
// các khối trên lịch), các khối đã xếp. Không sửa được (việc của người khác, thiếu "Sửa việc của người khác") → chỉ
// xem, kèm lý do.

interface TaskDetailContentProps {
  task: CalendarTaskRef;
  onClose: () => void;
  /** Mở từ popup 1 khối → nút "Quay lại khối". */
  onBack?: () => void;
  /** Tiêu đề thật sau khi tải (popup đang hiện tên tạm của dòng / khối). */
  onTitle: (title: string) => void;
  /** Đã đổi trạng thái / checklist → panel + lưới cập nhật. */
  onChanged: (change: TaskStatusChange) => void;
  /** Đã lưu trạng thái / % → % mới cho chip hạn chót / khối trên lưới. */
  onProgress?: (updates: TaskProgressUpdate[]) => void;
  /** Đã đổi hạn (ngày + giờ — OGS-152) → lịch / danh sách tải lại. */
  onDueChanged?: () => void;
  /** Lịch tạo được khối → subtask trong checklist kéo được xuống lưới / bấm Xếp lịch. */
  schedule?: TaskScheduleHandlers;
}

export interface TaskScheduleHandlers {
  /** Bấm "Xếp lịch" → form tạo khối gắn sẵn subtask. */
  onSchedule: (task: CalendarTask) => void;
  /** Bắt đầu kéo (task) / kết thúc kéo (null). Thả xuống lưới → lưới tự đóng popup. */
  onDrag: (task: CalendarTask | null) => void;
}

function Context({ detail }: { detail: CalendarTaskDetail }) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.taskDetailContent");
  const typeLabel = detail.ref.kind === "subtask" ? t("viecCon") : (detail.type?.name ?? t("congViec"));
  return (
    <div className="space-y-0.5 text-[12px] text-slate-500">
      <p className="flex flex-wrap items-center gap-x-1.5">
        <CalendarItemIcon kind={detail.ref.kind} type={detail.type} size={14} />
        {detail.key && <span className="font-mono text-[11px] font-semibold text-slate-600">{detail.key}</span>}
        <span>
          {typeLabel} ·{" "}
          {detail.assignee ? (
            <>
              {t("giaoCho")}
              <UserCardTrigger userId={detail.assignee.id} name={detail.assignee.name}>
                <span className="hover:underline">{detail.assignee.name}</span>
              </UserCardTrigger>
            </>
          ) : (
            t("chuaGiao")
          )}
          {detail.deadline && t("han", { value: withDueTime(formatDayMonth(detail.deadline, locale), detail.deadlineTime) })}
        </span>
      </p>
      {detail.parent && (
        <p className="truncate">
          {t("thuoc", { value: detail.parent.key ? `${detail.parent.key} ` : "", title: detail.parent.title })}
        </p>
      )}
      <MarkerColor detail={detail} />
    </div>
  );
}

/** Màu đánh dấu của việc trên lịch của mình (dải màu bên trái chip hạn chót / khối) — đổi là áp ngay. */
function MarkerColor({ detail }: { detail: CalendarTaskDetail }) {
  const t = useTranslations("components.spaces.calendar.taskDetailContent");
  const labelId = useId();
  const { setColor } = useTaskColors();
  if (!setColor) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5">
      <span id={labelId} className="text-[12px] font-medium text-slate-500">{t("mauTrenLich")}</span>
      <TaskColorField task={detail.ref} workItemId={detail.workItemId} labelId={labelId} />
    </div>
  );
}

function DetailBody({ detail, pendingId, onChange, onProgress, schedule, complete, onDueSaved, onDecided }: {
  detail: CalendarTaskDetail;
  /** Đã Duyệt / Trả sửa ở khối duyệt (OGS-382). */
  onDecided: (change: TaskStatusChange) => void;
  /** Đã lưu hạn mới (OGS-152). */
  onDueSaved: () => void;
  pendingId: string | null;
  onChange: (change: TaskStatusChange) => void;
  onProgress: (percent: number, target?: CalendarTaskRef) => void;
  schedule?: TaskScheduleHandlers;
  /** Nút "Đánh dấu hoàn thành" / "Gửi duyệt" ở đầu (OGS-136). */
  complete: CompleteTaskHandlers;
}) {
  const t = useTranslations("components.spaces.calendar.taskDetailContent");
  const now = useNowMinute();
  const metrics = taskTimeMetrics({ estimateHours: detail.estimate, ...detail.time });
  const isSubtask = detail.ref.kind === "subtask";
  // Việc cha của các mục checklist: đang xem subtask → việc cha của nó; đang xem việc → chính việc đó.
  const checklistParent = isSubtask ? detail.parent : { id: detail.ref.id, key: detail.key, title: detail.title };
  const checklistSchedule =
    schedule && checklistParent
      ? {
          onSchedule: (item: CalendarTaskDetail["checklist"][number]) => schedule.onSchedule(checklistAsTask(item, checklistParent)),
          onDragStart: (item: CalendarTaskDetail["checklist"][number], e: { dataTransfer: DataTransfer }) => {
            const task = checklistAsTask(item, checklistParent);
            setTaskDragData(e, task);
            schedule.onDrag(task);
          },
          onDragEnd: () => schedule.onDrag(null),
        }
      : undefined;
  return (
    <>
      <Context detail={detail} />
      <CompleteTaskButton task={{ ...detail.ref, status: detail.status, title: detail.title }} variant="primary" className="w-full sm:w-auto" {...complete} />
      {/* OGS-152: hạn ngày + giờ sửa ngay trong popup (work item; subtask chỉ có ngày — sửa ở trang việc cha). */}
      {detail.ref.kind === "item" && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12px] font-medium text-slate-500">{t("hanChot")}</span>
          <TaskDueField workItemId={detail.ref.id} deadline={detail.deadline} deadlineTime={detail.deadlineTime ?? null}
            disabled={!detail.canEdit} onSaved={onDueSaved} className="w-full sm:w-[260px]" />
        </div>
      )}
      {/* OGS-382: việc Chờ duyệt → khối Duyệt / Trả sửa (người có quyền duyệt) ngay trên Tiến độ; không có gì để hiện → ẩn. */}
      <div className="empty:hidden" data-task-detail-review>
        <TaskDetailReview task={detail.ref} status={detail.status} typeName={detail.type?.name} onDecided={onDecided} />
      </div>
      {/* OGS-370: việc thuộc đợt Giao đồng loạt → "Đợt giao: x/y xong"; không thuộc đợt → ẩn. */}
      {detail.ref.kind === "item" && (
        <div className="empty:hidden" data-task-detail-batch>
          <TaskBatchProgress key={`batch:${detail.ref.id}`} workItemId={detail.ref.id} refreshKey={detail.status} />
        </div>
      )}
      <Section title={t("tienDo")}>
        <StatusControl
          status={detail.status}
          disabledReason={detail.readOnlyReason}
          pending={pendingId === detail.ref.id}
          busy={pendingId !== null}
          kind={detail.ref.kind}
          onChange={(status, blockedReason) => onChange({ task: detail.ref, status, blockedReason })}
        />
        {/* Không có checklist → % tự cập nhật (Calendar → Công việc tuần dùng chung số này). */}
        {!detailProgress(detail).usesChecklist && detail.canEdit && (
          <div className="mt-2.5">
            <p className="mb-1 text-[12px] font-medium text-slate-500">{t("daHoanThanh")}</p>
            <WeekProgressControl value={detailProgress(detail).percent} label={t("hoanThanh", { title: detail.title })} onCommit={onProgress} />
          </div>
        )}
      </Section>
      <Section title={t("thoiGian")}>
        <TimeStats metrics={metrics} subtaskTime={detail.subtaskTime} subtaskEstimate={detail.subtaskEstimate} />
      </Section>
      <Section
        title={isSubtask ? t("checklistCua", { value: detail.parent?.key ?? t("viecCha") }) : t("checklist")}
        aside={checklistAside(detail.checklist)}
      >
        <Checklist
          items={detail.checklist}
          currentId={isSubtask ? detail.ref.id : null}
          disabledReason={detail.readOnlyReason}
          pendingId={pendingId}
          onToggle={(item, done) => onChange({ task: { kind: "subtask", id: item.id }, status: done ? "DONE" : "TODO" })}
          onProgress={detail.canEdit ? (item, percent) => onProgress(percent, { kind: "subtask", id: item.id }) : undefined}
          schedule={checklistSchedule}
        />
      </Section>
      <Section title={t("lichDaXep")}>
        <EventList events={detail.events} eventCount={detail.eventCount} now={now} />
      </Section>
      {/* Mô tả + bình luận của việc (subtask: bình luận riêng của subtask) — tải khi chi tiết đã có. */}
      <CalendarDiscussion source={{ task: detail.ref }} />
    </>
  );
}

export function TaskDetailContent({ task, onClose, onBack, onTitle, onChanged, onProgress, onDueChanged, schedule }: TaskDetailContentProps) {
  const t = useTranslations("components.spaces.calendar.taskDetailContent");
  const { detail, loading, error, retry, pendingId, changeStatus, changeProgress } = useTaskDetail(task, onChanged, onProgress);
  const dueSaved = () => {
    retry();
    onDueChanged?.();
  };
  const href = detail ? workItemHref(detail.spaceId, detail.workItemId) : null;
  const bodyRef = useRef<HTMLDivElement>(null);
  // Nút Hoàn thành ở đầu: tải lại chi tiết + báo lưới / danh sách (như đổi trạng thái trong popup).
  const completeChanged = (change: CompleteTaskChange) => {
    retry();
    onChanged({ task: change.task, status: change.to });
  };
  const complete: CompleteTaskHandlers = { onCompleted: completeChanged, onUndone: completeChanged };

  // Chuyển từ chi tiết khối sang (cùng khung popup): nút vừa bấm đã gỡ → focus rơi về body → kéo vào popup.
  useEffect(() => {
    if (!document.activeElement || document.activeElement === document.body) bodyRef.current?.focus({ preventScroll: true });
  }, []);

  const title = detail?.title;
  useEffect(() => {
    if (title) onTitle(title);
  }, [title, onTitle]);

  return (
    <>
      <ModalBody>
        <div ref={bodyRef} tabIndex={-1} aria-busy={loading} className="space-y-4 outline-none">
          {error && !detail ? (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
              <p>{error}</p>
              <button type="button" onClick={retry} className="mt-1.5 inline-flex items-center gap-1 rounded font-semibold hover:underline">
                <RotateCw size={12} aria-hidden /> {t("thuLai")}
              </button>
            </div>
          ) : !detail ? (
            <p className="flex items-center gap-2 py-6 text-[13px] text-slate-500">
              <LoaderCircle size={14} aria-hidden className="animate-spin" /> {t("dangTaiChiTietCong")}
            </p>
          ) : (
            <DetailBody
              detail={detail}
              pendingId={pendingId}
              onChange={changeStatus}
              onProgress={(percent, target) => void changeProgress(percent, target)}
              schedule={schedule}
              complete={complete}
              onDueSaved={dueSaved}
              onDecided={(change) => { retry(); onChanged(change); }}
            />
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        {onBack && (
          <button type="button" onClick={onBack} className={BTN_SECONDARY}>
            <ArrowLeft size={14} aria-hidden />
            {t("quayLaiKhoi")}
          </button>
        )}
        {detail?.readOnlyReason && !onBack && <span className="min-w-0 text-[12px] text-slate-500">{detail.readOnlyReason}</span>}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onClose} className={BTN_SECONDARY}>
            {t("dong")}
          </button>
          {detail && href && (
            <Link href={href} className={BTN_OUTLINE}>
              <ExternalLink size={14} aria-hidden />
              {detail.ref.kind === "subtask" ? t("moTrangViecCha") : t("moTrangChiTiet")}
            </Link>
          )}
        </div>
      </ModalFooter>
    </>
  );
}
