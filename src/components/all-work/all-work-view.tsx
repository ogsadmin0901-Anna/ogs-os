"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, UserX } from "lucide-react";
import type { WorkItemStatus } from "@prisma/client";
import { getAllWork } from "@/actions/all-work";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { AssigneeKindSwitch } from "@/components/work-kind/assignee-kind-switch";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { useFormat } from "@/components/i18n/use-format";
import {
  ALL_WORK_PATH,
  ALL_WORK_STATUSES,
  NONE,
  allWorkFilterCount,
  allWorkQueryString,
  clearAllWorkFilters,
  sectionsOf,
  shortcutActive,
  toggleShortcut,
  type AllWorkCounts,
  type AllWorkDue,
  type AllWorkGroup,
  type AllWorkOptions,
  type AllWorkPage,
  type AllWorkQuery,
  type AllWorkRow,
  type AllWorkShortcut,
} from "@/lib/all-work/all-work-model";
import type { AssigneeKind } from "@/lib/work-kind/work-kind-model";
import { AllWorkList } from "./all-work-list";

// Màn "Tất cả việc" (OGS-141, client): bộ lọc + lối tắt + Người | Agent AI + nhóm theo, đồng bộ lên URL (replaceState — không tải lại
// trang); danh sách + số đếm do máy chủ tính (getAllWork). Mỗi lần 100 dòng, "Xem thêm" nối tiếp.

interface Data {
  today: string;
  rows: AllWorkRow[];
  hasMore: boolean;
  counts: AllWorkCounts;
}

type Load = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

const SHORTCUT_ICON: Record<AllWorkShortcut, typeof UserX> = { unassigned: UserX, overdue: AlertTriangle, today: CalendarClock };

function toData(page: AllWorkPage, fallback: AllWorkCounts | null): Data | null {
  const counts = page.counts ?? fallback;
  return counts ? { today: page.today, rows: page.rows, hasMore: page.hasMore, counts } : null;
}

