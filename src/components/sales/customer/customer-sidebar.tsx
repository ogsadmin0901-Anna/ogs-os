"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import { setCustomerFieldValue } from "@/actions/custom-fields";
import type { CustomerChangeLogItem } from "@/actions/crm-customer-activities";
import type { Customer360 } from "@/actions/crm-customer-360";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { CustomerMetricTiles } from "@/components/sales/customer/customer-metric-tiles";
import { Avatar, CollapsibleCard, FOCUS_RING, TagChips, splitTags } from "@/components/sales/customer/customer-ui";
import { InlineField, InlineSelectField } from "@/components/sales/customer/inline-field";
import { changeFieldLabel, changeValueLabel, type ChangeNameMaps } from "@/components/sales/customer/customer-change-format";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import type { LeadOptions } from "@/actions/crm-leads";
import type { CustomerProfile } from "@/actions/crm-customer-profile";
import { LeadSourceQuickActions, ProfileFields } from "@/components/crm/customer-profile-sections";
import { CustomerInsightsCard } from "@/components/crm/customer-insights-section";
import { CustomerCampaignsCard, type CustomerCampaignItem } from "@/components/crm/campaign/customer-campaigns-card";
import { groupSelectOptions } from "@/lib/crm/customer-group-model";
import { catalogSelectOptions } from "@/lib/crm/customer-catalog-model";

// Cột trái thẻ khách hàng (kiểu Bitrix24): Tổng quan (chỉ số) · Thông tin khách hàng (sửa tại chỗ từng trường)
// · Trường tuỳ chỉnh · Lịch sử thay đổi (5 dòng mới nhất). Mỗi khối gập / mở được, nhớ trong localStorage.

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
  /** ?tab=info (link cũ) → mở sẵn khối thông tin kể cả trên mobile. */
  forceInfoOpen?: boolean;
  /** Nguồn lead + nhóm khách cho các ô chọn. */
  leadOptions?: LeadOptions;
  /**
   * Hồ sơ khách (loại liên hệ, tỉnh thành, vị trí, người mang khách về…) — null = không đọc được (ẩn các khối hồ sơ).
   * `canManageCatalog` = "pipeline.manage" (thêm nhanh nguồn lead).
   */
  profile?: { spaceId: string; profile: CustomerProfile; canManageCatalog: boolean } | null;
  /** Chiến dịch có khách này (QMSDEV-20). */
  campaigns?: CustomerCampaignItem[];
  /** Stage khách hàng hiện tại (EXC-1953) — chỉ đọc, đổi ở ô Stage trong Sheet của trang Khách hàng. null = không đọc được. */
  customerStage?: string | null;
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

