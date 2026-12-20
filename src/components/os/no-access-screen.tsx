import Link from "next/link";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

// Màn "Không có quyền" (OGS-166): hiện ngay tại link ngoài quyền / link tới bản ghi không tồn tại. CHỈ có câu chung + nút về Trang chủ —
// không tên, mã hay số liệu của bản ghi nào (HTML lẫn tiêu đề tab). Dùng ở src/app/forbidden.tsx (HTTP 403, mở thẳng link) và
// src/app/(dashboard)/forbidden.tsx (chuyển trang trong app, giữ khung menu).

export function NoAccessScreen({ fullPage = false }: { fullPage?: boolean }) {
  const t = useTranslations("components.os.noAccess");
  return (
    <section
      role="alert"
      data-screen-state="no-access"
      className={cn("flex flex-col items-center justify-center px-6 text-center", fullPage ? "min-h-dvh bg-os-page" : "min-h-[60vh]")}
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <Lock size={26} aria-hidden />
      </div>
      <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-400">403</p>
      <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">{t("title")}</h1>
      <Link
        href="/"
        className="mt-6 inline-flex h-11 items-center gap-2 rounded-lg bg-os-primary px-5 text-[14px] font-medium text-white shadow-sm transition-colors hover:bg-os-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)] focus-visible:ring-offset-2"
      >
        {t("home")}
      </Link>
    </section>
  );
}
