import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { getSpaces } from "@/actions/spaces";
import { ScreenEmpty } from "@/components/screen-state";
import { SectionCard } from "@/components/os/os-ui";
import { isHiddenSpaceType } from "@/lib/space-types";
import { appNavItem, localizedNavItem, spaceSectionHref, spacesFor } from "@/lib/app-shell/app-nav-model";
import { getTranslations } from "next-intl/server";

/**
 * Trang /crm (01) và /projects (02) — OGS-71. 01: sidebar trỏ thẳng vào space CRM đầu tiên, trang này chỉ gặp khi chưa thuộc space
 * CRM nào hoặc gõ thẳng đường dẫn. 02 (OGS-149): người có ≥ 2 space có dự án (Scrum + CRM, vd Clients) bấm mục 02 là tới đây — danh
 * sách space (tên + loại) để chọn; đúng 1 space thì sidebar mở thẳng space đó. Không có space nào → "Chưa có không gian".
 * Không redirect() trong page (layout đã stream — xem next.config.ts).
 */
export async function SpaceEntry({ navKey }: { navKey: "crm" | "projects" }) {
  const t = await getTranslations("components.os.spaceEntry");
  const spaces = await getSpaces().catch(() => []);
  const list = spacesFor(
    navKey,
    spaces.filter((s) => !isHiddenSpaceType(s.type)).map((s) => ({ id: s.id, name: s.name, type: s.type })),
  );
  const tNav = await getTranslations("common.nav");
  const item = localizedNavItem(appNavItem(navKey), tNav);
  if (list.length === 0) {
    return (
      <ScreenEmpty
        icon={<FolderOpen size={22} />}
        title={t("chuaCoSpace")}
        hint={
          navKey === "crm"
            ? t("banChuaThuocSpaceCRM")
            : t("banChuaThuocSpaceDu")
        }
      />
    );
  }
  return (
    <SectionCard title={t("chonSpace")} subtitle={t("theoTungSpaceChonSpace", { label: item.label })}>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((s) => (
          <li key={s.id}>
            <Link
              href={spaceSectionHref(navKey, s.id)}
              className="flex h-10 items-center gap-2 rounded-md border border-[#E5EAE6] bg-[#F3F6F4] px-3 text-[13px] font-semibold text-[#1A2B20] hover:border-[#1E3A2B]/30"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1E3A2B] text-[10px] font-bold text-white">
                {s.name.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="shrink-0 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                {t.has(`loai_${s.type}`) ? t(`loai_${s.type}`) : s.type}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
