import { Construction } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { V63NavKey } from "@/lib/app-shell/v63-nav-model";

// Trang tạm "Đang xây dựng" (OGS-166) cho mục menu V6.3 chưa có trang thật (W01, W02, W34, W35, Commercial Operations,
// Bản đồ module; Chấm công & OT có trang thật từ OGS-194). Trang gọi requirePermissionOrForbidden TRƯỚC khi render (trang tạm vẫn kiểm quyền ở máy chủ).
// OGS-214: dùng cả cho tab chưa có nội dung (Lịch, Chấm công & OT, Hệ thống, Gửi góp ý, Team của tôi) — truyền `title` (tên tab đã
// dịch) thay `navKey`; `tab` = nằm dưới thanh tab (tiêu đề h2, khung thấp hơn).

type Props = { tab?: boolean } & ({ navKey: V63NavKey; title?: never } | { title: string; navKey?: never });

export async function UnderConstruction({ navKey, title, tab = false }: Props) {
  const t = await getTranslations("components.os.underConstruction");
  const tNav = await getTranslations("common.v63Nav.label");
  const Heading = tab ? "h2" : "h1";
  return (
    <section
      data-screen-state="under-construction"
      className={tab ? "flex min-h-[40vh] flex-col items-center justify-center px-4 py-10 text-center" : "flex min-h-[50vh] flex-col items-center justify-center px-6 text-center"}
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-os-page text-os-muted">
        <Construction size={26} aria-hidden />
      </div>
      <Heading className="text-xl font-bold tracking-tight text-os-ink">{title ?? tNav(navKey!)}</Heading>
      <p className="mt-2 max-w-md text-[14px] text-os-muted">{t("message")}</p>
    </section>
  );
}
