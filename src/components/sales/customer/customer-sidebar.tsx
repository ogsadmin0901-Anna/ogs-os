"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setCustomerFieldValue } from "@/actions/custom-fields";
import { listCustomerTeamOptions, setCustomerTeam, type CustomerTeamOption } from "@/actions/crm-customer-team";
import type { CustomerChangeLogItem } from "@/actions/crm-customer-activities";
import type { Customer360 } from "@/actions/crm-customer-360";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CollapsibleCard, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { InlineField, InlineSelectField } from "@/components/sales/customer/inline-field";
import { changeFieldLabel, changeValueLabel, quoteChangeText, viaClaudeChangeText, type ChangeNameMaps } from "@/components/sales/customer/customer-change-format";
import { actionErrorMessage } from "@/lib/action-error";
import { customerProfileHref } from "@/lib/crm/customer-profile-model";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { LeadOptions } from "@/actions/crm-leads";
import { CustomerInsightsCard } from "@/components/crm/customer-insights-section";
import { CustomerCampaignsCard, type CustomerCampaignItem } from "@/components/crm/campaign/customer-campaigns-card";
import { useTranslations } from "next-intl";

// Các thẻ dưới phần Thông tin của tab "Thông tin & Đầu mối": Chiến dịch · Insight · Trường tuỳ chỉnh · Lịch sử thay đổi (5 dòng
// mới nhất). Mỗi khối gập / mở được, nhớ trong localStorage. OGS-59: khối "Thông tin khách hàng" (sửa tại chỗ từng trường)
// chuyển thành phần Thông tin xem / Sửa theo nhóm — src/components/sales/customer/customer-info-panel.tsx.

export interface CustomFieldDef {
  id: string;
  name: string;
  type: string;
  options: string | null;
}

interface CustomerSidebarProps {
  base: string;
  data: Customer360;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  customFields: CustomFieldDef[];
  fieldValues: Record<string, string>;
  recentChanges: CustomerChangeLogItem[];
  /** Nguồn lead — tên cho dòng lịch sử đổi nguồn. */
  leadOptions?: LeadOptions;
  /** Hồ sơ khách đọc được (null = không đọc được → ẩn thẻ chiến dịch / insight). */
  profile?: { spaceId: string } | null;
  /** Chiến dịch có khách này (QMSDEV-20). */
  campaigns?: CustomerCampaignItem[];
}

