import Link from "next/link";
import type { ActivityExtras } from "@/lib/crm/customer-activity-server";
import { type TimelineSource } from "@/lib/crm/customer-activity-model";
import { taskStatusLabel, taskStatusTone } from "@/components/projects/project-ui";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Phần thêm của 1 tương tác (OGS-65) trên Dòng thời gian / danh sách Hoạt động: người tham gia, cam kết, link tài liệu (mở link gốc ở
// tab mới; tài liệu hạn chế người xem không có quyền chỉ thấy "1 tài liệu hạn chế" — máy chủ đã bỏ tên / url), task follow up (bấm mở
// task; task đã xoá → "Task không còn"). Nhãn nguồn "Ghi tay" / "Hệ thống". Không "use client".

const linkCls = "rounded text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export function SourceBadge({ source }: { source: TimelineSource }) {
  const tlTimelineSource = useTranslations("common.timelineSource");
  return (
    <span
      className={cn(
        "inline-flex h-[18px] shrink-0 items-center rounded px-1.5 text-[10px] font-semibold uppercase tracking-wide",
        source === "system" ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700",
      )}
    >
      {tlTimelineSource(source)}
    </span>
  );
}

export function ActivityExtrasView({ extras, className }: { extras: ActivityExtras | null | undefined; className?: string }) {
  const tlLibText = useTranslations("common.libText");
  const tlDocumentKind = useTranslations("common.documentKind");
  const tWorkStatus = useTranslations("common.workStatus");
  const t = useTranslations("components.sales.customer.customerActivityExtras");
  const tlCrm = useTranslations("common.crmLabels");
  if (!extras) return null;
  const { participants, commitment, documents, hiddenDocuments, task } = extras;
  if (participants.length === 0 && !commitment && documents.length === 0 && hiddenDocuments === 0 && !task) return null;
  return (
    <dl className={cn("mt-2 space-y-1 text-[12px] leading-5 text-slate-700", className)}>
      {participants.length > 0 && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-slate-500">{t("nguoiThamGia")}</dt>
          <dd className="min-w-0 break-words">
            {participants.map((p, i) => (
              <span key={`${p.kind}:${p.id ?? p.name}`}>
                {i > 0 && ", "}
                {p.name}
                {p.kind === "contact" && <span className="text-slate-500"> {t("khach")}</span>}
              </span>
            ))}
          </dd>
        </div>
      )}
      {commitment && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-slate-500">{t("camKet")}</dt>
          <dd className="min-w-0 whitespace-pre-line break-words font-medium text-slate-800">{commitment}</dd>
        </div>
      )}
      {(documents.length > 0 || hiddenDocuments > 0) && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-slate-500">{t("taiLieu")}</dt>
          <dd className="flex min-w-0 flex-wrap gap-x-2 gap-y-0.5">
            {documents.map((d, i) => (
              <span key={`${d.url}-${i}`} className="inline-flex min-w-0 items-center gap-1">
                <span className="text-slate-500">{tlDocumentKind(d.kind)}</span>
                <a href={d.url} target="_blank" rel="noopener noreferrer" className={cn(linkCls, "max-w-[260px] truncate")} title={d.url}>
                  {d.name.trim() || tlDocumentKind(d.kind)}
                </a>
                {d.restricted && <span className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800">{t("hanChe")}</span>}
              </span>
            ))}
            {hiddenDocuments > 0 && <span className="italic text-slate-500">{tlCrm("taiLieuHanChe", { count: hiddenDocuments })}</span>}
          </dd>
        </div>
      )}
      {task && (
        <div className="flex gap-1.5">
          <dt className="shrink-0 text-slate-500">{t("followUp")}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            {task.state === "ok" ? (
              <>
                <Link href={task.href} className={cn(linkCls, "min-w-0 truncate font-medium")}>
                  {task.code && <span className="font-semibold">{task.code} </span>}
                  {task.title}
                </Link>
                <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", taskStatusTone(task.status))}>{taskStatusLabel(tWorkStatus, task.status)}</span>
                {task.assignee && <span className="text-slate-500">· {task.assignee}</span>}
              </>
            ) : (
              <span className="italic text-slate-500">{task.state === "gone" ? tlLibText("TASK_GONE") : tlLibText("TASK_HIDDEN")}</span>
            )}
          </dd>
        </div>
      )}
    </dl>
  );
}
