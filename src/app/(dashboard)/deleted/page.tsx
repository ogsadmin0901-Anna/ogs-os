import Link from "next/link";
import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { listDeletedItems } from "@/actions/trash";
import { requireAuth } from "@/lib/require-auth";
import { canUseTrash } from "@/lib/trash/trash-server";
import { parseTrashTab, TRASH_TABS, trashTabHref } from "@/lib/trash/trash-model";
import { TrashTable } from "@/components/trash/trash-table";
import { cn } from "@/lib/utils";

// OGS-374 — trang "Đã xoá" (lối vào: menu Account → Cài đặt công ty → Đã xoá). CHỈ CEO V6.3 người thật: người khác (kể cả Admin) nhận màn
// Không có quyền (403) — ở đây và ở luật chặn theo đường dẫn (SYSTEM_CEO_ONLY_PREFIXES). 2 tab Task / Project (?tab=project), mỗi dòng có nút
// Khôi phục (hộp xác nhận). Không có xoá vĩnh viễn.
export const dynamic = "force-dynamic";

export default async function DeletedPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, sp] = await Promise.all([requireAuth(), searchParams]);
  if (!(await canUseTrash(session))) forbidden();
  const tab = parseTrashTab(sp.tab);
  const [t, list] = await Promise.all([getTranslations("components.trash"), listDeletedItems({ tab })]);
  return (
    <div data-page="deleted" className="min-w-0 space-y-3">
      <p className="text-[13px] text-os-muted">{t("moTaTrang")}</p>
      <nav aria-label={t("daXoa")} className="flex gap-1 border-b border-slate-200">
        {TRASH_TABS.map((key) => (
          <Link
            key={key}
            href={trashTabHref(key)}
            aria-current={key === tab ? "page" : undefined}
            data-trash-tab={key}
            className={cn(
              "-mb-px inline-flex min-h-10 items-center border-b-2 px-3 text-[13px] font-medium",
              key === tab ? "border-blue-600 text-blue-700" : "border-transparent text-slate-600 hover:text-slate-900",
            )}
          >
            {t(`tab.${key}`)}
          </Link>
        ))}
      </nav>
      <TrashTable list={list} />
    </div>
  );
}