function parseOptions(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

const LINK = "font-medium text-blue-700 hover:text-blue-800 hover:underline";

function safeUrl(value: string): string | null {
  try {
    const u = new URL(value.includes("://") ? value : `https://${value}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export function CustomerSidebar({ base, data, members, customFields, fieldValues, recentChanges, leadOptions, profile: prof, campaigns }: CustomerSidebarProps) {
  const t = useTranslations("components.sales.customer.customerSidebar");
  const router = useRouter();
  const c = data.customer;
  const canEdit = data.customerPermissions.edit;
  const maps: ChangeNameMaps = useMemo(
    () => ({
      people: new Map([...members, ...(c.owner ? [c.owner] : [])].map((m) => [m.id, m.name])),
      fields: new Map(customFields.map((f) => [f.id, f.name])),
      refs: new Map((leadOptions?.sources ?? []).map((x) => [x.id, x.name])),
    }),
    [members, customFields, c.owner, leadOptions],
  );

  // OGS-174: nhóm phụ trách của khách — ai mở được hồ sơ cũng thấy; chỉ CEO / Admin đổi (server kiểm lại).
  const canSetTeam = data.customerPermissions.setTeam;
  const [teamOptions, setTeamOptions] = useState<CustomerTeamOption[]>([]);
  useEffect(() => {
    if (!canSetTeam) return;
    let alive = true;
    listCustomerTeamOptions()
      .then((rows) => {
        if (alive) setTeamOptions(rows);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [canSetTeam]);
  const teamSelect = [
    { value: "", label: t("chuaGanNhom") },
    ...(c.team && !teamOptions.some((o) => o.id === c.team?.id) ? [{ value: c.team.id, label: c.team.name }] : []),
    ...teamOptions.map((o) => ({ value: o.id, label: o.name })),
  ];

  async function saveTeam(value: string) {
    try {
      await setCustomerTeam(c.id, value || null);
      toast.success(t("daGanNhom"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocNhom")));
      throw err;
    }
  }

  async function saveCustom(fieldId: string, value: string) {
    try {
      await setCustomerFieldValue(c.id, fieldId, value);
      toast.success(t("daLuu"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocTruongTuy")));
      throw err;
    }
  }

  return (
    <div className="space-y-3">
      {prof && campaigns && <CustomerCampaignsCard spaceId={prof.spaceId} items={campaigns} />}

      {/* Insight KH (EXC-2291) — OGS-16: chuyển từ popup Kanban (đã bỏ) sang trang khách. */}
      {prof && <CustomerInsightsCard customerId={c.id} />}

      <CollapsibleCard id="team" title={t("nhomPhuTrach")} icon={<Icon name="building" size={14} />} bodyClassName="px-4 pb-3 pt-0">
        <InlineSelectField
          label={t("nhomPhuTrach")}
          emptyLabel={t("chuaGanNhom")}
          value={c.team?.id ?? ""}
          canEdit={canSetTeam}
          options={teamSelect}
          onSave={saveTeam}
        />
        {!c.team && <p className="mt-1 text-[12px] text-slate-500">{t("goiYNhom")}</p>}
      </CollapsibleCard>

      {customFields.length > 0 && (
        <CollapsibleCard id="custom" title={t("truongTuyChinh")} icon={<Icon name="note" size={14} />} mobileCollapsed bodyClassName="px-4 pb-3 pt-0" meta={customFields.length}>
          <div className="space-y-0.5">
            {customFields.map((f) => {
              const val = fieldValues[f.id] ?? "";
              if (f.type === "SELECT") {
                return (
                  <InlineSelectField
                    key={f.id}
                    label={f.name}
                    emptyLabel={t("chon", { value: f.name.toLowerCase() })}
                    value={val}
                    canEdit={canEdit}
                    options={[{ value: "", label: t("trong") }, ...parseOptions(f.options).map((o) => ({ value: o, label: o }))]}
                    onSave={(v) => saveCustom(f.id, v)}
                  />
                );
              }
              if (f.type === "CHECKBOX") {
                return <CheckboxField key={f.id} label={f.name} checked={val === "true"} canEdit={canEdit} onSave={(v) => saveCustom(f.id, v ? "true" : "false")} />;
              }
              return (
                <InlineField
                  key={f.id}
                  label={f.name}
                  emptyLabel={t("them", { value: f.name.toLowerCase() })}
                  value={val}
                  canEdit={canEdit}
                  kind={f.type === "TEXTAREA" ? "textarea" : f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"}
                  maxLength={f.type === "TEXTAREA" ? 5000 : 500}
                  onSave={(v) => saveCustom(f.id, v)}
                  renderValue={(v) => {
                    if (f.type === "DATE" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10).split("-").reverse().join("/");
                    if (f.type === "URL") {
                      const href = safeUrl(v);
                      return href ? <a href={href} target="_blank" rel="noopener noreferrer" className={`${LINK} break-all`}>{v}</a> : v;
                    }
                    return <span className="whitespace-pre-line">{v}</span>;
                  }}
                />
              );
            })}
          </div>
        </CollapsibleCard>
      )}

      <CollapsibleCard
        id="changes"
        title={t("lichSuThayDoi")}
        icon={<Icon name="history" size={14} />}
        defaultOpen={false}
        meta={data.counts.changes || undefined}
        bodyClassName="px-4 pb-3 pt-0"
      >
        {recentChanges.length === 0 ? (
          <p className="py-1 text-[12px] text-slate-500">{t("chuaCoThayDoiNao")}</p>
        ) : (
          <>
            <ol className="space-y-2.5 border-l border-slate-200 pl-3">
              {recentChanges.slice(0, 5).map((l) => (
                <li key={l.id} className="relative text-[12px]">
                  <span className="absolute -left-[16.5px] top-1.5 h-2 w-2 rounded-full bg-slate-300 ring-2 ring-white" aria-hidden />
                  <ChangeText log={l} maps={maps} />
                  <p className="text-slate-500">
                    {formatVnDateTime(l.createdAt)} ·{" "}
                    <UserCardTrigger userId={l.user.id} name={l.user.name} className="hover:underline">
                      {l.user.name}
                    </UserCardTrigger>
                  </p>
                </li>
              ))}
            </ol>
            <Link href={customerProfileHref(base, "info", { section: "history" })} className={`mt-3 inline-flex items-center gap-1 rounded text-[12px] font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
              {t("xemTatCaThayDoi", { changes: data.counts.changes })}
            </Link>
          </>
        )}
      </CollapsibleCard>
    </div>
  );
}

export function ChangeText({ log, maps }: { log: CustomerChangeLogItem; maps: ChangeNameMaps }) {
  const tCustomerChangeFormat = useTranslations("components.sales.customer.customerChangeFormat");
  const t = useTranslations("components.sales.customer.customerSidebar");
  if (log.field === "created") return <p className="font-medium text-slate-800">{t("taoKhachHang")}</p>;
  const viaClaude = viaClaudeChangeText(tCustomerChangeFormat, log.field, log.newValue);
  if (viaClaude) return <p className="break-words font-medium text-violet-700">{viaClaude}</p>;
  const quote = quoteChangeText(tCustomerChangeFormat, log.field, log.newValue);
  if (quote) return <p className="break-words text-slate-700">{quote}</p>;
  const before = changeValueLabel(tCustomerChangeFormat, log.field, log.oldValue, maps);
  const after = changeValueLabel(tCustomerChangeFormat, log.field, log.newValue, maps);
  return (
    <p className="break-words text-slate-700">
      <span className="font-semibold text-slate-800">{changeFieldLabel(tCustomerChangeFormat, log.field, maps)}</span>
      {": "}
      {before ? <span className="text-slate-500 line-through decoration-slate-400">{before}</span> : <span className="italic text-slate-500">{t("trong2")}</span>}
      <span className="mx-1 text-slate-500" aria-label={t("doiThanh")}>→</span>
      {after ? <span className="font-medium text-slate-900">{after}</span> : <span className="italic text-slate-500">{t("trong2")}</span>}
    </p>
  );
}

function CheckboxField({ label, checked, canEdit, onSave }: { label: string; checked: boolean; canEdit: boolean; onSave: (v: boolean) => Promise<void> }) {
  return (
    <label className={`-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2 ${canEdit ? "cursor-pointer hover:bg-slate-50" : ""}`}>
      <span className="text-[12px] font-medium text-slate-500">{label}</span>
      <input
        type="checkbox"
        defaultChecked={checked}
        disabled={!canEdit}
        onChange={(e) => {
          const next = e.currentTarget.checked;
          const box = e.currentTarget;
          onSave(next).catch(() => {
            box.checked = !next;
          });
        }}
        className="h-4 w-4 rounded border-slate-300 accent-blue-600"
      />
    </label>
  );
}
