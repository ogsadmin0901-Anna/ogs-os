"use client";

import { useCallback, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import { formatCalendarDay, formatCalendarMonth, monthKeyOf, type CalendarW14PicPerson, type DayRange } from "@/lib/calendar-w14/calendar-w14-model";
import { buildCalendarItemsList, calendarRangeChip } from "@/lib/calendar-w14/calendar-items-mobile-model";
import {
  DEFAULT_MOBILE_CHIP,
  DEFAULT_MOBILE_STATUS,
  mobileChipOrDefault,
  visibleMobileChips,
  type MobileChip,
  type MobileStatus,
} from "@/lib/my-work-mobile-model";
import { CustomSelect } from "@/components/custom-select";
import { YearMonthFilter } from "@/components/ui/year-month-filter";
import { ScreenEmpty, ScreenLoading } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";
import { ScopeToggle } from "@/components/my-tasks/my-tasks-header";
import { MyTasksMobileList } from "@/components/my-tasks/my-tasks-mobile";
import { MobileChipBar, MobileFilterSection, MobileFilterSheet, MobileSearchBar, type MobileFilterChip } from "@/components/my-tasks/my-tasks-mobile-filters";
import { MyApprovalsBody, useMyApprovals } from "@/components/approvals/my-approvals-button";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";

// OGS-280 — Lịch > Việc trên điện thoại (≤ 900px; máy tính giữ danh sách cũ): cùng kiểu Việc của tôi điện thoại (OGS-278) — hàng chip có số
// (Hôm nay · Trễ hạn · Chờ tôi duyệt khi có quyền duyệt · Tất cả) · ô tìm + nút Lọc (tấm kéo lên: Phạm vi · Năm · Tháng · PIC · Trạng
// thái) · chip bộ lọc đang bật (× gỡ) · danh sách 1 dòng (MyTasksMobileList). Nguồn: việc có hạn trong tháng đang xem theo phạm vi + PIC
// (trang Lịch đã lọc); đổi tháng trong Lọc dùng chung hàm của trang (ghi ?date= lên URL). Luật lọc: calendar-items-mobile-model.ts.

const ALL_PIC = "all";
const PRIMARY_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-lg bg-os-primary px-3.5 text-[13px] font-semibold text-white hover:bg-os-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";

export function CalendarItemsMobile({
  tasks,
  loading,
  today,
  now,
  canApprove,
  active,
  month,
  range,
  onMonth,
  pic,
  people,
  onPic,
  scopes,
  scope,
  onScope,
  onOpen,
  complete,
}: {
  /** Việc đã lọc theo tháng đang xem + PIC (filterTasks của trang Lịch). */
  tasks: readonly MyWorkEntry[];
  /** Đang tải lại (đổi phạm vi / tháng). */
  loading: boolean;
  today: Ymd;
  now: Date;
  /** CEO / Quản trị / Manager — có chip Chờ tôi duyệt. */
  canApprove: boolean;
  /** Đang hiện trên màn (điện thoại + tab Việc) — chỉ khi đó mới tải danh sách Chờ tôi duyệt. */
  active: boolean;
  /** "YYYY-MM" đang xem. */
  month: string;
  range: DayRange;
  onMonth: (month: string) => void;
  pic: string | null;
  people: readonly CalendarW14PicPerson[];
  onPic: (pic: string | null) => void;
  scopes: readonly MyWorkScope[];
  scope: MyWorkScope;
  onScope: (scope: MyWorkScope) => void;
  onOpen: (task: MyWorkEntry) => void;
  complete: (task: MyWorkEntry) => CompleteTaskHandlers;
}) {
  const t = useTranslations("components.calendar.w14.itemsMobile");
  const tFilter = useTranslations("components.calendar.w14.filter");
  const tMobile = useTranslations("components.myTasks.myTasksMobile");
  const tScope = useTranslations("common.myWorkScope");
  const tApprovals = useTranslations("components.approvals.myApprovals");
  const locale = useAppLocale();

  const [chip, setChip] = useState<MobileChip>(DEFAULT_MOBILE_CHIP);
  const [status, setStatus] = useState<MobileStatus>(DEFAULT_MOBILE_STATUS);
  const [search, setSearch] = useState("");
  const [sheetOpen, setSheetOpen] = useState(false);

  const approvals = useMyApprovals(tApprovals("khongTaiDuoc"), canApprove && active);
  const chips = useMemo(() => visibleMobileChips({ canApprove, hasAi: false }), [canApprove]);
  const activeChip = mobileChipOrDefault(chip, chips);
  const list = useMemo(() => buildCalendarItemsList(tasks, { chip: activeChip, status, search, now }), [tasks, activeChip, status, search, now]);
  const counts = useMemo<Record<MobileChip, number | null>>(
    () => ({
      today: loading ? null : list.counts.today,
      overdue: loading ? null : list.counts.overdue,
      all: loading ? null : list.counts.all,
      approvals: approvals.state.status === "ready" ? approvals.state.count : approvals.state.status === "error" ? 0 : null,
      ai: 0,
    }),
    [loading, list.counts, approvals.state],
  );
  const changeChip = useCallback(
    (next: MobileChip) => {
      setChip(next);
      // Chờ tôi duyệt: bấm lại / chọn → tải lại lặng lẽ để có danh sách mới nhất (như Việc của tôi).
      if (next === "approvals" && approvals.state.status !== "loading") approvals.load(true);
    },
    [approvals],
  );

  // ---------- Bộ lọc đang bật (chip có ×) ----------
  const currentMonth = monthKeyOf(today);
  const rangeChip = calendarRangeChip(range, today);
  const activeFilters: MobileFilterChip[] = [];
  if (scopes.length > 1 && scope !== "mine") {
    activeFilters.push({ key: "scope", label: tMobile("chipPhamVi", { name: tScope(scope) }), onRemove: () => onScope("mine") });
  }
  if (rangeChip) {
    const label =
      rangeChip.kind === "month"
        ? formatCalendarMonth(rangeChip.month, locale)
        : t("chipKhoang", { from: formatCalendarDay(rangeChip.range.from, locale), to: formatCalendarDay(rangeChip.range.to, locale) });
    activeFilters.push({ key: "month", label, onRemove: () => onMonth(currentMonth) });
  }
  if (pic !== null) {
    const name = people.find((p) => p.id === pic)?.name ?? "…";
    activeFilters.push({ key: "pic", label: t("chipPic", { name }), onRemove: () => onPic(null) });
  }
  if (status !== DEFAULT_MOBILE_STATUS) {
    activeFilters.push({ key: "status", label: tMobile("chipTrangThai", { name: tMobile(`status.${status}`) }), onRemove: () => setStatus(DEFAULT_MOBILE_STATUS) });
  }
  const filtered = activeFilters.length > 0 || search.trim() !== "";
  /** Xoá lọc (tấm Lọc + màn trống): phạm vi, tháng, PIC, trạng thái, ô tìm về mặc định. */
  const clearFilters = () => {
    setStatus(DEFAULT_MOBILE_STATUS);
    setSearch("");
    if (pic !== null) onPic(null);
    if (rangeChip) onMonth(currentMonth);
    if (scope !== "mine" && scopes.length > 1) onScope("mine");
  };

  const picOptions = [
    { value: ALL_PIC, label: tFilter("tatCaNhanSu") },
    ...people.map((p) => ({ value: p.id, label: p.name, ...(p.isBot ? { group: tFilter("nhomAgent") } : {}) })),
  ];

  let body;
  if (activeChip === "approvals") body = <MyApprovalsBody approvals={approvals} />;
  else if (loading) body = <ScreenLoading variant="list" rows={6} label={tMobile("dangTai")} />;
  else if (list.entries.length === 0) {
    body = (
      <ScreenEmpty
        icon={<CheckCircle2 size={22} className="text-emerald-600" />}
        title={tMobile("khongCoViecNao")}
        hint={t("goiYTrong")}
        action={
          filtered ? (
            <button type="button" onClick={clearFilters} className={PRIMARY_BUTTON} data-calendar-items-clear>
              {tMobile("xoaLoc")}
            </button>
          ) : undefined
        }
      />
    );
  } else {
    body = <MyTasksMobileList entries={list.entries} today={today} now={now} onOpen={onOpen} complete={complete} />;
  }
  const taskChip = activeChip !== "approvals";

  return (
    <div className="space-y-3" data-calendar-items-mobile>
      <MobileChipBar chips={chips} value={activeChip} counts={counts} onChange={changeChip} />
      {taskChip && <MobileSearchBar search={search} onSearch={setSearch} chips={activeFilters} onOpenFilters={() => setSheetOpen(true)} />}
      {body}
      {sheetOpen && (
        <MobileFilterSheet
          onClose={() => setSheetOpen(false)}
          onClear={clearFilters}
          canClear={activeFilters.length > 0}
          scope={
            scopes.length > 1 ? (
              <div className="overflow-x-auto">
                <ScopeToggle scopes={scopes} value={scope} disabled={loading} onChange={onScope} />
              </div>
            ) : null
          }
          status={status}
          onStatus={setStatus}
        >
          <MobileFilterSection label={t("namThang")}>
            <YearMonthFilter value={month} onChange={onMonth} today={today} />
          </MobileFilterSection>
          <MobileFilterSection label={tFilter("pic")}>
            <CustomSelect
              value={pic ?? ALL_PIC}
              onChange={(value) => onPic(value === ALL_PIC ? null : value)}
              options={picOptions}
              size="md"
              aria-label={tFilter("pic")}
              fullWidth
            />
          </MobileFilterSection>
        </MobileFilterSheet>
      )}
    </div>
  );
}
