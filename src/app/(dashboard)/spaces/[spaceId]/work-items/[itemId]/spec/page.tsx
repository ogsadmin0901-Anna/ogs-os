import Link from "next/link";
import { notFound } from "next/navigation";
import { getWorkItemSpec } from "@/actions/work-items";
import { getTranslations } from "next-intl/server";

export default async function WorkItemSpecFullPage({ params }: { params: Promise<{ spaceId: string; itemId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.workItems.itemId.spec.page");
  const { spaceId, itemId } = await params;
  const item = await getWorkItemSpec(itemId);
  if (!item) return notFound();

  const key = item.taskNumber && item.space?.key ? `${item.space.key}-${item.taskNumber}` : null;

  return (
    <div className="-mx-4 -my-4 h-[calc(100vh-80px)] flex flex-col">
      {/* Header bar */}
      <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3">
        <Link href={`/spaces/${spaceId}/work-items/${itemId}`}
          className="inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-700">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {t("back")}
        </Link>
        {key && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-500">{key}</span>}
        <h1 className="text-[14px] font-semibold text-slate-800 truncate">{item.title}</h1>
        <span className="text-[11px] text-slate-400 ml-auto">{t("interactiveSpec")}</span>
      </div>

      {/* Spec iframe */}
      {item.specHtml ? (
        <iframe
          srcDoc={item.specHtml}
          sandbox="allow-scripts"
          className="flex-1 w-full border-0 bg-white"
          title={t("featureSpec")}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-[13px] text-slate-400">
          {t("noSpecUploadedYet")}
        </div>
      )}
    </div>
  );
}
