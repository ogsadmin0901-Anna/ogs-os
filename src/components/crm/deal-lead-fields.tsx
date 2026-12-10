"use client";

import React, { useEffect, useState } from "react";
import { getLeadOptions, type LeadOptions } from "@/actions/crm-leads";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { Input } from "@/components/ui/input";
import { useTranslations } from "next-intl";

// Field khai thác lead trên panel Deal (docs/specs/CRM-lead-dashboard.md 7.4): Gross Profit dự kiến, Nguồn lead,
// Người mang lead về, Tên CTV / đối tác, Ngày cọc. Doanh thu dự kiến là ô "sys:dealValue" chung của panel.

export type FieldRenderer = {
  label: string;
  render: () => React.ReactNode;
  hasValue: () => boolean;
  defaultWidth?: "full" | "half";
  /** Không bọc kiểu "ghost" (ô nhập trong suốt) của panel — cho khối tự có viền. */
  plain?: boolean;
};

export const DEAL_LEAD_FIELD_KEYS = ["sys:dealItems", "sys:sku", "sys:profit", "sys:leadSource", "sys:leadBy", "sys:referrerName", "sys:leadDate", "sys:leadMilestones", "sys:depositDate"];

interface DealLeadItem {
  id: string;
  profit?: number | null;
  leadSourceId?: string | null;
  leadById?: string | null;
  referrerName?: string | null;
  wonAt?: Date | string | null;
  /** Stage hiện tại — phase Won (vd Deposit, hoặc stage được đổi phase sang Won trong cài đặt) → nhập được Ngày cọc. */
  stage?: { phase?: string | null } | null;
}

/** Ngày theo giờ VN (mốc Won là timestamptz). */
const vnYmdOf = (d: Date | string | null | undefined) =>
  d ? new Date(new Date(d).getTime() + 7 * 3600_000).toISOString().slice(0, 10) : "";

export interface DealLeadFields {
  renderers: Record<string, FieldRenderer>;
}

/** Renderer các field lead — chỉ tải danh mục khi item là Deal. */
export function useDealLeadFields(opts: {
  item: DealLeadItem;
  spaceId: string;
  isDeal: boolean;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => void;
}): DealLeadFields {
  const t = useTranslations("components.crm.dealLeadFields");
  const { item, spaceId, isDeal, members, autoSave } = opts;
  const [options, setOptions] = useState<LeadOptions | null>(null);
  useEffect(() => {
    if (!isDeal || !spaceId) return;
    let alive = true;
    getLeadOptions(spaceId).then((o) => { if (alive) setOptions(o); }).catch(() => {});
    return () => { alive = false; };
  }, [isDeal, spaceId]);

  const [profit, setProfit] = useState(item.profit?.toString() ?? "");
  const [leadSourceId, setLeadSourceId] = useState(item.leadSourceId ?? "");
  const [leadById, setLeadById] = useState(item.leadById ?? "");
  const [referrerName, setReferrerName] = useState(item.referrerName ?? "");
  const [depositDate, setDepositDate] = useState(vnYmdOf(item.wonAt));
  useEffect(() => { setDepositDate(vnYmdOf(item.wonAt)); }, [item.wonAt]);

  if (!isDeal) return { renderers: {} };

  const select = (value: string, set: (v: string) => void, key: string) => (v: string) => {
    const prev = value;
    set(v);
    autoSave({ [key]: v || null }, () => set(prev));
  };

  const sourceOptions = (options?.sources ?? [])
    .filter((s) => s.active || s.id === leadSourceId)
    .map((s) => ({ value: s.id, label: s.active ? s.name : t("ngungDung", { name: s.name }) }));

  const renderers: Record<string, FieldRenderer> = {
    "sys:profit": {
      label: t("grossProfitDuKien"),
      render: () => (
        <Input type="number" inputMode="decimal" step="1" value={profit} placeholder="0" className="h-9 text-[13px]"
          onChange={(e) => setProfit(e.target.value)}
          onBlur={(e) => {
            const v = e.target.value;
            if (v === (item.profit?.toString() ?? "")) return;
            autoSave({ profit: v ? parseFloat(v) : null });
          }} />
      ),
      hasValue: () => !!profit && profit !== "0",
    },
    "sys:leadSource": {
      label: t("nguonLead"),
      render: () => (
        <CustomSelect value={leadSourceId} onChange={select(leadSourceId, setLeadSourceId, "leadSourceId")} placeholder={t("chonNguon")}
          options={[{ value: "", label: t("chuaGan") }, ...sourceOptions]} />
      ),
      hasValue: () => !!leadSourceId,
    },
    "sys:leadBy": {
      label: t("nguoiMangLeadVe"),
      render: () => (
        <CustomSelect value={leadById} onChange={select(leadById, setLeadById, "leadById")} placeholder={t("chuaGan")}
          options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]} />
      ),
      hasValue: () => !!leadById,
    },
    "sys:referrerName": {
      label: t("doiTac"),
      render: () => (
        <Input value={referrerName} maxLength={200} placeholder={t("tenCTVDoiTacGioi")} className="h-9 text-[13px]"
          onChange={(e) => setReferrerName(e.target.value)}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v === (item.referrerName ?? "")) return;
            autoSave({ referrerName: v || null });
          }} />
      ),
      hasValue: () => !!referrerName,
    },
    // Ngày cọc = mốc Won: hệ thống ghi khi deal chuyển sang stage Won (Deposit); nhập / sửa tay được khi stage hiện tại
    // có phase Won — kể cả deal đã nằm sẵn ở stage vừa được đổi phase sang Won (chưa có mốc).
    "sys:depositDate": {
      label: t("ngayCoc"),
      render: () => item.wonAt || item.stage?.phase === "WON" ? (
        <Input type="date" value={depositDate} className="h-9 text-[13px]"
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            const prev = depositDate;
            setDepositDate(v);
            autoSave({ wonAt: v }, () => setDepositDate(prev));
          }} />
      ) : (
        <p className="px-2 py-1.5 text-[12px] text-slate-400" title={t("nhapDuocKhiDealO")}>{t("chuaCoc")}</p>
      ),
      hasValue: () => !!item.wonAt,
    },
  };

  return { renderers };
}
