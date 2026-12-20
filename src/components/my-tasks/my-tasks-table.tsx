"use client";

import { isClosedStatus } from "@/lib/work-item-status";
import { isOverdueEntry } from "@/lib/my-work-plan-model";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { PrivateWorkBadge } from "@/components/spaces/private-work-toggle";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { WorkStageChip } from "@/components/spaces/work-stage-chip";
import { deadlineBucket } from "./my-work-groups";
import { PRIORITY_LABEL, STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import { useTranslations } from "next-intl";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { useIsAgentAssignee } from "@/components/work-kind/agent-ids-context";
import { useAppLocale } from "@/components/i18n/use-format";
import { DataTable, type DataColumn } from "@/components/os/data-table";
import { PRIORITY_ORDER } from "./my-work-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";

// Bảng việc của tab My Tasks (OGS-56): Tên việc · Dự án · Khách hàng · Hạn · Ưu tiên · Trạng thái. Chỉ hiện TÊN — không hiện mã việc /
// dự án / khách hàng. Ô trống hiện "—". Bấm tên (hoặc cả dòng) → drawer chi tiết việc như trước. Màn hẹp: bảng cuộn ngang.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

function Empty({ label }: { label: string }) {
  return (
    <span className="text-slate-400">
      <span aria-hidden>—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function DeadlineCell({ entry, today, now }: { entry: MyWorkEntry; today: Ymd; now?: Date }) {
  const locale = useAppLocale();
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const t = useTranslations("components.myTasks.myTasksTable");
  if (!entry.deadline) return <Empty label={t("chuaCoHan")} />;
  const byDay = isClosedStatus(entry.status) ? "done" : deadlineBucket(entry.deadline, today);
  // OGS-173: có `now` → Quá hạn theo giờ VN (hạn có giờ so đúng giờ, hạn chỉ ngày từ 00:00 hôm sau).
  const bucket = now && byDay !== "done" && isOverdueEntry(entry, now) ? "overdue" : now && byDay === "overdue" ? "today" : byDay;
  const tone = bucket === "overdue" ? "font-semibold text-red-600" : bucket === "today" ? "font-semibold text-amber-700" : "text-slate-600";
  return (
    <span
      data-my-task-deadline
      data-overdue={bucket === "overdue" ? "true" : undefined}
      title={deadlineHint(tMyWorkFormat, entry, today, locale)}
      className={`whitespace-nowrap tabular-nums ${tone} ${entry.deadlineFromParent ? "underline decoration-dotted underline-offset-2" : ""}`}
    >
      {bucket === "overdue" && <span className="sr-only">{t("quaHan")} </span>}
      {deadlineText(tMyWorkFormat, entry.deadline, today, locale, entry.deadlineTime)}
    </span>
  );
}

function NameCell({ entry, showAssignee, onOpen }: { entry: MyWorkEntry; showAssignee: boolean; onOpen: (entry: MyWorkEntry) => void }) {
  const t = useTranslations("components.myTasks.myTasksTable");
  const isAgent = useIsAgentAssignee(entry.assignee?.id);
  const context: string[] = [];
  if (entry.kind === "subtask") context.push(t("subtaskThuoc", { title: entry.parent.title }));
  if (showAssignee) context.push(entry.assignee ? t("giaoCho", { name: entry.assignee.name }) : t("chuaGiao"));
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 flex h-4 shrink-0 items-center">
        <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      </span>
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => onOpen(entry)}
          aria-haspopup="dialog"
          className={`max-w-full rounded text-left ${FOCUS_RING}`}
        >
          <span className="line-clamp-2 break-words text-[13px] font-medium leading-snug text-slate-800 group-hover:text-blue-700">
            {entry.kind === "item" && entry.isPrivate && <PrivateWorkBadge className="mr-1 align-[-1px]" />}
            {entry.title}
          </span>
        </button>
        {isAgent && <AiChip className="ml-1 align-middle" />}
        {(context.length > 0 || entry.waitingForMe) && (
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-slate-500">
            {entry.waitingForMe && (
              <span className="shrink-0 rounded bg-blue-50 px-1 text-[10px] font-semibold leading-4 text-blue-700 ring-1 ring-inset ring-blue-100">
                {t("choToiDuyet")}
              </span>
            )}
            {context.length > 0 && <span className="min-w-0 truncate">{context.join(" · ")}</span>}
          </p>
        )}
      </div>
    </div>
  );
}

interface TableProps {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  /** Phạm vi Team / Toàn công ty: nhắc người được giao dưới tên việc. */
  showAssignee: boolean;
  onOpen: (entry: MyWorkEntry) => void;
  /** Việc đang mở trong panel chi tiết (tô dòng). */
  activeKey?: string | null;
  /** Vuốt thẻ sang trái (điện thoại): mở tới phần đổi trạng thái. */
  onStatus?: (entry: MyWorkEntry) => void;
  /** Nút "Hoàn thành" của từng dòng (OGS-136). */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** OGS-173: mốc tính Quá hạn theo giờ VN (thiếu = theo ngày như cũ). */
  now?: Date;
  /** Mã bảng (lưu cột hiển thị) — mặc định "my-tasks". */
  tableId?: string;
}

function StatusCell({ entry }: { entry: MyWorkEntry }) {
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span
        data-my-task-status
        className={`inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${WORK_ITEM_STATUS_BADGE[entry.status] ?? ""}`}
      >
        {STATUS_LABEL(tMyWorkFormat)[entry.status]}
      </span>
      <WorkStageChip stage={entry.workStage} />
    </span>
  );
}