export function CustomerSidebar({ base, data, members, customFields, fieldValues, recentChanges, forceInfoOpen = false, leadOptions, profile: prof, campaigns, customerStage }: CustomerSidebarProps) {
  const router = useRouter();
  const c = data.customer;
  const canEdit = data.customerPermissions.edit;
  const memberOptions = useMemo(() => {
    const list = c.owner && !members.some((m) => m.id === c.owner!.id) ? [c.owner, ...members] : members;
    return [{ value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> }, ...list.map((m) => personOption(m))];
  }, [members, c.owner]);
  const maps: ChangeNameMaps = useMemo(
    () => ({
      people: new Map([...members, ...(c.owner ? [c.owner] : [])].map((m) => [m.id, m.name])),
      fields: new Map(customFields.map((f) => [f.id, f.name])),
      refs: new Map((leadOptions?.sources ?? []).map((x) => [x.id, x.name])),
    }),
    [members, customFields, c.owner, leadOptions],
  );
  const sourceOptions = useMemo(
    () => [
      { value: "", label: "Chưa gán" },
      ...(leadOptions?.sources ?? []).filter((s) => s.active || s.id === c.leadSource?.id).map((s) => ({ value: s.id, label: s.name })),
    ],
    [leadOptions, c.leadSource?.id],
  );
  const groupOptions = useMemo(() => groupSelectOptions(leadOptions?.customerGroups ?? [], c.customerGroup?.id), [leadOptions, c.customerGroup?.id]);
  // OGS-57: Ngành (bỏ chọn được), Trạng thái hồ sơ (khách đã có thì không bỏ trống được; khách cũ chưa có thì chưa bắt buộc).
  const industryOptions = useMemo(() => catalogSelectOptions(leadOptions?.industries ?? [], c.industry?.id, "Chưa chọn"), [leadOptions, c.industry?.id]);
  const statusOptions = useMemo(
    () => catalogSelectOptions(leadOptions?.profileStatuses ?? [], c.profileStatus?.id, c.profileStatus ? null : "Chưa có"),
    [leadOptions, c.profileStatus],
  );
  async function save(patch: Record<string, string | null>) {
    try {
      await updateCustomer(c.id, patch);
      toast.success("Đã lưu");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được thông tin khách"));
      throw err;
    }
  }

  async function saveCustom(fieldId: string, value: string) {
    try {
      await setCustomerFieldValue(c.id, fieldId, value);
      toast.success("Đã lưu");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được trường tuỳ chỉnh"));
      throw err;
    }
  }

  const field = (key: "name" | "phone" | "email" | "company" | "address" | "tags" | "notes" | "legacyCode") => ({
    value: (c[key] ?? "") as string,
    canEdit,
    onSave: (v: string) => save({ [key]: v || null }),
  });

  return (
    <div className="space-y-3">
      <CollapsibleCard id="overview" title="Tổng quan" icon={<Icon name="activity" size={14} />} bodyClassName="px-4 pb-4 pt-0.5">
        <CustomerMetricTiles data={data} />
      </CollapsibleCard>

      <CollapsibleCard
        id="info"
        title="Thông tin khách hàng"
        icon={<Icon name="user" size={14} />}
        mobileCollapsed
        forceOpen={forceInfoOpen}
        bodyClassName="px-4 pb-3 pt-0"
        meta={canEdit ? undefined : "Chỉ xem"}
      >
        <div className="space-y-0.5">
          {c.code && (
            <div className="flex items-center justify-between py-1.5 text-[13px]" title="Mã do hệ thống cấp, không sửa được">
              <span className="text-slate-500">Mã KH</span>
              <span className="font-mono text-slate-800">{c.code}</span>
            </div>
          )}
          <InlineField label="Mã cũ" emptyLabel="Thêm mã cũ" maxLength={50} placeholder="VD KH000123" {...field("legacyCode")}
            renderValue={(v) => <span className="font-mono">{v}</span>} />
          {leadOptions && (
            <>
              <InlineSelectField
                label="Trạng thái hồ sơ"
                emptyLabel="Chọn trạng thái"
                value={c.profileStatus?.id ?? ""}
                options={statusOptions}
                canEdit={canEdit}
                onSave={(v) => save({ profileStatusId: v || null })}
              />
              <InlineSelectField
                label="Ngành"
                emptyLabel="Chọn ngành"
                value={c.industry?.id ?? ""}
                options={industryOptions}
                canEdit={canEdit}
                onSave={(v) => save({ industryId: v || null })}
              />
            </>
          )}
          {customerStage && (
            <div className="flex items-center justify-between gap-3 py-1.5 text-[13px]" title="Đổi stage ở ô Stage trong Sheet của trang Khách hàng">
              <span className="text-slate-500">Stage khách hàng</span>
              <span className="truncate font-medium text-slate-800">{customerStage}</span>
            </div>
          )}
          <InlineField label="Tên khách hàng" emptyLabel="Thêm tên" required maxLength={200} {...field("name")} />
          <InlineField
            label="Số điện thoại"
            emptyLabel="Thêm số điện thoại"
            kind="tel"
            maxLength={50}
            {...field("phone")}
            renderValue={(v) => <a href={`tel:${v.replace(/[^\d+]/g, "")}`} className={LINK}>{v}</a>}
          />
          <InlineField
            label="Email"
            emptyLabel="Thêm email"
            kind="email"
            maxLength={200}
            {...field("email")}
            renderValue={(v) => <a href={`mailto:${v}`} className={`${LINK} break-all`}>{v}</a>}
          />
          <InlineField label="Công ty" emptyLabel="Thêm công ty" maxLength={200} {...field("company")} />
          <InlineField label="Địa chỉ" emptyLabel="Thêm địa chỉ" kind="textarea" maxLength={1000} {...field("address")} />
          <InlineSelectField
            label="Người phụ trách"
            emptyLabel="Gán người phụ trách"
            value={c.owner?.id ?? ""}
            options={memberOptions}
            // Đổi người phụ trách cần "Sửa khách hàng của người khác" (kể cả với khách của mình).
            canEdit={canEdit && data.customerPermissions.reassign}
            onSave={(v) => save({ ownerId: v || null })}
            renderValue={(v) => {
              const name = memberOptions.find((o) => o.value === v)?.label ?? "";
              const person = members.find((m) => m.id === v) ?? (c.owner?.id === v ? c.owner : null);
              return (
                <UserCardTrigger userId={v} name={name} className="inline-flex min-w-0 items-center gap-2">
                  <Avatar name={name} avatarUrl={person?.avatarUrl} size={22} />
                  <span className="font-medium hover:underline">{name}</span>
                </UserCardTrigger>
              );
            }}
          />
          {prof && <ProfileFields customerId={c.id} profile={prof.profile} members={members} canEdit={canEdit} />}
          <InlineSelectField
            label="Nguồn khách"
            emptyLabel="Chọn nguồn khách"
            value={c.leadSource?.id ?? ""}
            options={sourceOptions}
            canEdit={canEdit}
            onSave={(v) => save({ leadSourceId: v || null })}
          />
          {prof?.canManageCatalog && canEdit && <LeadSourceQuickActions spaceId={prof.spaceId} />}
          {/* Nhóm khách (EXC-2176) — cùng giá trị với cột Nhóm khách ở Sheet; danh mục ở Cài đặt → Nhóm khách hàng. */}
          {leadOptions && (
            <InlineSelectField
              label="Nhóm khách"
              emptyLabel="Chọn nhóm khách"
              value={c.customerGroup?.id ?? ""}
              options={groupOptions}
              canEdit={canEdit}
              onSave={(v) => save({ customerGroupId: v || null })}
            />
          )}
          <InlineField
            label="Tags"
            emptyLabel="Thêm tag"
            maxLength={500}
            hint="Phân cách bằng dấu phẩy · Enter lưu"
            placeholder="VD: vip, enterprise"
            {...field("tags")}
            renderValue={(v) => <TagChips tags={splitTags(v)} />}
          />
          <InlineField
            label="Ghi chú"
            emptyLabel="Thêm ghi chú"
            kind="textarea"
            maxLength={5000}
            {...field("notes")}
            renderValue={(v) => <span className="whitespace-pre-line">{v}</span>}
          />
        </div>
      </CollapsibleCard>

      {prof && campaigns && <CustomerCampaignsCard spaceId={prof.spaceId} items={campaigns} />}

      {/* Insight KH (EXC-2291) — OGS-16: chuyển từ popup Kanban (đã bỏ) sang trang khách. */}
      {prof && <CustomerInsightsCard customerId={c.id} />}

      {customFields.length > 0 && (
        <CollapsibleCard id="custom" title="Trường tuỳ chỉnh" icon={<Icon name="note" size={14} />} mobileCollapsed bodyClassName="px-4 pb-3 pt-0" meta={customFields.length}>
          <div className="space-y-0.5">
            {customFields.map((f) => {
              const val = fieldValues[f.id] ?? "";
              if (f.type === "SELECT") {
                return (
                  <InlineSelectField
                    key={f.id}
                    label={f.name}
                    emptyLabel={`Chọn ${f.name.toLowerCase()}`}
                    value={val}
                    canEdit={canEdit}
                    options={[{ value: "", label: "— Trống —" }, ...parseOptions(f.options).map((o) => ({ value: o, label: o }))]}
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
                  emptyLabel={`Thêm ${f.name.toLowerCase()}`}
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
        title="Lịch sử thay đổi"
        icon={<Icon name="history" size={14} />}
        defaultOpen={false}
        meta={data.counts.changes || undefined}
        bodyClassName="px-4 pb-3 pt-0"
      >
        {recentChanges.length === 0 ? (
          <p className="py-1 text-[12px] text-slate-500">Chưa có thay đổi nào được ghi lại.</p>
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
            <Link href={`${base}?tab=history`} scroll={false} className={`mt-3 inline-flex items-center gap-1 rounded text-[12px] font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
              Xem tất cả {data.counts.changes} thay đổi
            </Link>
          </>
        )}
      </CollapsibleCard>
    </div>
  );
}

export function ChangeText({ log, maps }: { log: CustomerChangeLogItem; maps: ChangeNameMaps }) {
  if (log.field === "created") return <p className="font-medium text-slate-800">Tạo khách hàng</p>;
  const before = changeValueLabel(log.field, log.oldValue, maps);
  const after = changeValueLabel(log.field, log.newValue, maps);
  return (
    <p className="break-words text-slate-700">
      <span className="font-semibold text-slate-800">{changeFieldLabel(log.field, maps)}</span>
      {": "}
      {before ? <span className="text-slate-500 line-through decoration-slate-400">{before}</span> : <span className="italic text-slate-500">trống</span>}
      <span className="mx-1 text-slate-500" aria-label="đổi thành">→</span>
      {after ? <span className="font-medium text-slate-900">{after}</span> : <span className="italic text-slate-500">trống</span>}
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