export function AllWorkView({
  initialQuery,
  initialPage,
  initialError,
  options,
}: {
  initialQuery: AllWorkQuery;
  initialPage: AllWorkPage | null;
  initialError: string | null;
  options: AllWorkOptions;
}) {
  const t = useTranslations("components.allWork.allWorkView");
  const tStatus = useTranslations("common.workStatus");
  const fmt = useFormat();
  const [query, setQuery] = useState<AllWorkQuery>(initialQuery);
  const [data, setData] = useState<Data | null>(initialPage ? toData(initialPage, null) : null);
  const [load, setLoad] = useState<Load>(initialError ? { status: "error", message: initialError } : { status: "ready" });
  const [loadingMore, setLoadingMore] = useState(false);
  const requestRef = useRef(0);
  const agentIds = useMemo(() => new Set(options.assignees.filter((a) => a.isAgent).map((a) => a.id)), [options.assignees]);

  const fetchFirst = useCallback((next: AllWorkQuery) => {
    const request = ++requestRef.current;
    setLoad({ status: "loading" });
    getAllWork({ query: allWorkQueryString(next), offset: 0 })
      .then((page) => {
        if (request !== requestRef.current) return;
        setData(toData(page, null));
        setLoad({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) });
      });
  }, [t]);

  const changeQuery = useCallback(
    (next: AllWorkQuery) => {
      setQuery(next);
      const qs = allWorkQueryString(next);
      window.history.replaceState(null, "", qs ? `${ALL_WORK_PATH}?${qs}` : ALL_WORK_PATH);
      fetchFirst(next);
    },
    [fetchFirst],
  );

  const loadMore = useCallback(() => {
    if (!data || loadingMore) return;
    const request = requestRef.current;
    setLoadingMore(true);
    getAllWork({ query: allWorkQueryString(query), offset: data.rows.length })
      .then((page) => {
        if (request !== requestRef.current) return;
        setData((cur) => {
          if (!cur) return cur;
          const seen = new Set(cur.rows.map((r) => r.id));
          return { ...cur, rows: [...cur.rows, ...page.rows.filter((r) => !seen.has(r.id))], hasMore: page.hasMore };
        });
      })
      // Lỗi khi tải thêm: giữ các dòng đang hiện, báo bằng toast (bấm lại "Xem thêm" để thử lại).
      .catch((err: unknown) => toast.error(actionErrorMessage(err, t("khongTaiDuoc"))))
      .finally(() => setLoadingMore(false));
  }, [data, loadingMore, query, t]);

  const set = <K extends keyof AllWorkQuery>(key: K) => (value: AllWorkQuery[K]) => changeQuery({ ...query, [key]: value });

  const assigneeOptions = useMemo(
    () => [{ value: NONE, label: t("chuaGan") }, ...options.assignees.map((a) => ({ value: a.id, label: a.isAgent ? `${a.name} · ${t("ai")}` : a.name }))],
    [options.assignees, t],
  );
  const customerOptions = useMemo(
    () => [{ value: NONE, label: t("khongCoKhachHang") }, ...options.customers.map((c) => ({ value: c.id, label: c.name }))],
    [options.customers, t],
  );
  const projectOptions = useMemo(
    () => [{ value: NONE, label: t("khongCoDuAn") }, ...options.projects.map((p) => ({ value: p.id, label: p.hint ? `${p.name} · ${p.hint}` : p.name }))],
    [options.projects, t],
  );
  const spaceOptions = useMemo(() => options.spaces.map((s) => ({ value: s.id, label: s.name })), [options.spaces]);
  // OGS-145: lọc theo 1 freelancer (cả freelancer đã ẩn — việc cũ vẫn lọc được).
  const freelancerOptions = useMemo(
    () => [
      { value: "all", label: t("moiFreelancer") },
      ...options.freelancers.map((f) => ({ value: f.id, label: f.archived ? `${f.name} (${t("daAn")})` : f.name })),
    ],
    [options.freelancers, t],
  );
  const statusOptions = useMemo(() => ALL_WORK_STATUSES.map((s) => ({ value: s, label: tStatus(s) })), [tStatus]);
  const dueOptions = [
    { value: "all", label: t("moiHan") },
    { value: "today", label: t("homNay") },
    { value: "overdue", label: t("quaHan") },
    { value: "week", label: t("tuanNay") },
  ];
  const groupOptions = [
    { value: "none", label: t("khongNhom") },
    { value: "assignee", label: t("nguoiLam") },
    { value: "customer", label: t("khachHang") },
  ];
  const shortcutLabel: Record<AllWorkShortcut, string> = { unassigned: t("chuaGanNguoi"), overdue: t("quaHan"), today: t("hanHomNay") };

  const sections = useMemo(() => (data ? sectionsOf(data.rows, query.group, data.counts.groups) : []), [data, query.group]);
  const filtered = allWorkFilterCount(query) > 0;

  let body;
  if (load.status === "loading") body = <ScreenLoading variant="table" rows={8} label={t("dangTai")} />;
  else if (load.status === "error" || !data) {
    body = <ScreenError title={t("khongTaiDuoc")} message={load.status === "error" ? load.message : undefined} onRetry={() => fetchFirst(query)} />;
  } else if (data.rows.length === 0) {
    // Đang lọc mà rỗng → "Không có kết quả" + Xoá bộ lọc; không lọc → "Chưa có dữ liệu" (OGS-167).
    body = filtered
      ? <ScreenNoResults title={t("khongCoViecNaoKhop")} onClear={() => changeQuery(clearAllWorkFilters(query))} />
      : <ScreenEmpty title={t("chuaCoViecDangMo")} hint={t("goiYChuaCoViec")} />;
  } else {
    body = (
      <>
        <AllWorkList sections={sections} group={query.group} today={data.today} agentIds={agentIds} />
        <div className="flex flex-col items-center gap-2 pt-2">
          <p className="text-[12px] tabular-nums text-slate-500" aria-live="polite">
            {t("dangHien", { shown: fmt.number(data.rows.length), total: fmt.number(data.counts.total) })}
          </p>
          {data.hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="inline-flex h-11 items-center rounded-lg border border-slate-200 bg-white px-5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 md:h-9"
            >
              {loadingMore ? t("dangTaiThem") : t("xemThem")}
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("loiTat")}>
        {(["unassigned", "overdue", "today"] as const).map((s) => {
          const Icon = SHORTCUT_ICON[s];
          const on = shortcutActive(query, s);
          const count = data?.counts.shortcuts[s];
          return (
            <button
              key={s}
              type="button"
              aria-pressed={on}
              data-all-work-shortcut={s}
              onClick={() => changeQuery(toggleShortcut(query, s))}
              className={cn(
                "inline-flex h-11 items-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold transition-colors md:h-10",
                on ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
              )}
            >
              <Icon size={15} aria-hidden className={s === "overdue" ? "text-red-500" : s === "today" ? "text-amber-600" : "text-slate-500"} />
              {shortcutLabel[s]}
              <span className={cn("rounded-full px-2 text-[12px] tabular-nums", on ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700")}>
                {count === undefined ? "–" : fmt.number(count)}
              </span>
            </button>
          );
        })}
      </div>

      <AssigneeKindSwitch
        value={query.kind}
        onChange={(kind: AssigneeKind) => changeQuery({ ...query, kind })}
        counts={data?.counts.kinds ?? { people: 0, agent: 0, all: 0 }}
      />

      {/* Điện thoại (OGS-261): lưới 2 cột — ô chọn 2 ô một hàng, Xóa bộ lọc hàng cuối bên trái. */}
      <div className={cn("flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)} data-all-work-filters>
        <MobileFilterCell>
          <MultiSelectFilter label={t("nguoiLam")} options={assigneeOptions} selected={query.assignee} onChange={set("assignee")} searchPlaceholder={t("timNguoi")} />
        </MobileFilterCell>
        <MobileFilterCell>
          <MultiSelectFilter label={t("khachHang")} options={customerOptions} selected={query.customer} onChange={set("customer")} searchPlaceholder={t("timKhach")} />
        </MobileFilterCell>
        <MobileFilterCell>
          <MultiSelectFilter label={t("duAn")} options={projectOptions} selected={query.project} onChange={set("project")} searchPlaceholder={t("timDuAn")} />
        </MobileFilterCell>
        <MobileFilterCell>
          <MultiSelectFilter label={t("khongGian")} options={spaceOptions} selected={query.space} onChange={set("space")} />
        </MobileFilterCell>
        {(options.freelancers.length > 0 || query.freelancer) && (
          <MobileFilterCell>
            <CustomSelect
              variant="filter"
              label={t("freelancer")}
              allValue="all"
              value={query.freelancer ?? "all"}
              options={freelancerOptions}
              alwaysSearchable
              onChange={(v) => changeQuery({ ...query, freelancer: v === "all" ? null : v })}
            />
          </MobileFilterCell>
        )}
        <MobileFilterCell>
          <MultiSelectFilter
            label={t("trangThai")}
            options={statusOptions}
            selected={query.status}
            onChange={(next) => changeQuery({ ...query, status: ALL_WORK_STATUSES.filter((s) => next.includes(s)) as WorkItemStatus[] })}
          />
        </MobileFilterCell>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("han")}
            allValue="all"
            value={query.due ?? "all"}
            options={dueOptions}
            onChange={(v) => changeQuery({ ...query, due: v === "all" ? null : (v as AllWorkDue) })}
          />
        </MobileFilterCell>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("nhomTheo")}
            allValue="none"
            value={query.group}
            options={groupOptions}
            onChange={(v) => changeQuery({ ...query, group: v as AllWorkGroup })}
          />
        </MobileFilterCell>
        {filtered && (
          <div className={MOBILE_FILTER.actions}>
            <button
              type="button"
              onClick={() => changeQuery(clearAllWorkFilters(query))}
              className="inline-flex h-8 items-center rounded-md px-2 text-[13px] font-medium text-blue-700 hover:bg-blue-50"
            >
              {t("xoaBoLoc")}
            </button>
          </div>
        )}
      </div>
      {query.status.length === 0 && <p className="text-[12px] text-slate-500">{t("khongTinhViecXong")}</p>}

      {body}
    </div>
  );
}