/**
 * Bảng việc (OGS-56) trên khung DataTable (OGS-74): bấm tiêu đề để sắp xếp (mặc định: theo hạn — thứ tự server), header + cột Tên
 * cố định khi cuộn, chọn cột hiển thị, ↑ ↓ + Enter mở panel. Điện thoại: thẻ (tên đậm · dự án · khách · hạn · chip trạng thái),
 * bấm thẻ mở chi tiết, vuốt trái = đổi trạng thái, vuốt phải = mở.
 */
export function MyTasksTable({ entries, today, showAssignee, onOpen, activeKey = null, onStatus, complete, now, tableId = "my-tasks" }: TableProps) {
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const t = useTranslations("components.myTasks.myTasksTable");
  const priorityLabel = PRIORITY_LABEL(tMyWorkFormat);
  const statusLabel = STATUS_LABEL(tMyWorkFormat);
  const columns: DataColumn<MyWorkEntry>[] = [
    {
      key: "name",
      header: t("tenViec"),
      mobile: "title",
      sortValue: (e) => e.title,
      cell: (e) => <NameCell entry={e} showAssignee={showAssignee} onOpen={onOpen} />,
      mobileCell: (e) => (
        <span className="flex min-w-0 items-start gap-2">
          <span className="mt-0.5 flex h-4 shrink-0 items-center">
            <CalendarItemIcon kind={e.kind} type={e.kind === "item" ? e.type : null} size={15} />
          </span>
          <span className="min-w-0">
            {e.title}
            {e.waitingForMe && <span className="ml-1.5 align-middle text-[12px] font-semibold text-blue-700">· {t("choToiDuyet")}</span>}
            {showAssignee && <span className="block text-[13px] font-normal text-slate-600">{e.assignee ? t("giaoCho", { name: e.assignee.name }) : t("chuaGiao")}</span>}
          </span>
        </span>
      ),
    },
    {
      key: "project",
      header: t("duAn"),
      width: "w-[150px]",
      className: "truncate",
      sortValue: (e) => e.project?.name ?? null,
      cell: (e) => (e.project ? <span title={e.project.name}>{e.project.name}</span> : <Empty label={t("khongThuocDuAn")} />),
      mobileCell: (e) => (e.project ? e.project.name : null),
    },
    {
      key: "customer",
      header: t("khachHang"),
      width: "w-[150px]",
      className: "truncate",
      sortValue: (e) => e.customer?.name ?? null,
      cell: (e) => (e.customer ? <span title={e.customer.name}>{e.customer.name}</span> : <Empty label={t("khongCoKhachHang")} />),
      mobileCell: (e) => (e.customer ? e.customer.name : null),
    },
    {
      key: "deadline",
      header: t("han"),
      width: "w-[96px]",
      sortValue: (e) => e.deadline ?? null,
      cell: (e) => <DeadlineCell entry={e} today={today} now={now} />,
    },
    {
      key: "priority",
      header: t("uuTien"),
      width: "w-[112px]",
      mobile: "hide",
      sortValue: (e) => PRIORITY_ORDER[e.priority],
      cell: (e) => (
        <span className="inline-flex items-center gap-1.5" title={t("uuTien2", { value: priorityLabel[e.priority] })}>
          <PriorityGlyph priority={e.priority} />
          <span className="text-[12px] text-slate-600" aria-hidden>
            {priorityLabel[e.priority]}
          </span>
        </span>
      ),
    },
    {
      key: "status",
      header: t("trangThai"),
      width: "w-[132px]",
      mobile: "status",
      sortValue: (e) => statusLabel[e.status],
      cell: (e) => <StatusCell entry={e} />,
    },
    {
      key: "complete",
      header: t("hoanThanh"),
      width: "w-[112px]",
      mobile: "hide",
      cell: (e) => <CompleteTaskButton task={e} variant="compact" {...complete?.(e)} />,
    },
  ];

  return (
    <DataTable
      id={tableId}
      ariaLabel={t("danhSachViec")}
      columns={columns}
      rows={entries}
      rowKey={entryKey}
      onOpen={onOpen}
      activeKey={activeKey}
      keyboard
      columnPicker
      // table-fixed: cột Tên việc (không đặt width) chỉ nhận phần còn lại. Các cột cố định cộng ~752px → để tối thiểu 1000px
      // cho Tên việc luôn còn ≥ ~250px (OGS-136: thêm cột Hoàn thành từng làm Tên việc còn 0px ở màn 1280px). Hẹp hơn thì cuộn ngang.
      minWidth="min-w-[1000px] table-fixed"
      openLabel={t("moChiTietViec")}
      rowData={(e) => ({ "data-my-task": e.kind, "data-task-id": e.id })}
      swipeLeft={onStatus ? { label: t("doiTrangThai"), onAction: onStatus, tone: "accent" } : undefined}
      swipeRight={{ label: t("mo"), onAction: onOpen }}
    />
  );
}
