"use client";

import { useMemo } from "react";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import { entryKey } from "./my-work-cards-model";
import { useTranslations } from "next-intl";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskListRow, TaskRowList, type TaskRowControls } from "@/components/task-row/task-list-row";

// "Việc của tôi" trên điện thoại (≤ 900px — OGS-64 → OGS-187 → thiết kế lại ở OGS-278): danh sách PHẲNG (không nhóm theo Không gian,
// không chế độ Tuần / Tháng), đã xếp trễ hạn → hôm nay → sắp tới → không hạn (src/lib/my-work-mobile-model.ts). Mỗi việc 1 dòng kiểu Danh
// mục việc OGS-277: ô tick (OGS-189) · tên (1 dòng, cắt …) · dòng phụ nhỏ mờ là tên khách (không có khách: không hiện) + mã việc · hạn +
// chấm màu ưu tiên bên phải (trễ: chữ đỏ, không hạn: để trống). Bấm cả dòng mở việc.
// OGS-270: trượt trái → Lưu trữ / Bỏ lưu trữ + Xoá (theo quyền). OGS-306: dòng tách thành component dùng chung với các danh sách việc của trang
// Khách / Nhãn / Dự án (src/components/task-row/task-list-row.tsx) + thêm Sửa (hộp sửa nhanh) khi trượt trái.
// OGS-309: phạm vi Nhóm / Toàn công ty — màn cha chia danh sách thành khối (my-work-blocks.tsx), mỗi khối 1 danh sách này; kiểu Brand/Client
// đổi dòng phụ thành tên Nhãn hàng (khách đã là tên khối).

/** Thao tác trượt trái của danh sách (màn cha giữ thẻ đang mở + xử lý Sửa / Lưu trữ / Xoá). */
export interface MyTaskSwipeControls {
  openKey: string | null;
  setOpenKey: (key: string | null) => void;
  onEdit: (entry: MyWorkEntry) => void;
  onArchive: (entry: MyWorkEntry, archived: boolean) => void;
  onDelete: (entry: MyWorkEntry) => void;
}

/** Việc của Việc của tôi → dòng việc dùng chung (dòng phụ = khách; `subtitle` truyền vào thì dùng thay). */
export function myEntryRow(entry: MyWorkEntry, subtitle?: string | null): TaskRowItem {
  return {
    kind: entry.kind,
    id: entry.id,
    workItemId: entry.workItemId,
    spaceId: entry.space.id,
    key: entry.key,
    title: entry.title,
    status: entry.status,
    priority: entry.priority,
    deadline: entry.deadline,
    deadlineTime: entry.deadlineTime ?? null,
    deadlineFromParent: entry.deadlineFromParent,
    subtitle: subtitle !== undefined ? subtitle : (entry.customer?.name ?? null),
    typeName: entry.kind === "item" ? (entry.type?.name ?? null) : null,
    archived: entry.archived === true,
    canDelete: entry.canDelete === true,
    rolloverCount: entry.rolloverCount ?? 0,
    waiting: entry.waiting ?? null,
  };
}

/** Danh sách việc trên điện thoại (đã lọc + xếp; tải / lỗi / trống do MyTasksView lo). */
export function MyTasksMobileList({
  entries,
  today,
  now,
  onOpen,
  complete,
  swipe,
  subtitleOf,
  className,
}: {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  swipe?: MyTaskSwipeControls;
  /** OGS-309: dòng phụ riêng (vd tên Nhãn hàng khi nhóm theo Brand/Client). Thiếu = tên khách. */
  subtitleOf?: (entry: MyWorkEntry) => string | null;
  className?: string;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const byKey = useMemo(() => new Map(entries.map((e) => [entryKey(e), e])), [entries]);
  // Dòng chung chỉ biết TaskRowItem → tìm lại việc gốc theo khoá để gọi thao tác của màn Việc của tôi.
  const controls = useMemo<TaskRowControls | undefined>(() => {
    if (!swipe) return undefined;
    const run = (row: TaskRowItem, fn: (entry: MyWorkEntry) => void) => {
      const entry = byKey.get(`${row.kind}:${row.id}`);
      if (entry) fn(entry);
    };
    return {
      openKey: swipe.openKey,
      setOpenKey: swipe.setOpenKey,
      onEdit: (row) => run(row, swipe.onEdit),
      onArchive: (row, archived) => run(row, (entry) => swipe.onArchive(entry, archived)),
      onDelete: (row) => run(row, swipe.onDelete),
    };
  }, [swipe, byKey]);
  return (
    <TaskRowList label={t("danhSachViec")} className={className}>
      {entries.map((entry) => (
        <TaskListRow
          key={entryKey(entry)}
          row={myEntryRow(entry, subtitleOf ? subtitleOf(entry) : undefined)}
          today={today}
          now={now}
          onOpen={() => onOpen(entry)}
          complete={complete?.(entry)}
          controls={controls}
        />
      ))}
    </TaskRowList>
  );
}
