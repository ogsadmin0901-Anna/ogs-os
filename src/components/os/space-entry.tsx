import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { getSpaces } from "@/actions/spaces";
import { ScreenEmpty } from "@/components/screen-state";
import { SectionCard } from "@/components/os/os-ui";
import { isHiddenSpaceType } from "@/lib/space-types";
import { appNavItem, localizedNavItem, spaceEntryHref, spacesFor } from "@/lib/app-shell/app-nav-model";
import { getTranslations } from "next-intl/server";

/**
 * Trang /crm (01) và /projects (02) — OGS-71. Sidebar đã trỏ thẳng vào space đầu tiên người xem có, nên trang này chỉ gặp khi
 * người xem không thuộc space nào đúng loại (→ "Chưa có space") hoặc gõ thẳng đường dẫn (→ danh sách space để chọn).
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
              href={spaceEntryHref(navKey, [s])}
              className="flex h-10 items-center gap-2 rounded-md border border-[#E5EAE6] bg-[#F3F6F4] px-3 text-[13px] font-semibold text-[#1A2B20] hover:border-[#1E3A2B]/30"
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1E3A2B] text-[10px] font-bold text-white">
                {s.name.charAt(0).toUpperCase()}
              </span>
              <span className="truncate">{s.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
