"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useTranslations } from "next-intl";

// Sơ đồ tổ chức (OGS-21) — trạng thái lỗi khi tải dữ liệu.
export default function HrOrgError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("app.dashboard.hr.org.error");
  useEffect(() => {
    console.error("[hr/org] lỗi tải sơ đồ tổ chức:", error);
  }, [error]);
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-14 text-center" role="alert">
      <p className="text-[14px] font-medium text-slate-800">{t("khongTaiDuocSoDo")}</p>
      <p className="text-[13px] text-slate-500">{t("vuiLongThuLaiNeu")}</p>
      <Button variant="outline" size="sm" onClick={() => reset()}>
        {t("thuLai")}
      </Button>
    </div>
  );
}
