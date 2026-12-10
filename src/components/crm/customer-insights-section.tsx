"use client";

// Thẻ "Insight KH" (EXC-2291 mục 7): chỉ xem, mới nhất lên đầu. Insight thêm từ nút Gửi phản hồi góc phải; lưu xong ở đó
// thì thẻ tự nạp lại nếu đang mở đúng khách (CUSTOMER_INSIGHT_CREATED_EVENT). Nạp riêng với thông tin khách: lỗi phần này
// không làm hỏng phần khác của trang. OGS-16: popup Kanban đã bỏ → thẻ chuyển sang trang chi tiết khách.

import { useCallback, useEffect, useState } from "react";
import { listCustomerInsights, type CustomerInsightItem } from "@/actions/crm-customer-insights";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CollapsibleCard } from "@/components/sales/customer/customer-ui";
import { CUSTOMER_INSIGHT_CREATED_EVENT, INSIGHT_EMPTY, formatInsightDate } from "@/lib/crm/customer-insight-model";
import { useTranslations } from "next-intl";

type State = { status: "loading" } | { status: "error" } | { status: "ready"; items: CustomerInsightItem[] };

export function CustomerInsightsCard({ customerId }: { customerId: string }) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.crm.customerInsightsSection");
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let stale = false;
    setState((s) => (s.status === "ready" && attempt > 0 ? s : { status: "loading" }));
    listCustomerInsights(customerId)
      .then((items) => { if (!stale) setState({ status: "ready", items }); })
      .catch(() => { if (!stale) setState({ status: "error" }); });
    return () => { stale = true; };
  }, [customerId, attempt]);

  useEffect(() => {
    const onCreated = (e: Event) => {
      if ((e as CustomEvent<string>).detail === customerId) reload();
    };
    window.addEventListener(CUSTOMER_INSIGHT_CREATED_EVENT, onCreated);
    return () => window.removeEventListener(CUSTOMER_INSIGHT_CREATED_EVENT, onCreated);
  }, [customerId, reload]);

  const count = state.status === "ready" && state.items.length > 0 ? state.items.length : null;

  return (
    <CollapsibleCard id="insights" title={t("insightKH")} icon={<Icon name="note" size={14} />} meta={count} mobileCollapsed bodyClassName="px-4 pb-3 pt-0">
      {state.status === "loading" ? (
        <div className="space-y-2 px-1" aria-busy="true" aria-label={t("dangTaiInsight")}>
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className="space-y-1.5 rounded-md border border-slate-100 p-2.5">
              <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : state.status === "error" ? (
        <p role="alert" className="px-1 py-1 text-[13px] text-slate-700">
          <button type="button" onClick={() => { setState({ status: "loading" }); reload(); }} className="font-medium text-blue-600 hover:underline">
            {tlLibText("INSIGHT_LOAD_FAILED")}
          </button>
        </p>
      ) : state.items.length === 0 ? (
        <p className="px-1 py-1 text-[13px] text-slate-500">{tlLibText("INSIGHT_EMPTY")}</p>
      ) : (
        <ul className="space-y-2 px-1">
          {state.items.map((it) => (
            <li key={it.id} className="rounded-md border border-slate-200 px-3 py-2">
              <div className="break-words text-[13px] font-semibold text-slate-900">{it.title}</div>
              {it.description && (
                <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700">{it.description}</p>
              )}
              <div className="mt-1.5 text-[11px] text-slate-500">
                {it.createdByName} · {formatInsightDate(it.createdAt)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </CollapsibleCard>
  );
}
