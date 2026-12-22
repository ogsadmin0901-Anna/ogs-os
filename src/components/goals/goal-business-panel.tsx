"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { saveGoalBusiness } from "@/actions/goal-business";
import { actionErrorMessage } from "@/lib/action-error";
import { useBizT } from "@/components/ceo/biz-locale";
import { BizDiff, BizPct, BizResult, BizTarget } from "@/components/ceo/biz-values";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal } from "@/components/goals/goal-modal";
import { GoalBusinessFields, bizPayload, useBizFormError } from "@/components/goals/goal-business-fields";
import { fillTemplate } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue, formatPeriod, formatUpdated, formatYmdShort, sourceLabel, type BizExisting } from "@/lib/ceo/goal-business-model";
import type { BizFormValue, GoalBizPanelData } from "@/lib/ceo/goal-business-types";

// Trang chi tiết goal — phần "Mục tiêu kinh doanh" (OGS-78): số đã tính (kết quả, mức cần đạt, chênh lệch, % đạt — số VND theo
// finance.view), kỳ đo, mốc, nguồn, dự án liên kết (chỉ dự án người xem xem được). Người có "Xem Tổng quan CEO" bật / sửa ở hộp riêng.

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-start gap-2 py-1 text-[12px]">
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800">{children}</dd>
    </div>
  );
}

export function GoalBusinessPanel({ goalId, data }: { goalId: string; data: GoalBizPanelData }) {
  const { t, locale } = useBizT();
  const [editing, setEditing] = useState<BizFormValue | null>(null);
  const { view } = data;
  const hasLinks = data.linkedProjects.length > 0 || data.hiddenProjectCount > 0;
  if (!view && !data.canEditBusiness && !hasLinks) return null;

  return (
    <section aria-label={t.panel.title} className="rounded-xl border border-slate-200/70 bg-white px-4 pb-3 pt-3 shadow-none">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-slate-800">{t.panel.title}</h2>
        {view && data.canEditBusiness && (
          <button
            type="button"
            onClick={() => setEditing(data.form)}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
          >
            <Pencil size={12} aria-hidden />
            {t.panel.edit}
          </button>
        )}
      </div>

      {view ? (
        <dl className="divide-y divide-slate-100">
          <Row label={t.table.result}>
            <BizResult goal={view} t={t} locale={locale} />
          </Row>
          <Row label={t.table.target}>
            <BizTarget goal={view} t={t} locale={locale} />
          </Row>
          <Row label={t.form.estimate}>
            {data.form.estimateHidden ? (
              <span className="text-[11px] italic text-slate-400">{t.noMoney}</span>
            ) : data.form.estimate === "" ? (
              <span className="text-slate-400">{t.panel.notSet}</span>
            ) : (
              <span className="tabular-nums">{formatBizValue(view.unit, Number(data.form.estimate), locale)}</span>
            )}
          </Row>
          <Row label={t.table.diff}>
            <BizDiff goal={view} t={t} locale={locale} />
          </Row>
          <Row label={t.table.pct}>
            <BizPct goal={view} t={t} locale={locale} />
          </Row>
          <Row label={t.table.period}>{formatPeriod(view.periodStart, view.periodEnd)}</Row>
          <Row label={t.panel.milestone}>{view.milestone ? formatYmdShort(view.milestone) : t.panel.notSet}</Row>
          <Row label={t.form.direction}>{t.direction[view.direction]}</Row>
          <Row label={t.form.unit}>{view.unit ? t.unitLong[view.unit] : t.panel.notSet}</Row>
          <Row label={t.table.source}>{sourceLabel(view.source, t)}</Row>
          <Row label={t.table.updated}>{formatUpdated(view.updatedAt, view.updatedIsComputed)}</Row>
        </dl>
      ) : (
        data.canEditBusiness && (
          <div className="py-1">
            <p className="text-[12px] text-slate-500">{t.panel.off}</p>
            <button
              type="button"
              onClick={() => setEditing({ ...data.form, isBusiness: true })}
              className="mt-2 inline-flex h-8 items-center rounded-md border border-slate-200 px-3 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
            >
              {t.panel.enable}
            </button>
          </div>
        )
      )}

      {(view || hasLinks) && (
        <div className="mt-2 border-t border-slate-100 pt-2">
          <h3 className="text-[12px] font-medium text-slate-500">{t.panel.linkedProjects}</h3>
          {data.linkedProjects.length === 0 && data.hiddenProjectCount === 0 ? (
            <p className="mt-1 text-[12px] text-slate-400">{t.panel.noLinked}</p>
          ) : (
            <ul className="mt-1 space-y-1" aria-label={t.panel.linkedProjects}>
              {data.linkedProjects.map((p) => (
                <li key={p.id} className="min-w-0 text-[12px]">
                  <Link href={`/spaces/${p.spaceId}/projects/${p.id}`} className="text-blue-700 hover:underline">
                    {p.code && <span className="mr-1 font-mono text-[11px] text-slate-500">{p.code}</span>}
                    {p.name}
                  </Link>
                  <span className="ml-1 text-[11px] text-slate-400">· {p.spaceName}</span>
                </li>
              ))}
              {data.hiddenProjectCount > 0 && (
                <li className="text-[11px] text-slate-400">{fillTemplate(t.panel.hiddenProjects, { n: data.hiddenProjectCount })}</li>
              )}
            </ul>
          )}
        </div>
      )}

      {editing && <GoalBusinessDialog goalId={goalId} data={data} initial={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function GoalBusinessDialog({
  goalId,
  data,
  initial,
  onClose,
}: {
  goalId: string;
  data: GoalBizPanelData;
  initial: BizFormValue;
  onClose: () => void;
}) {
  const { t } = useBizT();
  const router = useRouter();
  const [value, setValue] = useState<BizFormValue>(initial);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  // Mức đang lưu (bị ẩn → chỉ biết là "có") — cùng luật máy chủ để báo lỗi ngay ở form.
  const existing: BizExisting = {
    unit: data.form.unit || null,
    targetValue: data.form.targetHidden ? 0 : data.form.target === "" ? null : Number(data.form.target),
  };
  const error = useBizFormError(value, existing, data.canViewMoney);

  async function submit() {
    if (error) {
      setTried(true);
      return;
    }
    setSaving(true);
    try {
      await saveGoalBusiness(goalId, bizPayload(value));
      toast.success(t.form.saved);
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t.form.saveFailed));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      onClose={onClose}
      title={t.form.dialogTitle}
      width="max-w-2xl"
      footer={
        <>
          {tried && error && (
            <span role="alert" className="min-w-0 truncate text-[12px] font-medium text-red-600">
              {error}
            </span>
          )}
          <button type="button" onClick={onClose} className={`${BTN_SECONDARY} ml-auto`}>
            {t.form.cancel}
          </button>
          <button type="button" disabled={saving} onClick={submit} className={BTN_PRIMARY}>
            {saving ? t.form.saving : t.form.save}
          </button>
        </>
      }
    >
      <GoalBusinessFields value={value} onChange={setValue} ctx={data} />
    </GoalModal>
  );
}
