import { getLocale } from "next-intl/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { isId } from "@/lib/ids";
import { CustomerImportManager } from "@/components/crm/customer-import-manager";
import { ciText, normalizeCiLocale } from "@/lib/import/customer-import-i18n";
import { loadCustomerBatches } from "@/lib/import/customer-import-queries";

// Cài đặt CRM → Nhập khách (OGS-92 DATA-04): chỉ Admin. Người khác vào thẳng link thấy câu "Chỉ Admin…" (không đọc lô nào);
// mọi server action + route tải báo cáo vẫn tự kiểm Admin.
export default async function CustomerImportPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  const locale = normalizeCiLocale(await getLocale()); // ngôn ngữ chung VI | EN của người dùng (OGS-73)
  const t = ciText(locale);
  const admin = isSystemAdmin(session);
  const space = admin && isId(spaceId) ? await db.space.findUnique({ where: { id: spaceId }, select: { type: true } }) : null;
  const batches = admin && space?.type === "CRM" ? await loadCustomerBatches(spaceId).catch(() => null) : null;

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">{t("page.title")}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{t("page.note")}</p>
      </div>
      {!admin || space?.type !== "CRM" ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-500">
          {t(admin ? "page.notCrm" : "page.adminOnly")}
        </p>
      ) : (
        <CustomerImportManager spaceId={spaceId} locale={locale} batches={batches} />
      )}
    </div>
  );
}
