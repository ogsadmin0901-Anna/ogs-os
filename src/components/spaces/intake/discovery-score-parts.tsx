"use client";

import { discoveryWaitReason, isAdopted, type DiscoveryWaitReason } from "@/lib/discovery-queue";
import { discoveryPriority, type DiscoveryScore } from "@/lib/discovery-score";
import type { IntakeItem } from "./types";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Dự án + điểm PO trên tab Discovery (spec 2026-11-10 mục 4.4): cột "Dự án · Ưu tiên" của dòng, dòng chờ của mục "Làm ngay",
// khối điểm + lý do trong panel. Luật thuần: @/lib/discovery-queue, @/lib/discovery-score.

export const UNSCORED_LABEL = (t: Translate) => (t("pOChuaCham"));

/** Ưu tiên của dòng (Impact × Reach ÷ Effort, 1 số lẻ); null = PO chưa chấm. */
export function itemPriority(item: Pick<IntakeItem, "discoveryImpact" | "discoveryReach" | "discoveryEffort">): number | null {
  const { discoveryImpact: impact, discoveryReach: reach, discoveryEffort: effort } = item;
  return impact !== null && reach !== null && effort !== null ? discoveryPriority({ impact, reach, effort }) : null;
}

/** Mục "Làm ngay" chưa được PO nhận đang chờ gì ("Dự án chưa có Agent lên plan"); null = không chờ. */
export function itemWaitReason(item: IntakeItem): DiscoveryWaitReason | null {
  if (isAdopted({ discoveryProjectId: item.discoveryProjectId, parentProjectId: item.parent?.projectGroup?.projectId ?? null })) return null;
  const project = item.discoveryProject;
  return discoveryWaitReason(item, project ? { plannerId: project.plannerId } : null);
}

/** Chữ ưu tiên: "12.5" (số lẻ kiểu Việt "12,5"). */
export function priorityText(priority: number): string {
  return priority.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

/**
 * Cột "Dự án · Ưu tiên" của dòng (≥ lg, 150px): dòng 1 = tên dự án (hoặc "Chưa chọn dự án"); dòng 2 = Ưu tiên + I / R / E, chưa chấm →
 * "PO chưa chấm".
 */
export function DiscoveryScoreCell({ item }: { item: IntakeItem }) {
  const t = useTranslations("components.spaces.intake.discoveryScoreParts");
  const priority = itemPriority(item);
  const project = item.discoveryProject?.name ?? null;
  const scoreTitle = priority === null
    ? UNSCORED_LABEL(t)
    : t("uuTienImpactReachEffort", { value: priorityText(priority), discoveryImpact: item.discoveryImpact ?? "", discoveryReach: item.discoveryReach ?? "", discoveryEffort: item.discoveryEffort ?? "" });
  return (
    <span className="hidden w-[150px] shrink-0 flex-col justify-center leading-tight lg:flex" title={`${project ? t("duAn", { project }) : t("chuaChonDuAn")} · ${scoreTitle}`}>
      <span className={`truncate text-[11px] ${project ? "font-medium text-slate-700" : "text-slate-400"}`}>{project ?? t("chuaChonDuAn")}</span>
      {priority === null ? (
        <span className="text-[11px] text-slate-400">{UNSCORED_LABEL(t)}</span>
      ) : (
        <span className="flex items-baseline gap-1.5 text-[11px] tabular-nums text-slate-500">
          <span className="font-semibold text-slate-800">{priorityText(priority)}</span>
          <span aria-hidden>·</span>
          <span>I{item.discoveryImpact} R{item.discoveryReach} E{item.discoveryEffort}</span>
        </span>
      )}
    </span>
  );
}

/** Màn hẹp (< lg, cột "Dự án · Ưu tiên" ẩn): 1 dòng gọn "Dự án · Ưu tiên 12,5 · I5 R5 E2" / "PO chưa chấm". */
export function DiscoveryCompactLine({ item }: { item: IntakeItem }) {
  const t = useTranslations("components.spaces.intake.discoveryScoreParts");
  const priority = itemPriority(item);
  const project = item.discoveryProject?.name ?? null;
  return (
    <p className="truncate text-[11px] text-slate-500 lg:hidden">
      {project && <><span className="font-medium text-slate-600">{project}</span> · </>}
      {priority === null ? UNSCORED_LABEL(t) : (
        <span className="tabular-nums">
          {t("uuTien")} <strong className="font-semibold text-slate-700">{priorityText(priority)}</strong>
          {` · I${item.discoveryImpact} R${item.discoveryReach} E${item.discoveryEffort}`}
        </span>
      )}
    </p>
  );
}

/** "Chờ plan dự án được duyệt" / "Dự án chưa có Agent lên plan" — chữ hổ phách nhỏ (mục "Làm ngay" đang chờ). */
export function WaitNote({ reason, className = "" }: { reason: DiscoveryWaitReason; className?: string }) {
  const tlDiscoveryWait = useTranslations("common.discoveryWait");
  return <span className={`font-medium text-amber-700 ${className}`}>{tlDiscoveryWait(reason)}</span>;
}

const AXES = (t: Translate) => ([
  { key: "impact", label: t("impact"), hint: t("mucGiupDuocChiTieu") },
  { key: "reach", label: t("reach"), hint: t("baoNhieuNguoiQuyTrinh") },
  { key: "effort", label: t("effort"), hint: t("congSucLam5La") },
] as const);

/** Điểm PO + lý do từng điểm (panel). */
export function DiscoveryScoreDetail({ score, priority, scoredBy }: { score: DiscoveryScore | null; priority: number | null; scoredBy: string | null }) {
  const t = useTranslations("components.spaces.intake.discoveryScoreParts");
  if (!score || priority === null) {
    return <p className="px-1 py-1.5 text-[12px] text-slate-500">{t("agentPOChamImpactReach", { UNSCORED_LABEL: UNSCORED_LABEL(t) })}</p>;
  }
  return (
    <div className="space-y-1.5 px-1 py-1.5">
      <p className="text-[12px] text-slate-600">
        {t("uuTien")} <strong className="text-[13px] font-semibold tabular-nums text-slate-900">{priorityText(priority)}</strong>
        <span className="text-slate-500"> {t("impactReachEffort", { value: scoredBy ? t("chamBoi", { scoredBy }) : "" })}</span>
      </p>
      <dl className="space-y-1.5">
        {AXES(t).map((axis) => (
          <div key={axis.key} className="flex gap-2 text-[12px]">
            <dt className="w-[74px] shrink-0 font-medium text-slate-500" title={axis.hint}>
              {axis.label} <span className="tabular-nums font-semibold text-slate-800">{score[axis.key]}</span>
            </dt>
            <dd className="min-w-0 flex-1 whitespace-pre-line text-slate-700">{score.reasons[axis.key] || "—"}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
