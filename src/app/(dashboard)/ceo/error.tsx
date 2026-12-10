"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

// Tổng quan CEO — lỗi + Thử lại (OGS-36). Thử lại = tải lại dữ liệu máy chủ của đúng URL (giữ kỳ, bộ lọc, trang).
export default function CeoError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("app.dashboard.ceo.error");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    console.error("[ceo] route error:", error);
  }, [error]);

  return (
    <div role="alert" className="flex min-h-[50vh] flex-col items-center justify-center text-center">
      <h1 className="text-xl font-bold tracking-tight text-slate-900">{t("khongTaiDuocSoLieu")}</h1>
      <p className="mt-2 max-w-md text-[14px] text-slate-500">{t("coLoiKhiDocDu")}</p>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
        className="mt-6 inline-flex h-10 items-center rounded-lg bg-blue-600 px-5 text-[13px] font-medium text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
      >
        {pending ? t("dangThuLai") : t("thuLai")}
      </button>
    </div>
  );
}
