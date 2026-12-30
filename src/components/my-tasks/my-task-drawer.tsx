"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { CalendarDays, ExternalLink } from "lucide-react";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { SidePanel } from "@/components/side-panel";
import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { taskTimeMetrics } from "@/lib/calendar-task-metrics";
import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import type { CalendarTaskDetail } from "@/lib/time-block-types";
import { useNowMinute } from "@/components/spaces/calendar/calendar-hooks";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { Checklist, EventList, StatusControl, TimeStats, checklistAside } from "@/components/spaces/calendar/task-detail-sections";
import { useTaskDetail, type TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { PRIORITY_LABEL, blockDay, deadlineHint, deadlineRelative } from "./my-work-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { withDueTime } from "@/lib/work-item-deadline-model";
import { TaskDueField } from "@/components/spaces/task-fields/task-due-field";
import { workItemOpenHref } from "@/lib/my-work-item/my-work-item-model";
import { TaskDetailReview } from "@/components/task-review/task-detail-review";
import { TaskBatchProgress } from "@/components/task-batch/task-batch-progress";

// Drawer phải (portal — SidePanel) của "Việc của tôi": dùng lại chi tiết việc của Calendar (getCalendarTaskDetail +
// các phần của popup: tiến độ, thời gian, checklist, khối đã xếp) trong khung panel phẳng (PanelSection / FieldRow).
// Đổi trạng thái / tick checklist qua setCalendarTaskStatus (việc của mình, hoặc quyền "Sửa việc của người khác" của
// space) — y như trên Calendar.

const LINK_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

interface MyTaskDrawerProps {
  entry: MyWorkEntry | null;
  today: Ymd;
  onClose: () => void;
  /** Đã đổi trạng thái / checklist → tải lại danh sách. */
  onChanged: (entry: MyWorkEntry, change: TaskStatusChange) => void;
  /** Mở xong thì cuộn tới phần đổi trạng thái (vuốt thẻ sang trái trên điện thoại). */
  focusStatus?: boolean;
  /** Nút "Đánh dấu hoàn thành" / "Gửi duyệt" ở đầu chi tiết (OGS-136). */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** Đã đổi hạn (ngày + giờ — OGS-152) → tải lại danh sách. */
  onDueChanged?: () => void;
  /** OGS-360: màn chỉ xem (Tài chính ở tab Công việc Client Studio) — khoá đổi trạng thái / checklist / hạn, ẩn nút Hoàn thành; câu này hiện thay lý do. */
  readOnlyReason?: string | null;
}

/** Thanh tiêu đề kiểu Jira: icon + mã + loại (tên đầy đủ nằm ở thân drawer; trình đọc màn hình vẫn nghe tên). */
function DrawerTitle({ entry }: { entry: MyWorkEntry }) {
  const t = useTranslations("components.myTasks.myTaskDrawer");
  const kindLabel = entry.kind === "subtask" ? t("viecCon") : (entry.type?.name ?? t("congViec"));
  return (
    <span className="flex min-w-0 items-center gap-2">
      <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      {entry.key && <span className="shrink-0 font-mono text-[12px] font-semibold text-slate-600">{entry.key}</span>}
      <span className="truncate text-[12px] font-medium text-slate-500">{kindLabel}</span>
      <span className="sr-only">: {entry.title}</span>
    </span>
  );
}

/** OGS-242: Task (không giao Agent AI) → màn việc gọn; Story / Bug / Epic → trang việc trong không gian. Subtask → việc cha. */
function openHrefOf(entry: MyWorkEntry): string {
  const typeName = entry.kind === "item" ? (entry.type?.name ?? null) : undefined;
  return workItemOpenHref({ spaceId: entry.space.id, workItemId: entry.workItemId, typeName, spaceKey: entry.space.key });
}

function calendarHref(entry: MyWorkEntry): string {
  const base = `/spaces/${entry.space.id}/calendar`;
  return entry.nextBlock ? `${base}?date=${blockDay(entry.nextBlock)}` : base;
}

function Fields({ entry, detail, today, onDueSaved }: { entry: MyWorkEntry; detail: CalendarTaskDetail | null; today: Ymd; onDueSaved: () => void }) {
  const locale = useAppLocale();
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const t = useTranslations("components.myTasks.myTaskDrawer");
  const parent = entry.kind === "subtask" ? entry.parent : entry.epic;
  return (
    <PanelSection title={t("chiTiet")}>
      <FieldRow label={t("space")}>
        <span className="text-[13px] text-slate-700">{entry.space.name}</span>
      </FieldRow>
      <FieldRow label={entry.kind === "subtask" ? t("viecCha") : t("epic")}>
        {parent ? (
          <Link
            href={entry.kind === "subtask" ? workItemOpenHref({ spaceId: entry.space.id, workItemId: parent.id, spaceKey: entry.space.key }) : `/spaces/${entry.space.id}/work-items/${parent.id}`}
            className="block truncate rounded text-[13px] text-slate-700 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            {parent.key && <span className="mr-1 font-mono text-[11px] text-slate-500">{parent.key}</span>}
            {parent.title}
          </Link>
        ) : (
          <span className="text-[13px] text-slate-500">—</span>
        )}
      </FieldRow>
      <FieldRow label={t("sprint")}>
        <span className="text-[13px] text-slate-700">{entry.sprint?.name ?? <span className="text-slate-500">{t("backlog")}</span>}</span>
      </FieldRow>
      <FieldRow label={t("han")}>
        {entry.kind === "item" && detail ? (
          // OGS-152: work item — sửa ngày + giờ ngay tại đây (subtask chỉ có ngày, sửa ở trang việc cha).
          <div className="space-y-1">
            <TaskDueField workItemId={entry.id} deadline={detail.deadline} deadlineTime={detail.deadlineTime ?? null}
              disabled={!detail.canEdit} onSaved={onDueSaved} />
            {detail.deadline && (
              <p className={`text-[12px] ${detail.deadline < today ? "font-semibold text-red-600" : "text-slate-500"}`}>
                {deadlineRelative(tMyWorkFormat, detail.deadline, today)}
              </p>
            )}
          </div>
        ) : entry.deadline ? (
          <span className="text-[13px] text-slate-700" title={deadlineHint(tMyWorkFormat, entry, today, locale)}>
            {withDueTime(formatDayMonth(entry.deadline, locale), entry.deadlineTime)}{" "}
            <span className={entry.deadline < today ? "font-semibold text-red-600" : "text-slate-500"}>
              · {deadlineRelative(tMyWorkFormat, entry.deadline, today)}
            </span>
            {entry.deadlineFromParent && <span className="text-slate-500"> {t("theoViecCha")}</span>}
          </span>
        ) : (
          <span className="text-[13px] text-slate-500">{t("chuaCoHan")}</span>
        )}
      </FieldRow>
      <FieldRow label={t("uuTien")}>
        <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-700">
          <PriorityGlyph priority={entry.priority} />
          <span aria-hidden>{PRIORITY_LABEL(tMyWorkFormat)[entry.priority]}</span>
        </span>
      </FieldRow>
      <FieldRow label={t("giaoCho")}>
        {detail?.assignee ? (
          <UserCardTrigger userId={detail.assignee.id} name={detail.assignee.name} className="rounded">
            <span className="text-[13px] text-slate-700 hover:underline">{detail.assignee.name}</span>
          </UserCardTrigger>
        ) : (
          <span className="text-[13px] text-slate-700">{detail ? t("chuaGiao") : "—"}</span>
        )}
      </FieldRow>
    </PanelSection>
  );
}

function DetailSections({ detail, pendingId, onChange, onDecided }: {
  detail: CalendarTaskDetail;
  pendingId: string | null;
  onChange: (change: TaskStatusChange) => void;
  /** Đã Duyệt / Trả sửa ở khối duyệt (OGS-382). */
  onDecided: (change: TaskStatusChange) => void;
}) {
  const t = useTranslations("components.myTasks.myTaskDrawer");
  const now = useNowMinute();
  const metrics = taskTimeMetrics({ estimateHours: detail.estimate, ...detail.time });
  const isSubtask = detail.ref.kind === "subtask";
  return (
    <>
      {/* OGS-382: việc Chờ duyệt → khối Duyệt / Trả sửa (người có quyền duyệt) ngay trên Tiến độ; không có gì để hiện → ẩn cả khoảng. */}
      <div className="pb-3 empty:hidden" data-drawer-section="review">
        <TaskDetailReview task={detail.ref} status={detail.status} typeName={detail.type?.name} onDecided={onDecided} />
      </div>
      {/* OGS-370: việc thuộc đợt Giao đồng loạt → "Đợt giao: x/y xong"; không thuộc đợt → ẩn cả khoảng. */}
      {!isSubtask && (
        <div className="pb-3 empty:hidden" data-drawer-section="batch">
          <TaskBatchProgress key={`batch:${detail.ref.id}`} workItemId={detail.ref.id} refreshKey={detail.status} />
        </div>
      )}
      <PanelSection title={t("tienDo")}>
        <div className="px-1" data-drawer-section="status">
          <StatusControl
            status={detail.status}
            disabledReason={detail.readOnlyReason}
            pending={pendingId === detail.ref.id}
            busy={pendingId !== null}
            kind={detail.ref.kind}
            onChange={(status, blockedReason) => onChange({ task: detail.ref, status, blockedReason })}
          />
          {detail.readOnlyReason && <p className="mt-1.5 text-[12px] text-slate-500">{detail.readOnlyReason}</p>}
        </div>
      </PanelSection>
      <PanelSection title={t("thoiGian")}>
        <div className="px-1">
          <TimeStats metrics={metrics} subtaskTime={detail.subtaskTime} subtaskEstimate={detail.subtaskEstimate} />
        </div>
      </PanelSection>
      <PanelSection
        title={isSubtask ? t("checklistCua", { value: detail.parent?.key ?? t("viecCha2") }) : t("checklist")}
        action={checklistAside(detail.checklist)}
      >
        <div className="px-1" data-drawer-section="checklist">
          <Checklist
            items={detail.checklist}
            currentId={isSubtask ? detail.ref.id : null}
            disabledReason={detail.readOnlyReason}
            pendingId={pendingId}
            onToggle={(item, done) => onChange({ task: { kind: "subtask", id: item.id }, status: done ? "DONE" : "TODO" })}
          />
        </div>
      </PanelSection>
      <PanelSection title={t("nhatKyTrenCalendar")} action={detail.eventCount > 0 ? t("soKhoi", { count: detail.eventCount }) : undefined}>
        <div className="px-1" data-drawer-section="events">
          <EventList events={detail.events} eventCount={detail.eventCount} now={now} defaultOpen />
        </div>
      </PanelSection>
    </>
  );
}

function DetailPlaceholder({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  const t = useTranslations("components.myTasks.myTaskDrawer");
  return (
    <div className="border-t border-slate-200/70 py-4">
      {error ? (
        <ScreenError title={t("khongTaiDuocChiTiet")} message={error} onRetry={onRetry} className="px-4 py-6" />
      ) : (
        <ScreenLoading variant="list" rows={3} label={t("dangTaiTienDoThoi")} />
      )}
    </div>
  );
}

function DrawerBody({ entry, today, onChanged, onDueChanged, focusStatus = false, complete, readOnlyReason }: Omit<MyTaskDrawerProps, "entry" | "onClose"> & { entry: MyWorkEntry }) {
  const t = useTranslations("components.myTasks.myTaskDrawer");
  // Chi tiết việc dùng chung với Calendar cá nhân (không còn theo space — quyền theo space của chính việc).
  const { detail: loadedDetail, error, retry, pendingId, changeStatus } = useTaskDetail(
    { kind: entry.kind, id: entry.id },
    (change) => onChanged(entry, change),
  );
  const detail = loadedDetail && readOnlyReason ? { ...loadedDetail, canEdit: false, readOnlyReason } : loadedDetail;
  // Vuốt thẻ sang trái (điện thoại — OGS-74): mở thẳng tới phần đổi trạng thái.
  const bodyRef = useRef<HTMLDivElement>(null);
  const loaded = detail !== null;
  useEffect(() => {
    if (!focusStatus || !loaded) return;
    const el = bodyRef.current?.querySelector<HTMLElement>('[data-drawer-section="status"]');
    el?.scrollIntoView({ block: "center" });
    el?.querySelector<HTMLElement>("button:not([disabled])")?.focus({ preventScroll: true });
  }, [focusStatus, loaded]);
  const isSubtask = entry.kind === "subtask";
  // Hoàn thành từ nút ở đầu → tải lại chi tiết (trạng thái mới) + báo danh sách.
  const base = complete?.(entry);
  const handlers: CompleteTaskHandlers = {
    onCompleted: (change) => {
      retry();
      base?.onCompleted?.(change);
    },
    onUndone: (change) => {
      retry();
      base?.onUndone?.(change);
    },
    onEvidence: base?.onEvidence,
  };
  return (
    <div ref={bodyRef} data-my-task-drawer className="px-4 pb-8 pt-4 sm:px-5">
      {isSubtask && (
        <p className="mb-1 truncate text-[12px] text-slate-500">
          {t("subtaskThuoc")} {entry.parent.key && <span className="font-mono text-[11px] text-slate-600">{entry.parent.key}</span>} {entry.parent.title}
        </p>
      )}
      <h2 className="break-words text-[17px] font-semibold leading-snug text-slate-900">{entry.title}</h2>
      {!readOnlyReason && (
        <CompleteTaskButton
          task={{ kind: entry.kind, id: entry.id, title: entry.title, status: detail?.status ?? entry.status }}
          variant="primary"
          className="mt-3 w-full sm:w-auto"
          {...handlers}
        />
      )}
      <div className="mt-3 flex flex-wrap gap-2 pb-4">
        <Link href={openHrefOf(entry)} className={LINK_BUTTON}>
          <ExternalLink size={13} aria-hidden />
          {isSubtask ? t("moViecCha") : t("moCongViec")}
        </Link>
        <Link href={calendarHref(entry)} className={LINK_BUTTON}>
          <CalendarDays size={13} aria-hidden />
          {t("moTrongCalendar")}
        </Link>
      </div>
      <Fields entry={entry} detail={detail} today={today} onDueSaved={() => { retry(); onDueChanged?.(); }} />
      {detail ? (
        <DetailSections detail={detail} pendingId={pendingId} onChange={changeStatus}
          onDecided={(change) => { retry(); onChanged(entry, change); }} />
      ) : (
        <DetailPlaceholder error={error} onRetry={retry} />
      )}
    </div>
  );
}

export function MyTaskDrawer({ entry, today, onClose, onChanged, onDueChanged, focusStatus = false, complete, readOnlyReason }: MyTaskDrawerProps) {
  return (
    <SidePanel
      open={entry !== null}
      onClose={onClose}
      title={entry ? <DrawerTitle entry={entry} /> : null}
      width="w-full sm:w-[560px]"
      // Máy tính: panel 2 cột bên phải danh sách (OGS-74).
      dockKey="my-tasks"
    >
      {entry && <DrawerBody key={`${entry.kind}-${entry.id}`} entry={entry} today={today} onChanged={onChanged} onDueChanged={onDueChanged} focusStatus={focusStatus} complete={complete} readOnlyReason={readOnlyReason} />}
    </SidePanel>
  );
}
