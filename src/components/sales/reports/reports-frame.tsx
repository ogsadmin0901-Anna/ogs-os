"use client";

import { createContext, useCallback, useContext, useId, useMemo, useOptimistic, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { parseReportView, patchQuery, queryToParams, type ReportView } from "@/components/sales/reports/report-filters";
import { useTranslations } from "next-intl";

/** Người trong bộ lọc báo cáo (PIC / người mang lead). */
export interface ReportPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

// Khung trang Bảng tổng quan của space CRM (/spaces/<id>/dashboard): tab Khai thác khách hàng | Công việc + nội dung (bộ lọc trên URL).
// OGS-100: tiêu đề tiếng Việt "Tổng quan khách hàng" (tab Công việc: "Tổng quan công việc"), mô tả 1 câu ngắn.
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

const TABS: readonly ReportView[] = ["lead", "work"];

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
  const t = useTranslations("components.sales.reports.reportsFrame");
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
          <h2 className="text-[17px] font-semibold text-[var(--os-ink)]">{t(`tieuDe.${view}`)}</h2>
          <p className="text-[12px] text-slate-500">{t(`moTa.${view}`)}</p>
        </header>

        <div className="flex items-end gap-3 border-b border-slate-200">
          <div role="tablist" aria-label={t("loaiBaoCao")} className="-mb-px flex gap-5">
            {TABS.map((tab) => (
              <button
                key={tab}
                id={`${tabIdPrefix}-${tab}`}
                type="button"
                role="tab"
                aria-selected={view === tab}
                aria-controls={`${tabIdPrefix}-panel`}
                data-testid={`report-tab-${tab}`}
                onClick={() => view !== tab && navigate({ view: tab === "lead" ? null : tab })}
                className={cn(
                  "min-h-11 border-b-2 px-0.5 pb-2 pt-1 text-[14px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)]/40 md:min-h-0 md:text-[13px]",
                  view === tab ? "border-[var(--os-accent)] text-[var(--os-dark)]" : "border-transparent text-slate-600 hover:text-slate-900",
                )}
              >
                {t(`tab.${tab}`)}
              </button>
            ))}
          </div>
          <span role="status" aria-live="polite" className="ml-auto inline-flex items-center gap-1.5 pb-2 text-[12px] text-slate-500">
            {pending && (
              <>
                <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden />
                {t("dangTai")}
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
