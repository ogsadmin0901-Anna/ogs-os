"use client";

import { useState } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS, SectionCard } from "@/components/os/os-ui";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { useFinanceAction } from "@/components/finance/finance-ui";
import { BrandLockLine } from "@/components/sales/brand/brand-steps";
import { generateBrandPeriod, saveBrandOpsSettings } from "@/actions/ecom-ops";
import { ECOM_OPS_TEMPLATE_NAME, OPS_GROUPS, OPS_PLATFORMS, type OpsGroup, type OpsPlatform, type ToggleCell } from "@/lib/ecom-ops/ecom-ops-model";
import type { BrandOpsView } from "@/lib/ecom-ops/ecom-ops-server";
import { cn } from "@/lib/utils";

// Tab "Vận hành sàn" của trang Nhãn hàng (OGS-215, PR2): lưới Shopee / TikTok Shop × OPS · CAM · ADS · LIVE · AFF_VID · REP, chọn PRJ
// (gợi ý PRJ đang chạy mới nhất), nút Lưu + "Sinh kỳ này" (Manager / Admin — máy chủ kiểm lại). Người khác chỉ xem. CEO / Admin có link
// xem mẫu "E-commerce · Vận hành". Bỏ tick → kỳ sau không sinh, việc đã sinh giữ nguyên.

const cellKey = (platform: OpsPlatform, group: OpsGroup) => `${platform}:${group}`;

export function BrandOpsPanel({ brandId, view }: { brandId: string; view: BrandOpsView }) {
  const t = useTranslations("components.sales.brandPage.ops");
  const { run, busy } = useFinanceAction();
  const [on, setOn] = useState<ReadonlySet<string>>(() => new Set(view.cells.filter((c) => c.enabled).map((c) => cellKey(c.platform, c.group))));
  const [projectId, setProjectId] = useState(view.projectId ?? view.suggestedProjectId ?? "");
  const readOnly = !view.canManage;
  const anyOn = on.size > 0;
  const chosen = view.projects.find((p) => p.id === projectId) ?? null;
  const projectOptions: CustomSelectOption[] = [
    { value: "", label: t("chuaChonPrj") },
    ...view.projects.map((p) => ({ value: p.id, label: p.closed ? t("prjDaDong", { label: p.label }) : p.label })),
  ];

  const toggle = (platform: OpsPlatform, group: OpsGroup) => {
    setOn((prev) => {
      const next = new Set(prev);
      const k = cellKey(platform, group);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const save = () => {
    const cells: ToggleCell[] = OPS_PLATFORMS.flatMap((platform) => OPS_GROUPS.map((group) => ({ platform, group, enabled: on.has(cellKey(platform, group)) })));
    void run(() => saveBrandOpsSettings({ brandId, cells, projectId: projectId || null }), t("daLuu"));
  };

  const generate = () => {
    void run(() => generateBrandPeriod(brandId), (r) => t("daSinh", { created: r.created, skipped: r.skipped }));
  };

  // Cảnh báo PRJ: bật mà chưa có / PRJ đã đóng → không sinh (spec mục 7).
  const projectWarning = !anyOn ? null : !projectId ? t("canhBaoChuaCoPrj") : chosen?.closed ? t("canhBaoPrjDaDong") : null;
  const savedWarning = anyOn && view.projectProblem && !projectWarning ? t(view.projectProblem === "closed" ? "canhBaoPrjDaDong" : "canhBaoChuaCoPrj") : null;

  return (
    <div data-brand-ops>
      <SectionCard
        title={t("tieuDe")}
        subtitle={t("goiY", { name: ECOM_OPS_TEMPLATE_NAME })}
        action={
          view.canViewTemplate ? (
            <Link href="/ceo/process-templates" className={cn(OS_ACTION_CLASS)} data-brand-ops-template-link>
              {t("xemMau")}
            </Link>
          ) : null
        }
      >
        {readOnly && (
          <div className="mb-3">
            <BrandLockLine>{t("chiXem")}</BrandLockLine>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[22rem] border-collapse text-[13px]" data-brand-ops-grid>
            <thead>
              <tr className="border-b border-os-line text-left text-[12px] font-semibold text-slate-500">
                <th scope="col" className="py-2 pr-3">
                  {t("cotNhom")}
                </th>
                {OPS_PLATFORMS.map((p) => (
                  <th key={p} scope="col" className="px-3 py-2 text-center">
                    {t(`platform.${p}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {OPS_GROUPS.map((g) => (
                <tr key={g} className="border-b border-slate-100 last:border-0">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <span className="font-medium text-os-ink">{g}</span>
                    <span className="ml-1.5 text-slate-500">{t(`group.${g}`)}</span>
                  </th>
                  {OPS_PLATFORMS.map((p) => (
                    <td key={p} className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        data-brand-ops-cell={cellKey(p, g)}
                        aria-label={t("batNhomTrenSan", { group: g, platform: t(`platform.${p}`) })}
                        checked={on.has(cellKey(p, g))}
                        disabled={readOnly || busy}
                        onChange={() => toggle(p, g)}
                        className="h-4 w-4 accent-blue-600 disabled:cursor-not-allowed"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 max-w-md space-y-1.5" data-brand-ops-project>
          <span id="brand-ops-prj" className="block text-[12px] font-medium text-slate-700">
            {t("prj")}
          </span>
          {view.projects.length === 0 ? (
            <p className="text-[13px] text-os-muted">{t("chuaCoPrjNao")}</p>
          ) : (
            <CustomSelect
              aria-labelledby="brand-ops-prj"
              value={projectId}
              onChange={setProjectId}
              options={projectOptions}
              alwaysSearchable
              disabled={readOnly || busy}
              emptyText={t("khongTimThayPrj")}
            />
          )}
          {!view.projectId && view.suggestedProjectId && projectId === view.suggestedProjectId && (
            <p className="text-[12px] text-slate-500">{t("prjGoiY")}</p>
          )}
        </div>
        {(projectWarning ?? savedWarning) && (
          <p role="alert" data-brand-ops-prj-warning className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
            {projectWarning ?? savedWarning}
          </p>
        )}
        <p className="mt-3 text-[12px] text-slate-500">{t("luatSinh")}</p>
        {view.updatedAt && (
          <p className="mt-1 text-[12px] text-slate-500" data-brand-ops-updated>
            {t("capNhat", { name: view.updatedBy ?? "—", at: new Date(view.updatedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) })}
          </p>
        )}
        {!readOnly && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={save} data-brand-ops-save>
              {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
              {t("luu")}
            </button>
            <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={generate} data-brand-ops-generate>
              {t("sinhKyNay")}
            </button>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
