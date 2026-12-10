"use client";

import { useId, useState } from "react";
import { FormField, OS_INPUT_CLASS } from "@/components/os/os-ui";
import { saveHubCompanyInfo, saveHubMarketUpdate, saveHubTemplate, saveHubTraining } from "@/actions/company-hub";
import { INFO_KINDS, MARKET_CATEGORIES, TEMPLATE_KINDS, TEMPLATE_STATUSES, TRAINING_KINDS } from "@/lib/company-hub/hub-model";
import type { HubFormOptions, InfoRow, MarketRow, TemplateRow, TrainingRow } from "@/lib/company-hub/hub-store";
import { DEFAULT_SHARING_LEVEL, type SharingLevelCode } from "@/lib/sharing-level";
import { cn } from "@/lib/utils";
import { HubModal, ModalFooter, Note, SelectField, SharingField, TextAreaField, TextField, savedMessage, useHubAction, useHubT } from "@/components/company-hub/hub-ui";

// Form Thêm / Sửa của 4 tab Company Hub (OGS-34). Chỉ người có companyHub.manage mở được (action kiểm lại). Lỗi nhập → câu của
// máy chủ (đã dịch). Link sai định dạng / khác tên miền: vẫn lưu, báo vàng "Link có thể hỏng".

interface BaseProps<T> {
  open: boolean;
  onClose: () => void;
  /** null = thêm mới. */
  row: T | null;
  options: HubFormOptions;
  canViewCore: boolean;
}

const userOptions = (options: HubFormOptions, current: { id: string; name: string } | null) => {
  const list = options.users.map((u) => ({ value: u.id, label: u.name }));
  if (current && !list.some((o) => o.value === current.id)) list.unshift({ value: current.id, label: current.name });
  return list;
};

// ---------- Company Info ----------

