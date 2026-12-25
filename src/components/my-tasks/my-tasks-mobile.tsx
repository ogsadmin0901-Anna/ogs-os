"use client";

import { ChevronRight } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isOverdueEntry, type PlanView } from "@/lib/my-work-plan-model";
import { isClosedStatus } from "@/lib/work-item-status";
import type { SpaceGroup } from "@/lib/my-work-space-model";
import { entryKey } from "./my-work-cards-model";
import { deadlineHint, deadlineText } from "./my-work-format";
import { NoDeadlineGroup, PlanDayList } from "./my-work-plan";
import { CarriedNote, EntryTagList, MoreButton, SpaceGroupCard } from "./my-work-spaces";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { TaskTick } from "./my-task-tick";
import { MyApprovalsButton } from "@/components/approvals/my-approvals-button";
import { SwipeRow, type SwipeControls } from "./my-task-swipe";

// "Việc của tôi" trên điện thoại (OGS-64, khung < md). OGS-173: kế hoạch Ngày / Tuần / Tháng như bản máy tính — Ngày: thẻ việc +
// nhóm "Chưa có hạn" thu gọn; Tuần / Tháng: danh sách nhóm theo ngày (spec cho phép thay lưới trên điện thoại). Thẻ việc: tên · khách · dự án · hạn (giờ VN) · trạng thái · nút "Hoàn thành" (OGS-136, chỉ người được bấm) + "Mở việc" (≥ 44 px). Dữ liệu dùng chung với bản
// máy tính (MyTasksView — src/lib/my-work.ts); trạng thái tải / lỗi / thử lại theo phạm vi đang xem. OGS-151: nằm trong tab "Việc của
// tôi" (thanh tab Việc / AI ở trên — my-work-sections.tsx); thẻ có biểu tượng loại Việc.
// OGS-187: khung điện thoại là rộng ≤ 900px; chế độ Ngày nhóm thẻ theo Không gian (thẻ nhóm viền trái màu, nút +); nhãn (FIN · Agent AI ·
// Riêng tư · Quá hạn · trạng thái · ưu tiên) xuống dòng 2 dưới tên; việc quá hạn kéo về hôm nay có dòng "Chuyển tiếp từ dd/mm".
// OGS-270: trượt trái trên thẻ (cả việc con) → nút Lưu trữ / Bỏ lưu trữ + Xoá (theo quyền) — my-task-swipe.tsx.

interface MyTasksMobileProps {
  view: PlanView;
  /** Chế độ Ngày: việc đã lọc, nhóm theo Không gian (OGS-187). */
  groups: readonly SpaceGroup<MyWorkEntry>[];
  /** Việc theo ngày xếp (Tuần / Tháng). */
  byDay: ReadonlyMap<Ymd, MyWorkEntry[]>;
  /** Nhóm "Chưa có hạn" (chỉ Ngày). */
  noDeadline: readonly MyWorkEntry[];
  /** Ngày đang xem (chế độ Ngày) — dòng "Chuyển tiếp từ". */
  shownDay: Ymd;
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  /** Tháng: bấm ngày → Ngày của ngày đó. */
  onPickDay: (day: Ymd) => void;
  /** Nút + của nhóm Không gian → form Tạo việc điền sẵn. */
  onCreate: (group: SpaceGroup<MyWorkEntry>) => void;
  /** Ô tick trên thẻ (OGS-189 — thay nút "Hoàn thành" OGS-136): đổi tại chỗ / hoàn tác / mở chi tiết khi thiếu minh chứng. */
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  /** Nút ⋯ → tấm sửa nhanh từ dưới lên (OGS-189). */
  onMore?: (entry: MyWorkEntry) => void;
  /** OGS-270: trượt trái → Lưu trữ / Xoá. */
  swipe?: SwipeControls;
}

const CARD_CLASS = "rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm";

