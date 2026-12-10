"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { priorityText, UNSCORED_LABEL } from "@/components/spaces/intake/discovery-score-parts";
import { discoveryPath, INTAKE_BADGE, isWorkItemIntake } from "@/lib/intake";
import { fmtDateVN } from "@/lib/date-range";
import { vnDateOnly } from "@/lib/vn-time";
import type { ProjectDiscoveryItem } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { useOpenItem } from "./tasks/task-panel";
import { FOCUS, workItemHref } from "./project-ui";
import { useTranslations } from "next-intl";

// Tab Discovery của trang dự án (EXC-1401, CHỈ ĐỌC): các mục Discovery đang gắn dự án (WorkItem.discoveryProjectId) mà người xem
// đọc được. Cột: Mã · Tiêu đề · Điểm (Ưu tiên PO = Impact × Reach ÷ Effort, như tab Discovery của space) · Trạng thái quyết định ·
// Người tạo · Ngày tạo. Đã sắp ở server: "Cần quyết định" trước → ưu tiên giảm dần → mới nhất. Bấm dòng → side panel chi tiết việc.
// < lg: danh sách thẻ (Tiêu đề trên, Mã · Điểm · quyết định dưới); ≥ lg: bảng (cột Người tạo từ xl).

function IntakeChip({ intake }: { intake: string }) {
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntakeLabel = useTranslations("common.intake.label");
  if (!isWorkItemIntake(intake)) return <span className="text-[12px] text-slate-500">{intake}</span>;
  return (
    <span
      title={tlIntakeHint(intake)}
      className={cn("inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold", INTAKE_BADGE[intake])}
    >
      {tlIntakeLabel(intake)}
    </span>
  );
}

function Score({ item }: { item: ProjectDiscoveryItem }) {
  const tDiscoveryScoreParts = useTranslations("components.spaces.intake.discoveryScoreParts");
  const t = useTranslations("components.projects.projectDiscoveryTab");
  if (item.priority === null) return <span className="text-[12px] text-slate-400">{UNSCORED_LABEL(tDiscoveryScoreParts)}</span>;
  return (
    <span
      className="whitespace-nowrap text-[12px] tabular-nums text-slate-500"
      title={t("uuTienImpactReachEffort", { value: priorityText(item.priority), impact: item.impact ?? "", reach: item.reach ?? "", effort: item.effort ?? "" })}
    >
      <span className="font-semibold text-slate-900">{priorityText(item.priority)}</span>
      <span className="hidden xl:inline"> · I{item.impact} R{item.reach} E{item.effort}</span>
    </span>
  );
}

/** Bấm trái thường → mở side panel; Ctrl / Cmd / Shift / chuột giữa → để trình duyệt mở link như thường. */
function useOpenOnClick(id: string) {
  const openItem = useOpenItem();
  return (e: MouseEvent<HTMLAnchorElement>) => {
    if (!openItem || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openItem(id);
  };
}

function createdLabel(item: ProjectDiscoveryItem): string {
  return fmtDateVN(vnDateOnly(new Date(item.createdAt))) ?? "";
}

/**
 * Điện thoại / màn hẹp (< lg): thẻ nhiều tầng — Tiêu đề (tối đa 2 dòng) ở trên, dòng chữ nhỏ "Mã · Điểm · viên quyết định", rồi
 * "Người tạo · Ngày tạo". Bảng 6 cột ở màn hẹp ép cột Tiêu đề về ~0px (UI/UX trả về EXC-1401).
 */
function DiscoveryCard({ item, spaceId }: { item: ProjectDiscoveryItem; spaceId: string }) {
  const t = useTranslations("components.projects.projectDiscoveryTab");
  const onClick = useOpenOnClick(item.id);
  return (
    <li data-project-discovery-card={item.id} className="relative px-3 py-3 hover:bg-slate-50">
      <Link
        href={workItemHref(spaceId, item.id)}
        onClick={onClick}
        className={cn(
          "line-clamp-2 break-words rounded text-[13px] font-medium leading-5 text-slate-800 after:absolute after:inset-0 after:content-[''] hover:text-blue-700",
          FOCUS,
        )}
      >
        {item.title}
      </Link>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        {item.key && <span className="font-mono text-[12px] text-slate-500">{item.key}</span>}
        {item.key && <span aria-hidden className="text-slate-300">·</span>}
        <Score item={item} />
        <span aria-hidden className="text-slate-300">·</span>
        <IntakeChip intake={item.intake} />
      </div>
      <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12px] text-slate-500">
        {item.reporter ? (
          <>
            <PersonAvatar person={item.reporter} size={16} />
            <span className="min-w-0 truncate text-slate-700">{item.reporter.name}</span>
          </>
        ) : (
          <span>{t("khongRoNguoiTao")}</span>
        )}
        <span aria-hidden className="text-slate-300">·</span>
        <span className="shrink-0 tabular-nums">{t("tao", { value: createdLabel(item) })}</span>
      </div>
    </li>
  );
}

