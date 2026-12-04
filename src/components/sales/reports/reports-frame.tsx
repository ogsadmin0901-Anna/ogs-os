"use client";

import { createContext, useCallback, useContext, useId, useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseReportView, patchQuery, queryToParams, type ReportView } from "@/components/sales/reports/report-filters";

/** Người trong bộ lọc báo cáo (PIC / người mang lead). */
export interface ReportPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

// Khung trang Dashboard của space CRM (/spaces/<id>/dashboard): tab Khai thác KH | Công việc + nội dung (bộ lọc trên URL).
// Đổi tab / lọc = router.push trong transition: bộ lọc đổi ngay (optimistic), nội dung cũ mờ đi tới khi dữ liệu mới về
// (không nháy skeleton). Con bên dưới gọi useReportsNav() để lọc nhanh (vd bấm tên nhân viên).

type QueryPatch = Record<string, string | null | undefined>;

interface ReportsNav {
  navigate: (patch: QueryPatch) => void;
  pending: boolean;
  members: ReportPerson[];
  spaceName: string;
}

const ReportsNavContext = createContext<ReportsNav | null>(null);

export function useReportsNav(): ReportsNav {
  const ctx = useContext(ReportsNavContext);
  if (!ctx) throw new Error("useReportsNav phải nằm trong <ReportsFrame>");
  return ctx;
}

const TABS: { value: ReportView; label: string }[] = [
  { value: "lead", label: "Khai thác KH" },
  { value: "work", label: "Công việc" },
];

const SUBTITLE: Record<ReportView, string> = {
  lead: "Tình hình khai thác khách hàng theo kênh và người mang lead về · lead xếp theo Ngày nhận lead, phase theo stage hiện tại",
  work: "Sprint burndown, velocity, cumulative flow",
};

export function ReportsFrame({
  spaceId,
  spaceName,
  query,
  members,
  children,
}: {
  spaceId: string;
  spaceName: string;
  /** Query string hiện tại của trang (server đưa xuống). */
  query: string;
  members: ReportPerson[];
  children: ReactNode;
}) {
  const router = useRouter();
  const tabIdPrefix = useId();
  const [pending, startTransition] = useTransition();
  const [optimisticQuery, setOptimisticQuery] = useOptimistic(query);
  const base = `/spaces/${spaceId}/dashboard`;

  const navigate = useCallback(
    (patch: QueryPatch) => {
      const next = patchQuery(optimisticQuery, patch);
      startTransition(() => {
        setOptimisticQuery(next);
        router.push(next ? `${base}?${next}` : base, { scroll: false });
      });
    },
    [optimisticQuery, base, router, setOptimisticQuery],
  );

  const params = useMemo(() => queryToParams(optimisticQuery), [optimisticQuery]);
  const view = parseReportView(params);
  const nav = useMemo(() => ({ navigate, pending, members, spaceName }), [navigate, pending, members, spaceName]);

  return (
    <ReportsNavContext.Provider value={nav}>
      <div className="space-y-4">
        <header className="min-w-0">
          <h2 className="text-[17px] font-semibold text-slate-900">Dashboard</h2>
          <p className="text-[12px] text-slate-500">{SUBTITLE[view]}</p>
        </header>

        <div className="flex items-end gap-3 border-b border-slate-200">
          <div role="tablist" aria-label="Loại báo cáo" className="-mb-px flex gap-5">
            {TABS.map((t) => (
              <button
                key={t.value}
                id={`${tabIdPrefix}-${t.value}`}
                type="button"
                role="tab"
                aria-selected={view === t.value}
                aria-controls={`${tabIdPrefix}-panel`}
                data-testid={`report-tab-${t.value}`}
                onClick={() => view !== t.value && navigate({ view: t.value === "lead" ? null : t.value })}
                className={cn(
                  "border-b-2 px-0.5 pb-2 pt-1 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                  view === t.value ? "border-blue-600 text-blue-700" : "border-transparent text-slate-600 hover:text-slate-900",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span role="status" aria-live="polite" className="ml-auto inline-flex items-center gap-1.5 pb-2 text-[12px] text-slate-500">
            {pending && (
              <>
                <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
                Đang tải…
              </>
            )}
          </span>
        </div>

        <div
          id={`${tabIdPrefix}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabIdPrefix}-${view}`}
          aria-busy={pending}
          className={cn("min-w-0 transition-opacity duration-200 motion-reduce:transition-none", pending && "pointer-events-none opacity-60")}
        >
          {children}
        </div>
      </div>
    </ReportsNavContext.Provider>
  );
}