export function TaskCard({ entry, today, now, onOpen, complete, onMore, shownDay, swipe }: {
  entry: MyWorkEntry;
  today: Ymd;
  now: Date;
  onOpen: (entry: MyWorkEntry) => void;
  complete?: (entry: MyWorkEntry) => CompleteTaskHandlers;
  onMore?: (entry: MyWorkEntry) => void;
  /** Ngày đang xem của chế độ Ngày (thiếu = không hiện "Chuyển tiếp từ"). */
  shownDay?: Ymd;
  /** OGS-270: trượt trái → Lưu trữ / Xoá (thiếu = thẻ không trượt). */
  swipe?: SwipeControls;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  // OGS-173: Quá hạn là cờ theo giờ VN (hạn có giờ so đúng giờ) — trạng thái gốc vẫn hiện ở nhãn (OGS-187).
  const overdue = isOverdueEntry(entry, now);
  const body = (
    <>
      <div className="flex items-start gap-3">
        {/* OGS-189: ô tick thay nút Hoàn thành 1 chạm. */}
        <span className="flex h-[22px] shrink-0 items-center">
          <TaskTick entry={entry} handlers={complete?.(entry)} size="lg" />
        </span>
        <p className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug text-slate-900">
          {entry.key && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{entry.key}</span>}
          {/* OGS-239: việc Hoàn thành / Đã huỷ → tên gạch ngang, mờ nhẹ (như dòng máy tính). */}
          <span className={isClosedStatus(entry.status) ? "text-slate-500 line-through decoration-slate-300" : undefined}>{entry.title}</span>
        </p>
      </div>
      <EntryTagList entry={entry} now={now} className="mt-1.5" />
      {shownDay && (
        <p className="mt-1 text-[13px] empty:hidden">
          <CarriedNote entry={entry} shownDay={shownDay} today={today} />
        </p>
      )}
      <p className="mt-1.5 break-words text-[13px] text-slate-600">
        {entry.customer?.name ?? t("chuaCoKhach")} · {entry.project?.name ?? t("khongThuocDuAn")}
      </p>
      <p className="mt-1 text-[13px]" title={deadlineHint(tFormat, entry, today, locale)}>
        <span className="text-slate-500">{t("han")} </span>
        {entry.deadline ? (
          <span className={overdue ? "font-semibold text-red-600" : "font-medium text-slate-800"}>
            {deadlineText(tFormat, entry.deadline, today, locale, entry.deadlineTime)}
            {entry.deadlineFromParent && <span className="font-normal text-slate-500"> · {t("theoViecCha")}</span>}
          </span>
        ) : (
          <span className="text-slate-500">{t("chuaCoHan")}</span>
        )}
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => onOpen(entry)}
          aria-haspopup="dialog"
          className="inline-flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 text-[14px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 active:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          {t("moViec")}
          <ChevronRight size={16} aria-hidden />
        </button>
        {onMore && <MoreButton entry={entry} onMore={onMore} size="lg" />}
      </div>
    </>
  );
  if (swipe) {
    return (
      <SwipeRow entry={entry} rowKey={entryKey(entry)} controls={swipe} className={CARD_CLASS}>
        {body}
      </SwipeRow>
    );
  }
  return (
    <li className={CARD_CLASS} data-mobile-task-card>
      {body}
    </li>
  );
}

/** OGS-179: nút "Chờ tôi duyệt" trên điện thoại (đầu tab Việc của tôi) — bấm xổ danh sách ngay dưới nút, rộng hết khung. */
export function MyTasksMobileApprovals({ canApprove }: { canApprove: boolean }) {
  if (!canApprove) return null;
  return <MyApprovalsButton variant="mobile" />;
}

/** Phần thân kế hoạch trên điện thoại (đã có dữ liệu — tải / lỗi / trống do MyTasksView lo). */
export function MyTasksMobile({ view, groups, byDay, noDeadline, shownDay, today, now, onOpen, onPickDay, onCreate, complete, onMore, swipe }: MyTasksMobileProps) {
  if (view !== "day") {
    const card = (entry: MyWorkEntry) => (
      <TaskCard key={entryKey(entry)} entry={entry} today={today} now={now} onOpen={onOpen} complete={complete} onMore={onMore} swipe={swipe} />
    );
    return <PlanDayList byDay={byDay} today={today} renderEntry={card} onPickDay={view === "month" ? onPickDay : undefined} />;
  }
  const card = (entry: MyWorkEntry) => (
    <TaskCard key={entryKey(entry)} entry={entry} today={today} now={now} onOpen={onOpen} complete={complete} onMore={onMore} shownDay={shownDay} swipe={swipe} />
  );
  return (
    <div className="space-y-3" data-my-tasks-mobile>
      {groups.map((group) => (
        <SpaceGroupCard key={group.key} group={group} onCreate={onCreate}>
          <ul className="space-y-2.5 bg-slate-50/60 p-2">{group.entries.map(card)}</ul>
        </SpaceGroupCard>
      ))}
      <NoDeadlineGroup count={noDeadline.length}>
        <ul className="space-y-2.5">{noDeadline.map(card)}</ul>
      </NoDeadlineGroup>
    </div>
  );
}