export function CompanyInfoForm({ open, onClose, row, options, canViewCore }: BaseProps<InfoRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const [kind, setKind] = useState(row?.kind ?? "PROFILE");
  const [name, setName] = useState(row?.name ?? "");
  const [ownerId, setOwnerId] = useState(row?.owner?.id ?? "");
  const [url, setUrl] = useState(row?.url ?? "");
  const [versionLabel, setVersionLabel] = useState(row?.versionLabel ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubCompanyInfo({ id: row?.id, kind, name, ownerId, url, versionLabel, sharingLevel }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal open={open} title={t(row ? "info.editTitle" : "info.addTitle")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label={t("info.kind")} value={kind} onChange={setKind} options={INFO_KINDS.map((k) => ({ value: k, label: t(`infoKind.${k}`) }))} required />
        <TextField label={t("info.name")} value={name} onChange={setName} required />
        <SelectField label={t("common.owner")} value={ownerId} onChange={setOwnerId} options={userOptions(options, row?.owner ?? null)} required />
        <TextField label={t("info.versionLabel")} value={versionLabel} onChange={setVersionLabel} />
        <TextField label={t("info.url")} value={url} onChange={setUrl} type="url" className="sm:col-span-2" required />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Note>{t("info.note")}</Note>
        </div>
      </div>
    </HubModal>
  );
}

// ---------- Templates & SOP ----------

export function TemplateForm({ open, onClose, row, options, canViewCore }: BaseProps<TemplateRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const listId = useId();
  const [name, setName] = useState(row?.name ?? "");
  const [kind, setKind] = useState(row?.kind ?? "QUOTE");
  const [serviceGroup, setServiceGroup] = useState(row?.serviceGroup ?? "");
  const [ownerId, setOwnerId] = useState(row?.owner?.id ?? "");
  const [lastReviewedAt, setLastReviewedAt] = useState(row?.lastReviewedAt ?? "");
  const [status, setStatus] = useState(row?.status ?? "DRAFT");
  const [url, setUrl] = useState(row?.url ?? "");
  const [versionLabel, setVersionLabel] = useState(row?.versionLabel ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubTemplate({ id: row?.id, name, kind, serviceGroup, ownerId, lastReviewedAt, status, url, versionLabel, sharingLevel }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal open={open} title={t(row ? "templates.editTitle" : "templates.addTitle")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("templates.name")} value={name} onChange={setName} className="sm:col-span-2" required />
        <SelectField label={t("templates.kind")} value={kind} onChange={setKind} options={TEMPLATE_KINDS.map((k) => ({ value: k, label: t(`templateKind.${k}`) }))} required />
        <TextField label={t("templates.serviceGroup")} value={serviceGroup} onChange={setServiceGroup} list={listId} required />
        <datalist id={listId}>
          {options.serviceGroups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <SelectField label={t("common.owner")} value={ownerId} onChange={setOwnerId} options={userOptions(options, row?.owner ?? null)} required />
        <SelectField label={t("templates.status")} value={status} onChange={setStatus} options={TEMPLATE_STATUSES.map((s) => ({ value: s, label: t(`templateStatus.${s}`) }))} required />
        <TextField label={t("templates.lastReviewedAt")} value={lastReviewedAt} onChange={setLastReviewedAt} type="date" />
        <TextField label={t("templates.versionLabel")} value={versionLabel} onChange={setVersionLabel} />
        <TextField label={t("templates.url")} value={url} onChange={setUrl} type="url" className="sm:col-span-2" required />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="space-y-2 sm:col-span-2">
          <Note>{t("templates.driveNote")}</Note>
          <p className="text-[11px] text-slate-500">{t("templates.versionNote")}</p>
        </div>
      </div>
    </HubModal>
  );
}

// ---------- Training & Reference ----------

export function TrainingForm({ open, onClose, row, options, canViewCore }: BaseProps<TrainingRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const orderId = useId();
  const [topic, setTopic] = useState(row?.topic ?? "");
  const [kind, setKind] = useState(row?.kind ?? "DOC");
  const [roleIds, setRoleIds] = useState<string[]>(row?.roles.map((r) => r.id) ?? []);
  const [url, setUrl] = useState(row?.url ?? "");
  const [content, setContent] = useState(row?.content ?? "");
  const [inOnboarding, setInOnboarding] = useState(row?.inOnboarding ?? false);
  const [order, setOrder] = useState(row?.onboardingOrder?.toString() ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const toggleRole = (id: string) => setRoleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const save = async () => {
    const onboardingOrder = order.trim() === "" ? null : Number(order);
    const res = await run(
      () => saveHubTraining({ id: row?.id, topic, kind, roleIds, url, content, inOnboarding, onboardingOrder, sharingLevel }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  const roles = [...options.roles];
  for (const r of row?.roles ?? []) if (!roles.some((x) => x.id === r.id)) roles.push(r);
  return (
    <HubModal open={open} title={t(row ? "training.editTitle" : "training.addTitle")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("training.topic")} value={topic} onChange={setTopic} className="sm:col-span-2" required />
        <SelectField label={t("training.kind")} value={kind} onChange={setKind} options={TRAINING_KINDS.map((k) => ({ value: k, label: t(`trainingKind.${k}`) }))} required />
        <TextField label={t("training.url")} value={url} onChange={setUrl} type="url" />
        <fieldset className="min-w-0 sm:col-span-2">
          <legend className="mb-1 text-[11px] font-medium text-slate-500">{t("training.roles")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => {
              const on = roleIds.includes(r.id);
              return (
                <label
                  key={r.id}
                  className={cn(
                    "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[12px]",
                    on ? "border-[#1E3A2B] bg-[#E1EEDF] text-[#1E3A2B]" : "border-[#E5EAE6] bg-white text-slate-600",
                  )}
                >
                  <input type="checkbox" checked={on} onChange={() => toggleRole(r.id)} className="size-3.5 accent-[#1E3A2B]" />
                  {r.name}
                </label>
              );
            })}
          </div>
          {roleIds.length === 0 && <p className="mt-1 text-[11px] text-slate-500">{t("training.rolesNone")}</p>}
        </fieldset>
        <TextAreaField label={t("training.content")} value={content} onChange={setContent} rows={8} className="sm:col-span-2" hint={t("training.contentHint")} />
        <label className="flex min-h-8 items-center gap-2 text-[12px] text-slate-700">
          <input type="checkbox" checked={inOnboarding} onChange={(e) => setInOnboarding(e.target.checked)} className="size-4 accent-[#1E3A2B]" />
          {t("training.inOnboarding")}
        </label>
        {inOnboarding && (
          <FormField label={t("training.onboardingOrder")} htmlFor={orderId}>
            <input id={orderId} type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} className={cn(OS_INPUT_CLASS, "text-[16px] md:text-[12px]")} />
          </FormField>
        )}
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
      </div>
    </HubModal>
  );
}

// ---------- Market Update ----------

export function MarketUpdateForm({ open, onClose, row, canViewCore }: Omit<BaseProps<MarketRow>, "options">) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const [issueDate, setIssueDate] = useState(row?.issueDate ?? "");
  const [topic, setTopic] = useState(row?.topic ?? "");
  const [category, setCategory] = useState(row?.category ?? "");
  const [source, setSource] = useState(row?.source ?? "");
  const [effectiveDate, setEffectiveDate] = useState(row?.effectiveDate ?? "");
  const [impact, setImpact] = useState(row?.impact ?? "");
  const [followUp, setFollowUp] = useState(row?.followUp ?? "");
  const [notionUrl, setNotionUrl] = useState(row?.notionUrl ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubMarketUpdate({ id: row?.id, issueDate, topic, category, source, effectiveDate, impact, followUp, notionUrl, sharingLevel }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal open={open} title={t(row ? "market.editTitle" : "market.addTitle")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("market.topic")} value={topic} onChange={setTopic} className="sm:col-span-2" required />
        <TextField label={t("market.issueDate")} value={issueDate} onChange={setIssueDate} type="date" required />
        <SelectField label={t("market.category")} value={category} onChange={setCategory} options={MARKET_CATEGORIES.map((c) => ({ value: c, label: t(`marketCategory.${c}`) }))} required />
        <TextField label={t("market.source")} value={source} onChange={setSource} />
        <TextField label={t("market.effectiveDate")} value={effectiveDate} onChange={setEffectiveDate} type="date" />
        <TextAreaField label={t("market.impact")} value={impact} onChange={setImpact} className="sm:col-span-2" />
        <TextAreaField label={t("market.followUp")} value={followUp} onChange={setFollowUp} className="sm:col-span-2" />
        <TextField label={t("market.notionUrl")} value={notionUrl} onChange={setNotionUrl} type="url" className="sm:col-span-2" required />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Note>{t("market.notionNote")}</Note>
        </div>
      </div>
    </HubModal>
  );
}
