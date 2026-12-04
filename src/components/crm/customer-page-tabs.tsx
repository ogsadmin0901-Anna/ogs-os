"use client";

// Trang Khách hàng (EXC-2178, EXC-2191 — góp ý binh.lt 02/12): thanh tab "Khách hàng | B2B" + nhóm nút kiểu xem
// "Danh sách | Sheet | Kanban". Kanban nạp dữ liệu riêng ở server → vào / ra Kanban (và đổi tab khi đang ở Kanban) đi qua
// đường dẫn, giữ mọi bộ lọc; Danh sách ↔ Sheet và Khách hàng ↔ B2B khi đang ở danh sách thì đổi ngay ở trình duyệt.
// EXC-2219: thêm "Bản đồ" ngay cạnh Kanban (?view=map) — theo tab đang mở như Kanban, đổi tab vẫn ở Bản đồ.
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Kanban, List, MapPinned, Sheet } from "lucide-react";
import { CUSTOMER_LIST_TABS, customerPageSearch, customerPageViews, type CustomerListTab, type CustomerPageView } from "@/lib/crm/customer-profile";

function useReplaceSearch() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (patch: Parameters<typeof customerPageSearch>[1]) => {
    const search = customerPageSearch(window.location.search, patch);
    startTransition(() => router.replace(`${window.location.pathname}${search}`, { scroll: false }));
  };
  return { pending, go };
}

export function CustomerPageTabs({ active, counts, onListTab }: {
  active: CustomerListTab;
  /** Số khách của tab Khách hàng / B2B; null = không hiện số. */
  counts: Record<CustomerListTab, number> | null;
  /** Đang ở danh sách: đổi tab ngay trên trình duyệt. Không truyền (đang ở Kanban) → nạp lại theo đường dẫn. */
  onListTab?: (tab: CustomerListTab) => void;
}) {
  const { pending, go } = useReplaceSearch();

  function open(tab: CustomerListTab) {
    if (tab === active) return;
    if (onListTab) onListTab(tab);
    else go({ tab });
  }

  return (
    <div role="tablist" aria-label="Loại danh sách" aria-busy={pending || undefined}
      className={`flex items-center gap-4 border-b border-slate-200 ${pending ? "opacity-70" : ""}`}>
      {CUSTOMER_LIST_TABS.map((t) => {
        const on = t.value === active;
        const count = counts ? counts[t.value] : null;
        return (
          <button key={t.value} type="button" role="tab" aria-selected={on} onClick={() => open(t.value)}
            className={`-mb-px flex h-9 items-center gap-1.5 border-b-2 px-1 text-[13px] font-semibold transition-colors ${
              on ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}>
            {t.label}
            {count !== null && (
              <span className={`rounded-full px-1.5 text-[11px] font-medium ${on ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}>{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const VIEW_ICON = { list: List, sheet: Sheet, kanban: Kanban, map: MapPinned } as const;
const isListView = (v: CustomerPageView): v is "list" | "sheet" => v === "list" || v === "sheet";

/**
 * Nhóm nút kiểu xem. Sheet chỉ trên máy tính (EXC-2027 mục 7: dưới 768px ẩn nút Sheet). Danh sách / Sheet khi đang ở
 * danh sách → `onListView` (đổi ngay); còn lại đi qua đường dẫn.
 */
export function CustomerViewSwitch({ active, canKanban, hasSheet, onListView }: {
  active: CustomerPageView;
  canKanban: boolean;
  hasSheet: boolean;
  onListView?: (view: "list" | "sheet") => void;
}) {
  const { pending, go } = useReplaceSearch();
  const views = customerPageViews({ canKanban, hasSheet });
  if (views.length < 2) return null;

  function open(view: CustomerPageView) {
    if (view === active) return;
    if (isListView(view) && isListView(active) && onListView) onListView(view);
    else go({ view });
  }

  return (
    <div role="group" aria-label="Kiểu xem" aria-busy={pending || undefined}
      className={`inline-flex h-7 items-center rounded-md border border-slate-200 bg-white p-0.5 ${pending ? "opacity-70" : ""}`}>
      {views.map(({ value, label }) => {
        const on = value === active;
        const Icon = VIEW_ICON[value];
        return (
          <button key={value} type="button" aria-pressed={on} onClick={() => open(value)}
            className={`${value === "sheet" ? "hidden md:flex" : "flex"} h-full items-center gap-1 rounded px-2 text-[12px] font-medium transition-colors ${
              on ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-800"
            }`}>
            <Icon size={13} aria-hidden /> {label}
          </button>
        );
      })}
    </div>
  );
}
