"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CampaignListItem } from "@/actions/crm-campaign";
import { CustomSelect } from "@/components/custom-select";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { CampaignFormDialog } from "@/components/crm/campaign/campaign-form-dialog";
import { CampaignStatusBadge, ProgressBar, dateRange } from "@/components/crm/campaign/campaign-ui";
import { CAMPAIGN_STATUSES, formatPercent } from "@/lib/crm/campaign";
import { useTranslations } from "next-intl";

// Danh sách chiến dịch: tên, trạng thái, người phụ trách, thời gian, tiến độ (đã thực hiện / tổng), không liên hệ được,
// chuyển deal, tỉ lệ thành công, lý do thất bại nhiều nhất.

const TH = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2.5 align-top text-[13px] text-slate-700";
const ALL = "all";

export function CampaignList({ spaceId, campaigns, members, meId, canCreate }: {
  spaceId: string;
  campaigns: CampaignListItem[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  meId: string;
  canCreate: boolean;
}) {
  const tr = useTranslations("components.crm.campaign.campaignList");
  const tlCrm = useTranslations("common.crmLabels");
  const tCampaignUi = useTranslations("components.crm.campaign.campaignUi");
  const [creating, setCreating] = useState(false);
  const [status, setStatus] = useState(ALL);
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return campaigns.filter((c) => (status === ALL || c.status === status) && (!t || `${c.code} ${c.name}`.toLowerCase().includes(t)));
  }, [campaigns, status, q]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-slate-900">{tr("chienDich")}</h1>
          <p className="text-[13px] text-slate-500">{tr("lapDanhSachKhachCan")}</p>
        </div>
        {canCreate && (
          <button type="button" onClick={() => setCreating(true)} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-[13px] font-semibold text-white hover:bg-blue-700">
            {tr("taoChienDich")}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          aria-label={tr("timChienDich")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr("timMaTenChienDich")}
          className="h-8 w-60 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] outline-none focus:border-blue-500"
        />
        <CustomSelect
          variant="filter"
          label={tr("trangThai")}
          allValue={ALL}
          value={status}
          onChange={setStatus}
          options={[{ value: ALL, label: tr("tatCa") }, ...CAMPAIGN_STATUSES.map((s) => ({ value: s.value, label: tlCrm(`campaignStatus.${s.value}`) }))]}
        />
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-[13px] text-slate-500">
          {campaigns.length === 0 ? tr("chuaCoChienDichNao") : tr("khongCoChienDichNao")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[1000px] border-collapse">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th className={`${TH} min-w-[220px]`}>{tr("chienDich")}</th>
                <th className={TH}>{tr("trangThai")}</th>
                <th className={TH}>{tr("nguoiPhuTrach")}</th>
                <th className={`${TH} min-w-[140px]`}>{tr("daThucHien")}</th>
                <th className={`${TH} text-right`}>{tr("khongLienHeDuoc")}</th>
                <th className={`${TH} text-right`}>{tr("chuyenDeal")}</th>
                <th className={`${TH} text-right`}>{tr("tiLeThanhCong")}</th>
                <th className={TH}>{tr("lyDoThatBaiChinh")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/60">
                  <td className={TD}>
                    <Link href={`/spaces/${spaceId}/campaigns/${c.id}`} className="font-semibold text-blue-700 hover:underline">{c.name}</Link>
                    <div className="text-[12px] text-slate-500">{[c.code, dateRange(tCampaignUi, c.startDate, c.endDate)].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className={TD}><CampaignStatusBadge status={c.status} /></td>
                  <td className={TD}>
                    {c.owner ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Avatar name={c.owner.name} avatarUrl={c.owner.avatarUrl} size={20} />{c.owner.name}</span>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={TD}>
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span className="font-semibold text-slate-800">{c.stats.done}/{c.stats.total}</span>
                      <span className="text-[11px] text-slate-500">{formatPercent(c.stats.progress)}</span>
                    </div>
                    <ProgressBar value={c.stats.progress} className="mt-1" />
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{c.stats.byStatus.UNREACHABLE || "—"}</td>
                  <td className={`${TD} text-right font-semibold tabular-nums text-emerald-700`}>{c.stats.converted || "—"}</td>
                  <td className={`${TD} text-right tabular-nums`}>{formatPercent(c.stats.successRate)}</td>
                  <td className={TD}>
                    {c.stats.reasons.length ? (
                      <span className="text-[12px]">{c.stats.reasons.slice(0, 2).map((r) => `${r.name} (${r.count})`).join(", ")}</span>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <CampaignFormDialog spaceId={spaceId} members={members} meId={meId} onClose={() => setCreating(false)} />}
    </div>
  );
}
