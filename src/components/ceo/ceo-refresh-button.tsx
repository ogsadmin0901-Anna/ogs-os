"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

// Nút «Làm mới» DÙNG CHUNG ở phần đầu cả 7 tab Tổng quan CEO (OGS-380 — gộp các nút viết riêng của từng tab, kiểu theo tab Dòng tiền &
// Công nợ OGS-361): máy chủ vẽ lại tab với số mới, giữ kỳ / bộ lọc trên URL. Tab Mục tiêu kinh doanh: thông số kịch bản đang kéo dở (chưa
// lưu) vẫn giữ vì router.refresh không dựng lại state phía máy (plan-screen.tsx).

export function CeoRefreshButton() {
  const t = useTranslations("components.ceo.tabHero");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      aria-busy={pending || undefined}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] border border-[#dce5dc] bg-white px-3 text-[14px] font-semibold text-[#172b25] hover:bg-[#f7faf5] disabled:opacity-60"
      data-ceo-refresh
    >
      <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
      {t("lamMoi")}
    </button>
  );
}
