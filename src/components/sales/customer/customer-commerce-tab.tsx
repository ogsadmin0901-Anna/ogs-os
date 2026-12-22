"use client";

// Tab "Vận hành thương mại" của hồ sơ khách (OGS-210): 3 loại hồ sơ vận hành (E-commerce · Social/DTC · Cross-border) của khách đang xem,
// dùng lại bảng / ngăn chi tiết / form của /commerce (CommerceOpsTab — kèm nút "Áp mẫu quy trình" chọn sẵn khách). Loại đang xem nằm trên
// URL (?ops=), mặc định E-commerce. Dữ liệu + quyền: getCustomerCommerceOps (máy chủ kiểm vai + commerce.view).

import { CommerceLocaleProvider, useCommerceT } from "@/components/commerce/commerce-locale";
import { CommerceOpsTab } from "@/components/commerce/commerce-ops-tab";
import { useUrlState } from "@/hooks/use-url-state";
import { COMMERCE_TABS, parseCommerceTab, type CommerceTab } from "@/lib/commerce/commerce-catalog";
import type { CommerceLocale } from "@/lib/commerce/commerce-i18n";
import type { OpsRecordRow } from "@/lib/commerce/commerce-ops-types";
import type { UrlCodec } from "@/lib/url-state-model";
import { CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

const opsCodec: UrlCodec<CommerceTab> = {
  keys: ["ops"],
  parse: (params) => parseCommerceTab(params.get("ops") ?? undefined),
  write: (tab) => new URLSearchParams(tab === "ecommerce" ? {} : { ops: tab }),
};

export function CustomerCommerceTab(props: { customerId: string; rows: Record<CommerceTab, OpsRecordRow[]>; canManage: boolean; locale: CommerceLocale }) {
  return (
    <CommerceLocaleProvider locale={props.locale}>
      <CommerceBody {...props} />
    </CommerceLocaleProvider>
  );
}

function CommerceBody({ customerId, rows, canManage }: { customerId: string; rows: Record<CommerceTab, OpsRecordRow[]>; canManage: boolean }) {
  const tr = useTranslations("components.sales.customer.customerCommerceTab");
  const { t } = useCommerceT();
  const [active, setActive] = useUrlState<CommerceTab>(opsCodec);
  return (
    <div className="min-w-0 space-y-3">
      <div className={`${CARD} px-4 py-3`}>
        <h2 className="text-[14px] font-semibold text-slate-900">{tr("title")}</h2>
        <p className="text-[12px] text-slate-500">{tr("moTa")}</p>
        <div role="tablist" aria-label={tr("loaiHoSo")} className="mt-2.5 flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {COMMERCE_TABS.map((x) => {
            const on = x.key === active;
            return (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setActive(x.key)}
                className={cn(
                  "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-[12px] font-semibold transition-colors",
                  FOCUS_RING,
                  on ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50",
                )}
              >
                {t(x.labelKey)}
                <span className={cn("tabular-nums", on ? "text-blue-600" : "text-slate-500")}>{rows[x.key].length}</span>
              </button>
            );
          })}
        </div>
      </div>
      <CommerceOpsTab key={active} tab={active} rows={rows[active]} canManage={canManage} filtered={false} clearFiltersHref="" customer={{ id: customerId }} />
    </div>
  );
}