function DiscoveryRow({ item, spaceId }: { item: ProjectDiscoveryItem; spaceId: string }) {
  const onClick = useOpenOnClick(item.id);
  const created = createdLabel(item);
  return (
    <tr data-project-discovery-row={item.id} className="relative hover:bg-slate-50">
      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[12px] text-slate-500">{item.key || "—"}</td>
      <td className="max-w-0 px-3 py-2.5">
        <Link
          href={workItemHref(spaceId, item.id)}
          onClick={onClick}
          className={cn(
            "block truncate rounded text-[13px] font-medium text-slate-800 after:absolute after:inset-0 after:content-[''] hover:text-blue-700",
            FOCUS,
          )}
          title={item.title}
        >
          {item.title}
        </Link>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5">
        <Score item={item} />
      </td>
      <td className="whitespace-nowrap px-3 py-2.5">
        <IntakeChip intake={item.intake} />
      </td>
      <td className="hidden px-3 py-2.5 xl:table-cell">
        {item.reporter ? (
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-slate-700">
            <PersonAvatar person={item.reporter} size={18} />
            <span className="truncate">{item.reporter.name}</span>
          </span>
        ) : (
          <span className="text-[12px] text-slate-400">—</span>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-[12px] tabular-nums text-slate-600">{created}</td>
    </tr>
  );
}

export function ProjectDiscoveryTab({
  spaceId,
  items,
  hasSpaceDiscovery,
}: {
  spaceId: string;
  items: readonly ProjectDiscoveryItem[];
  hasSpaceDiscovery: boolean;
}) {
  const t = useTranslations("components.projects.projectDiscoveryTab");
  if (items.length === 0) {
    return (
      <div data-project-discovery-empty className="flex flex-col items-center px-4 py-10 text-center">
        <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <Lightbulb size={18} />
        </span>
        <p className="mt-3 text-[13px] font-semibold text-slate-800">{t("chuaCoMucDiscoveryNao")}</p>
        {hasSpaceDiscovery && (
          <Link href={discoveryPath(spaceId)} className={cn("mt-2 rounded text-[13px] font-medium text-blue-700 hover:underline", FOCUS)}>
            {t("moDiscoveryCuaSpace")}
          </Link>
        )}
      </div>
    );
  }
  return (
    <div data-project-discovery className="p-2">
      <ul className="divide-y divide-slate-100 lg:hidden">
        {items.map((item) => (
          <DiscoveryCard key={item.id} item={item} spaceId={spaceId} />
        ))}
      </ul>
      <table className="hidden w-full table-fixed border-collapse text-left lg:table">
        <colgroup>
          <col className="w-[96px]" />
          <col />
          <col className="w-[110px] xl:w-[150px]" />
          <col className="w-[140px]" />
          <col className="hidden w-[160px] xl:table-column" />
          <col className="w-[100px]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 text-[12px] font-semibold text-slate-600">
            <th scope="col" className="px-3 py-2">{t("ma")}</th>
            <th scope="col" className="px-3 py-2">{t("tieuDe")}</th>
            <th scope="col" className="px-3 py-2">{t("diem")}</th>
            <th scope="col" className="px-3 py-2">{t("trangThaiQuyetDinh")}</th>
            <th scope="col" className="hidden px-3 py-2 xl:table-cell">{t("nguoiTao")}</th>
            <th scope="col" className="px-3 py-2">{t("ngayTao")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((item) => (
            <DiscoveryRow key={item.id} item={item} spaceId={spaceId} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
