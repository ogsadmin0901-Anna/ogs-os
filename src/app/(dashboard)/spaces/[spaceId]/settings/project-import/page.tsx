import { getLocale } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { isId } from "@/lib/ids";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { ProjectImportManager } from "@/components/projects/project-import-manager";
import { normalizePiLocale, piText } from "@/lib/import/project-import-i18n";
import { loadCrmSpaceOptions, loadProjectBatches } from "@/lib/import/project-import-queries";

// Cài đặt space → Nhập dự án (OGS-112): chỉ Admin hệ thống, chỉ space có mục Dự án. Người khác vào thẳng link thấy câu "Chỉ Admin…"
// (không đọc lô nào); mọi server action + route tải báo cáo vẫn tự kiểm Admin.
export default async function ProjectImportPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const locale = normalizePiLocale(await getLocale());
  const t = piText(locale);
  const admin = isSystemAdmin(session);
  const space = admin && isId(spaceId) ? await db.space.findUnique({ where: { id: spaceId }, select: { type: true } }) : null;
  const ok = admin && hasProjectsSpaceType(space?.type);
  const [batches, crmSpaces] = ok
    ? await Promise.all([loadProjectBatches(spaceId).catch(() => null), loadCrmSpaceOptions()])
    : [null, []];

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("page.title")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{t("page.note")}</p>
      </div>
      {!ok || crmSpaces.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          {t(!admin ? "page.adminOnly" : !ok ? "page.notProjectSpace" : "page.noCrm")}
        </p>
      ) : (
        <ProjectImportManager spaceId={spaceId} locale={locale} batches={batches} crmSpaces={crmSpaces} />
      )}
    </div>
  );
}
