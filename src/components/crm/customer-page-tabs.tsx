"use client";

// Nhóm nút kiểu xem của trang Khách hàng: "Danh sách | Sheet" (EXC-2027). OGS-16: bỏ tab "Khách hàng | B2B", kiểu xem
// Kanban và Bản đồ — 2 kiểu còn lại đổi ngay trên trình duyệt, không nạp lại trang.
import { List, Sheet } from "lucide-react";
import { customerPageViews, type CustomerPageView } from "@/lib/crm/customer-profile";
import { useTranslations } from "next-intl";

const VIEW_ICON = { list: List, sheet: Sheet } as const;

/** Nhóm nút kiểu xem. Sheet chỉ trên máy tính (EXC-2027 mục 7: dưới 768px ẩn nút Sheet). */
export function CustomerViewSwitch({ active, hasSheet, onChange }: {
  active: CustomerPageView;
  hasSheet: boolean;
  onChange: (view: CustomerPageView) => void;
}) {
  const t = useTranslations("components.crm.customerPageTabs");
  const views = customerPageViews({ hasSheet });
  if (views.length < 2) return null;

  return (
    <div role="group" aria-label={t("kieuXem")} className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white p-0.5">
      {views.map(({ value }) => {
        const on = value === active;
        const Icon = VIEW_ICON[value];
        return (
          <button key={value} type="button" aria-pressed={on} onClick={() => !on && onChange(value)}
            className={`${value === "sheet" ? "hidden md:flex" : "flex"} h-full items-center gap-1 rounded px-2 text-[12px] font-medium transition-colors ${
              on ? "bg-slate-100 text-slate-900" : "text-slate-500 hover:text-slate-800"
            }`}>
            <Icon size={13} aria-hidden /> {t(value === "sheet" ? "viewSheet" : "viewList")}
          </button>
        );
      })}
    </div>
  );
}
