"use client";

import { useId } from "react";
import { CustomSelect } from "@/components/custom-select";
import { FieldRow } from "@/components/panel/panel-kit";
import { DiscoveryScoreDetail, WaitNote } from "./discovery-score-parts";
import type { WorkItemIntakeController } from "./work-item-intake-bar";
import { useTranslations } from "next-intl";

// Khối Discovery trong panel việc (spec 2026-11-10 mục 4.4) — phẳng theo panel-kit (FieldRow, không thẻ màu): ô Dự án + điểm PO kèm lý
// do từng điểm. Mục đã "Làm ngay" mà PO chưa nhận: 1 dòng chờ.

const NO_PROJECT = "";

/** Ô Dự án + điểm PO + lý do (mục còn ở Discovery). */
export function WorkItemDiscoveryBlock({ ctl }: { ctl: WorkItemIntakeController }) {
  const t = useTranslations("components.spaces.intake.workItemDiscoveryBlock");
  const labelId = useId();
  const discovery = ctl.info?.discovery;
  if (!discovery) return null;
  const options = [
    { value: NO_PROJECT, label: t("chuaRo") },
    ...discovery.projects.map((p) => ({ value: p.id, label: p.name })),
  ];
  // Dự án đã gắn nhưng không còn trong danh sách (vd quá 100 dự án) → vẫn hiện tên.
  if (discovery.project && !discovery.projects.some((p) => p.id === discovery.project?.id)) {
    options.push({ value: discovery.project.id, label: discovery.project.name });
  }
  const editable = discovery.canSetProject && discovery.projects.length > 0 && !ctl.savingProject && ctl.busy === null;

  return (
    <div className="w-full" data-testid="work-item-discovery-block">
      <FieldRow label={t("duAn")}>
        {discovery.canSetProject && discovery.projects.length > 0 ? (
          <span id={labelId} className="sr-only">{t("duAnCuaMucDiscovery")}</span>
        ) : null}
        {discovery.projects.length === 0 ? (
          <span className="text-[12px] text-slate-500">{t("spaceChuaCoDuAn")}</span>
        ) : discovery.canSetProject ? (
          <CustomSelect value={discovery.project?.id ?? NO_PROJECT} size="sm" aria-labelledby={labelId} disabled={!editable}
            options={options} onChange={(value) => void ctl.setProject(value || null)} />
        ) : (
          <span className="text-[13px] text-slate-700">{discovery.project?.name ?? t("chuaRo")}</span>
        )}
      </FieldRow>
      <DiscoveryScoreDetail score={discovery.score} priority={discovery.priority} scoredBy={discovery.scoredBy} />
    </div>
  );
}

/** Mục đã "Làm ngay" mà Agent PO chưa nhận được: "Dự án chưa có Agent lên plan". */
export function WorkItemDiscoveryWait({ ctl }: { ctl: WorkItemIntakeController }) {
  const t = useTranslations("components.spaces.intake.workItemDiscoveryBlock");
  const discovery = ctl.info?.intake === "ACCEPTED" ? ctl.info.discovery : null;
  const reason = discovery?.waitReason;
  if (!discovery || !reason || reason === "need-project") return null;
  return (
    <p data-testid="work-item-discovery-wait" className="mb-3 border-b border-slate-200/70 pb-3 text-[12px] text-slate-600">
      <WaitNote reason={reason} />
      {discovery.project && <> {t("duAn2")} <strong className="font-medium text-slate-700">{discovery.project.name}</strong></>}
      {t("chonAgentLenPlanTren")}
    </p>
  );
}
