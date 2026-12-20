"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormGrid } from "@/components/os/os-ui";
import { FinModal, ModalFooter, MoneyField, SelectField, TextAreaField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { createAdsCampaign, updateAdsCampaign } from "@/actions/commerce-ads";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import type { AdsCampaignRow, AdsFormOptions } from "@/lib/commerce/commerce-types";
import { useTranslations } from "next-intl";

// Form tạo / sửa chiến dịch Media Ads (OGS-81). Khách → chỉ hiện dự án gắn khách đó mà người dùng xem được. Server kiểm lại mọi thứ
// (quyền, khách – dự án, người còn hoạt động) và ghi log từng trường đổi.

export function AdsCampaignFormDialog({
  open,
  onClose,
  initial,
  options,
}: {
  open: boolean;
  onClose: () => void;
  /** null = tạo mới. */
  initial: AdsCampaignRow | null;
  options: AdsFormOptions;
}) {
  const t = useTranslations("components.commerce.adsCampaignForm");
  const { t: ct } = useCommerceT();
  const router = useRouter();
  const { run, busy } = useFinanceAction();
  const [customerId, setCustomerId] = useState(initial?.customer?.id ?? "");
  const [projectId, setProjectId] = useState(initial?.project?.id ?? "");
  const [picUserId, setPicUserId] = useState(initial?.pic?.id ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [objective, setObjective] = useState(initial?.objective ?? "");
  const [budget, setBudget] = useState<number | null>(initial ? initial.facts.budget : null);
  const [startDate, setStartDate] = useState(initial?.startDate ?? "");
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [brief, setBrief] = useState(initial?.brief ?? "");
  const [skuText, setSkuText] = useState(initial?.skuText ?? "");
  const [cpa, setCpa] = useState<number | null>(initial?.cpaThresholdVnd ?? null);
  const [roas, setRoas] = useState(initial?.roasThreshold === null || initial?.roasThreshold === undefined ? "" : String(initial.roasThreshold));
  const [approverId, setApproverId] = useState(initial?.changeApprover?.id ?? "");
  const [archived, setArchived] = useState(initial?.archived ?? false);

  // Khách / dự án hiện tại của chiến dịch có thể không còn trong danh sách (đã gỡ liên kết / không xem được) → vẫn hiện để giữ nguyên.
  const customers = [...options.customers];
  if (initial?.customer && !customers.some((c) => c.value === initial.customer!.id)) {
    customers.unshift({ value: initial.customer.id, label: initial.customer.name, projects: initial.project ? [{ value: initial.project.id, label: initial.project.name }] : [] });
  }
  const projects = customers.find((c) => c.value === customerId)?.projects ?? [];
  const users = [...options.users];
  for (const u of [initial?.pic, initial?.changeApprover]) if (u && !users.some((x) => x.value === u.id)) users.unshift({ value: u.id, label: u.name });

  async function save() {
    const payload = {
      customerId,
      projectId,
      picUserId,
      name,
      objective,
      approvedBudgetVnd: budget,
      startDate,
      endDate,
      brief,
      skuText,
      cpaThresholdVnd: cpa,
      roasThreshold: roas.trim() ? Number(roas) : null,
      changeApproverId: approverId || null,
      archived,
    };
    const result = initial
      ? await run(() => updateAdsCampaign(initial.id, payload), ct("ads.form.saved"))
      : await run(() => createAdsCampaign(payload), ct("ads.form.created"));
    if (result === null) return;
    onClose();
    if (!initial && "id" in result) router.push(`/commerce/ads/${result.id}`);
  }

  return (
    <FinModal
      open={open}
      title={initial ? ct("ads.form.editTitle") : ct("ads.form.createTitle")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} saveLabel={ct("ads.form.save")} />}
    >
      {customers.length === 0 && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{ct("ads.form.noCustomers")}</p>}
      <FormGrid>
        <TextField label={`${ct("field.campaignName")} *`} value={name} onChange={setName} className="sm:col-span-2" />
        <SelectField
          label={`${ct("field.customerId")} *`}
          value={customerId}
          onChange={(v) => {
            setCustomerId(v);
            const next = customers.find((c) => c.value === v)?.projects ?? [];
            setProjectId(next.length === 1 ? next[0].value : "");
          }}
          options={customers}
          placeholder={ct("ads.form.choose")}
        />
        <SelectField label={`${ct("field.projectId")} *`} value={projectId} onChange={setProjectId} options={projects} placeholder={ct("ads.form.choose")} />
        {customerId && projects.length === 0 && <p className="text-[11px] text-amber-700 sm:col-span-2 lg:col-span-4">{ct("ads.form.noProjectHint")}</p>}
        <SelectField label={`${ct("field.picUserId")} *`} value={picUserId} onChange={setPicUserId} options={users} placeholder={ct("ads.form.choose")} />
        <MoneyField label={`${ct("field.approvedBudgetVnd")} *`} value={budget} onChange={setBudget} />
        <TextField label={`${ct("field.startDate")} *`} type="date" value={startDate} onChange={setStartDate} />
        <TextField label={`${ct("field.endDate")} *`} type="date" value={endDate} onChange={setEndDate} />
        <TextField label={`${ct("field.objective")} *`} value={objective} onChange={setObjective} className="sm:col-span-2 lg:col-span-4" />
        <MoneyField label={ct("field.cpaThresholdVnd")} value={cpa} onChange={setCpa} />
        <TextField label={ct("field.roasThreshold")} value={roas} onChange={(v) => setRoas(v.replace(/[^0-9.,]/g, "").replace(",", "."))} placeholder={t("vd35")} />
        <SelectField label={ct("field.changeApproverId")} value={approverId} onChange={setApproverId} options={users} allowEmpty placeholder={ct("ads.form.none")} className="sm:col-span-2" />
        <TextAreaField label={ct("field.brief")} value={brief} onChange={setBrief} className="sm:col-span-2" />
        <TextAreaField label={ct("field.skuText")} value={skuText} onChange={setSkuText} className="sm:col-span-2" />
        {initial && (
          <label className="flex items-center gap-1.5 text-[12px] text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} className="size-3.5 accent-os-primary" />
            {ct("field.archived")}
          </label>
        )}
      </FormGrid>
    </FinModal>
  );
}
