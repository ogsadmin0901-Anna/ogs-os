"use client";

import { Filter, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CEO_DIMS, type CeoLinkView } from "@/lib/ceo/ceo-tasks-model";
import { cn } from "@/lib/utils";
import { MT_FOCUS } from "./work-v3-style";

// OGS-342 — chip «Lọc từ CEO · Xoá lọc» của trang Công việc khi mở bằng link của Tab 5 Hiệu suất công việc: ghi số đang lọc, PIC / Khách /
// Dự án, khoảng hạn và số việc (= số trên tab). Không thêm ô lọc nào vào Công việc V3; Xoá lọc bỏ mọi tham số CEO.

const dmy = (ymd: string) => ymd.split("-").reverse().join("/");

export function CeoLinkChip({
  view,
  loaded,
  onClear,
  disabled,
}: {
  view: CeoLinkView;
  /** Số việc màn đã nạp được (trang Công việc áp quyền của chính nó — có thể ít hơn `view.total`). */
  loaded: number;
  onClear: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations("components.myTasks.ceoLink");
  const { filter, names } = view;
  const parts = [t(`metric.${filter.metric}`)];
  for (const dim of CEO_DIMS) {
    if (filter[dim] === null) continue;
    const name = names[dim];
    parts.push(t(`dim.${dim}`, { name: name ?? (filter[dim] === "none" ? t(`none.${dim}`) : t("khongRoTen")) }));
  }
  if (filter.range) parts.push(t("han", { from: dmy(filter.range.from), to: dmy(filter.range.to) }));
  const hidden = Math.max(0, view.total - loaded);
  return (
    <div
      role="status"
      className="mt-[13px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[12px] border border-[#cfe0cf] bg-[#f2f8ee] px-4 py-[10px] text-[13px] text-[#23412f]"
      data-ceo-link-chip={filter.metric}
    >
      <Filter size={14} aria-hidden className="shrink-0 text-[#3b795e]" />
      <strong className="font-bold">{t("loc")}</strong>
      <span aria-hidden>·</span>
      <span className="min-w-0">{parts.join(" · ")}</span>
      <span aria-hidden>·</span>
      <span className="font-semibold tabular-nums" data-ceo-link-total={view.total}>
        {t("soViec", { count: view.total })}
      </span>
      {hidden > 0 && <span className="text-[12px] text-[#7a5a1e]">{t("anBot", { count: hidden })}</span>}
      {view.capped && <span className="text-[12px] text-[#7a5a1e]">{t("vuotTran")}</span>}
      <button
        type="button"
        onClick={onClear}
        disabled={disabled}
        className={cn(
          "ml-auto inline-flex min-h-8 shrink-0 items-center gap-1 rounded text-[13px] font-bold text-[#23623d] hover:underline disabled:opacity-60 max-[900px]:min-h-11",
          MT_FOCUS,
        )}
        data-ceo-link-clear
      >
        <X size={14} aria-hidden />
        {t("xoaLoc")}
      </button>
    </div>
  );
}
