import { Construction } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { V63NavKey } from "@/lib/app-shell/v63-nav-model";

// Trang tạm "Đang xây dựng" (OGS-166) cho mục menu V6.3 chưa có trang thật (W01, W02, W34, W35, Commercial Operations,
// Bản đồ module; Chấm công & OT có trang thật từ OGS-194). Trang gọi requirePermissionOrForbidden TRƯỚC khi render (trang tạm vẫn kiểm quyền ở máy chủ).

export async function UnderConstruction({ navKey }: { navKey: V63NavKey }) {
  const t = await getTranslations("components.os.underConstruction");
  const tNav = await getTranslations("common.v63Nav.label");
  return (
    <section data-screen-state="under-construction" className="flex min-h-[50vh] flex-col items-center justify-center px-6 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <Construction size={26} aria-hidden />
      </div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900">{tNav(navKey)}</h1>
      <p className="mt-2 max-w-md text-[14px] text-slate-500">{t("message")}</p>
    </section>
  );
}
