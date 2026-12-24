"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft, SearchX } from "lucide-react";
import { useTranslations } from "next-intl";
import { hasPreviousPage } from "@/components/breadcrumb";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { cn } from "@/lib/utils";

// OGS-242: nút "← Quay lại" của màn việc gọn — cùng luật nút Quay lại chung (OGS-63 / OGS-241): trong phiên có trang trước → quay lại
// đúng trang đó (giữ bộ lọc); mở thẳng bằng link → Việc của tôi.

export function MyWorkItemBackButton({ className }: { className?: string }) {
  const t = useTranslations("components.myWorkItem");
  const router = useRouter();
  return (
    <button type="button" data-back-button
      onClick={() => (hasPreviousPage() ? router.back() : router.push(MY_WORK_HREF))}
      className={cn(
        "inline-flex h-11 shrink-0 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-[14px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 sm:h-9 sm:text-[13px]",
        className,
      )}>
      <ArrowLeft size={14} aria-hidden />
      {t("quayLai")}
    </button>
  );
}

/** Không tìm thấy việc / không có quyền xem — cùng 1 câu, không lộ việc có tồn tại hay không (mục 7, AC5). */
export function MyWorkItemUnavailable() {
  const t = useTranslations("components.myWorkItem");
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-12 text-center" data-my-work-unavailable>
      <SearchX size={28} className="text-slate-400" aria-hidden />
      <p className="max-w-sm text-[14px] font-medium text-slate-700">{t("khongTimThay")}</p>
      <MyWorkItemBackButton />
    </div>
  );
}
