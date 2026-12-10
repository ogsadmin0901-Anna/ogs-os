import Link from "next/link";
import { FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { ACTIVITY_SECTIONS, customerProfileHref, type ActivitySection } from "@/lib/crm/customer-profile-model";
import { useTranslations } from "next-intl";

// Mục con của tab Hoạt động (OGS-58, ?section=): Dòng thời gian · Hoạt động · Bình luận · Lịch sử thay đổi — gom 4 tab cũ,
// nội dung giữ nguyên. Đổi mục = đổi URL (Quay lại của trình duyệt về mục trước). Không "use client".

export function CustomerActivitySections({ base, active, counts }: { base: string; active: ActivitySection; counts: Partial<Record<ActivitySection, number>> }) {
  const tlActivitySection = useTranslations("common.activitySection");
  const tlCustomerActivitySection = useTranslations("common.customerActivitySection");
  const t = useTranslations("components.sales.customer.customerActivitySections");
  return (
    <nav aria-label={t("mucCuaTabHoatDong")} className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
      {ACTIVITY_SECTIONS.map((o) => ({ ...o, label: tlActivitySection(o.key) })).map((o) => ({ ...o, label: tlCustomerActivitySection(o.key) })).map((o) => ({ ...o, label: tlCustomerActivitySection(o.key) })).map((s) => {
        const on = s.key === active;
        const count = counts[s.key];
        return (
          <Link
            key={s.key}
            href={customerProfileHref(base, "activity", { section: s.key })}
            scroll={false}
            aria-current={on ? "page" : undefined}
            className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
              on ? "bg-white text-blue-700 shadow-sm ring-1 ring-slate-200" : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
            }`}
          >
            {s.label}
            {count != null && count > 0 && <span className={`tabular-nums ${on ? "text-blue-600" : "text-slate-500"}`}>{count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
