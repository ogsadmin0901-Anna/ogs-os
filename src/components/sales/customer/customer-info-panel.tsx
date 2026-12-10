"use client";

import { useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import { updateCustomerProfile, type CustomerProfile, type CustomerProfilePatch } from "@/actions/crm-customer-profile";
import type { Customer360 } from "@/actions/crm-customer-360";
import type { CustomerInfo } from "@/actions/crm-customer-info";
import type { LeadOptions } from "@/actions/crm-leads";
import { CustomSelect } from "@/components/custom-select";
import { MODAL_INPUT, MODAL_TEXTAREA } from "@/components/goals/goal-modal";
import { CustomerCodeDialog } from "@/components/sales/customer/customer-code-dialog";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING, TagChips, splitTags } from "@/components/sales/customer/customer-ui";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { actionErrorMessage } from "@/lib/action-error";
import { catalogSelectOptions } from "@/lib/crm/customer-catalog-model";
import { groupSelectOptions } from "@/lib/crm/customer-group-model";
import { isActiveBlockedMessage, isValidWebsite, WEBSITE_INVALID } from "@/lib/crm/customer-info-model";
import { DEFAULT_COUNTRY, VN_PROVINCES } from "@/lib/crm/customer-profile";

// Phần "Thông tin" của tab Thông tin & Đầu mối (OGS-59). Mặc định CHỈ XEM, chia nhóm: Cơ bản · Liên hệ chung · Trạng thái &
// PIC · Nguồn · Pháp nhân & hoá đơn · Tags & ghi chú; cuối phần: người tạo, ngày tạo, ngày sửa. Bấm "Sửa" → form cùng nhóm,
// Lưu gửi các trường ĐÃ ĐỔI: trường khách qua updateCustomer (luật Active + quyền hoá đơn kiểm ở server), trường hồ sơ cũ
// (quốc gia, tỉnh, ngày bắt đầu, người mang khách về, điểm mạnh / yếu) qua updateCustomerProfile.
// Chặn chuyển Active → báo ngay dưới ô Trạng thái hồ sơ ("Thiếu: …"). Không có quyền hoá đơn → không có 3 ô hoá đơn
// (server cũng không gửi giá trị xuống).

type Member = { id: string; name: string; avatarUrl?: string | null };
type PartnerOption = { id: string; name: string };

interface Props {
  spaceId: string;
  data: Customer360;
  info: CustomerInfo;
  profile: CustomerProfile | null;
  members: Member[];
  leadOptions?: LeadOptions;
  partners: PartnerOption[];
  /** Stage khách hàng (EXC-1953) — chỉ xem. */
  customerStage?: string | null;
  /** Quản trị danh mục CRM ("pipeline.manage") — hiện link sửa danh mục Đối tác. */
  canManageCatalog: boolean;
}

const CUSTOMER_KEYS = [
  "name", "brand", "industryId", "website", "phone", "email", "company", "address", "profileStatusId", "ownerId",
  "customerGroupId", "contactUnknownReason", "leadSourceId", "partnerId", "legalEntity", "taxCode", "invoiceName", "billingAddress",
  "tags", "notes",
] as const;
const PROFILE_KEYS = ["country", "province", "startDate", "referrerId", "strengths", "weaknesses"] as const;
type DraftKey = (typeof CUSTOMER_KEYS)[number] | (typeof PROFILE_KEYS)[number];
type Draft = Record<DraftKey, string>;

function initialDraft(c: Customer360["customer"], info: CustomerInfo, p: CustomerProfile | null): Draft {
  return {
    name: c.name,
    brand: info.brand ?? "",
    industryId: c.industry?.id ?? "",
    website: info.website ?? "",
    phone: c.phone ?? "",
    email: c.email ?? "",
    company: c.company ?? "",
    address: c.address ?? "",
    profileStatusId: c.profileStatus?.id ?? "",
    ownerId: c.owner?.id ?? "",
    customerGroupId: c.customerGroup?.id ?? "",
    contactUnknownReason: info.contactUnknownReason ?? "",
    leadSourceId: c.leadSource?.id ?? "",
    partnerId: info.partner?.id ?? "",
    legalEntity: info.legalEntity ?? "",
    taxCode: info.billing?.taxCode ?? "",
    invoiceName: info.billing?.invoiceName ?? "",
    billingAddress: info.billing?.billingAddress ?? "",
    tags: c.tags ?? "",
    notes: c.notes ?? "",
    country: p?.country ?? "",
    province: p?.province ?? "",
    startDate: p?.startDate ?? "",
    referrerId: p?.referrer?.id ?? "",
    strengths: p?.strengths ?? "",
    weaknesses: p?.weaknesses ?? "",
  };
}

/** Ô chọn người: "Chưa gán" + thành viên (người đang giữ mà không còn trong space vẫn hiện). */
function peopleOptions(members: Member[], current: Member | null | undefined) {
  const list = current && !members.some((m) => m.id === current.id) ? [current, ...members] : members;
  return [{ value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> }, ...list.map((m) => personOption(m))];
}

const EMPTY = <span className="text-slate-400">—</span>;
const LINK = "font-medium text-blue-700 hover:text-blue-800 hover:underline";

const textOrDash = (v: string | null | undefined): ReactNode => (v && v.trim() ? v : EMPTY);

function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex items-start gap-3 py-1.5" title={hint}>
      <dt className="w-[150px] shrink-0 pt-px text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="m-0 min-w-0 flex-1 break-words text-[13px] text-slate-800">{children}</dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-2 first:border-t-0 first:pt-0">
      <h3 className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      <dl className="m-0">{children}</dl>
    </section>
  );
}

/** Ô của form sửa: nhãn + control + lỗi (đỏ, dưới ô). */
function Field({ label, htmlFor, error, errorId, hint, children, wide }: {
  label: string;
  htmlFor?: string;
  error?: string | null;
  errorId?: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`space-y-1 ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-600">{label}</label>
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-[12px] text-red-600">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export function CustomerInfoPanel({ spaceId, data, info, profile, members, leadOptions, partners, customerStage, canManageCatalog }: Props) {
  const router = useRouter();
  const uid = useId();
  const c = data.customer;
  const canEdit = data.customerPermissions.edit;
  const canReassign = data.customerPermissions.reassign;
  const canBilling = info.canViewBilling;
  // OGS-93: chỉ Admin hệ thống thấy nút "Đổi mã" (server kiểm lại).
  const canChangeCode = data.customerPermissions.changeCode;
  const [codeOpen, setCodeOpen] = useState(false);
  const initial = useMemo(() => initialDraft(c, info, profile), [c, info, profile]);
  const [editing, setEditing] = useState(false);
  const [d, setD] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"name" | "website" | "profileStatusId", string>>>({});

  const set = (patch: Partial<Draft>) => {
    setD((prev) => ({ ...prev, ...patch }));
    const keys = Object.keys(patch);
    // Sửa pháp nhân / PIC / lý do cũng gỡ lỗi chặn Active (người dùng đang bổ sung đúng thứ còn thiếu).
    setErrors((prev) => {
      const next = { ...prev };
      for (const k of keys) delete next[k as keyof typeof next];
      if (keys.some((k) => k === "legalEntity" || k === "ownerId" || k === "contactUnknownReason")) delete next.profileStatusId;
      return next;
    });
  };

  const ownerOptions = useMemo(() => peopleOptions(members, c.owner), [members, c.owner]);
  const referrer = profile?.referrer ?? null;
  const referrerOptions = useMemo(() => peopleOptions(members, referrer), [members, referrer]);
  const statusOptions = useMemo(
    () => catalogSelectOptions(leadOptions?.profileStatuses ?? [], c.profileStatus?.id, c.profileStatus ? null : "Chưa có"),
    [leadOptions, c.profileStatus],
  );
  const industryOptions = useMemo(() => catalogSelectOptions(leadOptions?.industries ?? [], c.industry?.id, "Chưa chọn"), [leadOptions, c.industry?.id]);
  const groupOptions = useMemo(() => groupSelectOptions(leadOptions?.customerGroups ?? [], c.customerGroup?.id), [leadOptions, c.customerGroup?.id]);
  const sourceOptions = useMemo(
    () => [
      { value: "", label: "Chưa gán" },
      ...(leadOptions?.sources ?? []).filter((s) => s.active || s.id === c.leadSource?.id).map((s) => ({ value: s.id, label: s.name })),
    ],
    [leadOptions, c.leadSource?.id],
  );
  const partnerOptions = useMemo(() => {
    const list = info.partner && !partners.some((p) => p.id === info.partner!.id) ? [info.partner, ...partners] : partners;
    return [{ value: "", label: "Không có" }, ...list.map((p) => ({ value: p.id, label: p.name }))];
  }, [partners, info.partner]);
  const isVn = !d.country.trim() || d.country.trim() === DEFAULT_COUNTRY;
  const provinceOptions = useMemo(() => {
    const list: string[] = [...VN_PROVINCES];
    if (d.province && !list.includes(d.province)) list.unshift(d.province);
    return [{ value: "", label: "Chưa chọn" }, ...list.map((p) => ({ value: p, label: p }))];
  }, [d.province]);

  function startEdit() {
    setD(initial);
    setErrors({});
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const nextErrors: typeof errors = {};
    if (!d.name.trim()) nextErrors.name = "Nhập tên khách hàng";
    if (d.website.trim() && !isValidWebsite(d.website)) nextErrors.website = WEBSITE_INVALID;
    if (Object.keys(nextErrors).length > 0) return setErrors(nextErrors);

    const changed = (k: DraftKey) => d[k].trim() !== initial[k].trim();
    const customerPatch: Record<string, string | null> = {};
    for (const k of CUSTOMER_KEYS) {
      if ((k === "taxCode" || k === "invoiceName" || k === "billingAddress") && !canBilling) continue;
      if (changed(k)) customerPatch[k] = d[k].trim() || null;
    }
    const profilePatch: CustomerProfilePatch = {};
    for (const k of PROFILE_KEYS) if (changed(k)) profilePatch[k] = d[k].trim() || null;
    if (Object.keys(customerPatch).length === 0 && Object.keys(profilePatch).length === 0) return setEditing(false);

    setSaving(true);
    try {
      if (Object.keys(customerPatch).length > 0) await updateCustomer(c.id, customerPatch);
      if (Object.keys(profilePatch).length > 0) await updateCustomerProfile(c.id, profilePatch);
      toast.success("Đã lưu thông tin khách hàng");
      setEditing(false);
      router.refresh();
    } catch (err) {
      const msg = actionErrorMessage(err, "Không lưu được thông tin khách");
      if (isActiveBlockedMessage(msg)) setErrors({ profileStatusId: msg });
      else if (msg.startsWith("Đã có khách tên này")) setErrors({ name: msg });
      else if (msg.startsWith("Website")) setErrors({ website: msg });
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const titleId = `${uid}-title`;
  const header = (
    <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
      <h2 id={titleId} className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
        <Icon name="user" size={14} />
        Thông tin khách hàng
      </h2>
      {!editing && (canEdit ? (
        <button type="button" onClick={startEdit} className={`${BTN_OUTLINE} h-8`}>Sửa</button>
      ) : (
        <span className="text-[12px] text-slate-500">Chỉ xem</span>
      ))}
    </div>
  );

  if (editing) {
    const f = (k: DraftKey) => `${uid}-${k}`;
    const input = (k: DraftKey, max: number, extra?: { type?: string; placeholder?: string; invalid?: boolean }) => (
      <input
        id={f(k)}
        type={extra?.type ?? "text"}
        value={d[k]}
        maxLength={max}
        placeholder={extra?.placeholder}
        onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)}
        aria-invalid={extra?.invalid || undefined}
        aria-describedby={extra?.invalid ? `${f(k)}-error` : undefined}
        className={`${MODAL_INPUT} ${extra?.invalid ? "border-red-400" : ""}`}
      />
    );
    const textarea = (k: DraftKey, max: number, rows = 2) => (
      <textarea id={f(k)} rows={rows} value={d[k]} maxLength={max} onChange={(e) => set({ [k]: e.target.value } as Partial<Draft>)} className={MODAL_TEXTAREA} />
    );
    const select = (k: DraftKey, label: string, options: { value: string; label: string; leading?: ReactNode }[], disabled?: boolean) => (
      <CustomSelect id={f(k)} value={d[k]} onChange={(v) => set({ [k]: v } as Partial<Draft>)} options={options} aria-label={label} disabled={disabled} />
    );
    const groupTitle = (t: string) => <h3 className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">{t}</h3>;

    return (
      <section className={CARD} aria-labelledby={titleId}>
        {header}
        <form onSubmit={submit} className="space-y-4 px-4 pb-4" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            {groupTitle("Cơ bản")}
            <Field label="Tên hiển thị *" htmlFor={f("name")} error={errors.name} errorId={`${f("name")}-error`} wide>
              {input("name", 200, { invalid: !!errors.name })}
            </Field>
            <Field label="Thương hiệu" htmlFor={f("brand")}>{input("brand", 200)}</Field>
            <Field label="Ngành">{select("industryId", "Ngành", industryOptions)}</Field>
            <Field label="Quốc gia" htmlFor={f("country")}>{input("country", 100, { placeholder: DEFAULT_COUNTRY })}</Field>
            <Field label="Tỉnh / thành" htmlFor={isVn ? undefined : f("province")}>
              {isVn ? select("province", "Tỉnh / thành", provinceOptions) : input("province", 100)}
            </Field>
            <Field label="Website" htmlFor={f("website")} error={errors.website} errorId={`${f("website")}-error`} hint="Bắt đầu bằng http:// hoặc https://">
              {input("website", 500, { type: "url", placeholder: "https://", invalid: !!errors.website })}
            </Field>
            <Field label="Ngày bắt đầu" htmlFor={f("startDate")}>{input("startDate", 10, { type: "date" })}</Field>

            {groupTitle("Liên hệ chung")}
            <Field label="Số điện thoại" htmlFor={f("phone")}>{input("phone", 50, { type: "tel" })}</Field>
            <Field label="Email" htmlFor={f("email")}>{input("email", 200, { type: "email" })}</Field>
            <Field label="Công ty" htmlFor={f("company")}>{input("company", 200)}</Field>
            <Field label="Địa chỉ" htmlFor={f("address")}>{input("address", 1000)}</Field>

            {groupTitle("Trạng thái & PIC")}
            <Field label="Trạng thái hồ sơ" error={errors.profileStatusId} errorId={`${f("profileStatusId")}-error`}
              hint="Chuyển sang Active cần: Pháp nhân ký HĐ, PIC và Đầu mối chính (hoặc Lý do chưa xác định đầu mối)">
              <div className={errors.profileStatusId ? "rounded-lg ring-1 ring-red-400" : ""}>{select("profileStatusId", "Trạng thái hồ sơ", statusOptions)}</div>
            </Field>
            <Field label="PIC (người phụ trách)" hint={canReassign ? undefined : "Đổi PIC cần quyền “Sửa khách hàng của người khác”"}>
              {select("ownerId", "PIC", ownerOptions, !canReassign)}
            </Field>
            <Field label="Nhóm khách">{select("customerGroupId", "Nhóm khách", groupOptions)}</Field>
            <Field label="Lý do chưa xác định đầu mối" htmlFor={f("contactUnknownReason")} wide hint="Điền khi khách chưa có đầu mối chính">
              {textarea("contactUnknownReason", 1000)}
            </Field>

            {groupTitle("Nguồn")}
            <Field label="Nguồn lead">{select("leadSourceId", "Nguồn lead", sourceOptions)}</Field>
            <Field label="Đối tác giới thiệu"
              hint={partners.length === 0 ? (canManageCatalog ? "Chưa có đối tác — thêm ở Cài đặt → Đối tác" : "Chưa có đối tác trong danh mục") : undefined}>
              {select("partnerId", "Đối tác giới thiệu", partnerOptions)}
            </Field>
            <Field label="Người đưa khách về">{select("referrerId", "Người đưa khách về", referrerOptions)}</Field>

            {groupTitle(canBilling ? "Pháp nhân & hoá đơn" : "Pháp nhân")}
            <Field label="Pháp nhân ký HĐ" htmlFor={f("legalEntity")} wide>{input("legalEntity", 300, { placeholder: "VD Công ty TNHH ABC" })}</Field>
            {canBilling && (
              <>
                <Field label="MST" htmlFor={f("taxCode")}>{input("taxCode", 50)}</Field>
                <Field label="Tên xuất hoá đơn" htmlFor={f("invoiceName")}>{input("invoiceName", 300)}</Field>
                <Field label="Địa chỉ thanh toán" htmlFor={f("billingAddress")} wide>{textarea("billingAddress", 2000)}</Field>
              </>
            )}

            {groupTitle("Tags & ghi chú")}
            <Field label="Tags" htmlFor={f("tags")} wide hint="Phân cách bằng dấu phẩy, VD: vip, enterprise">{input("tags", 500)}</Field>
            <Field label="Ghi chú" htmlFor={f("notes")} wide>{textarea("notes", 5000, 3)}</Field>
            <Field label="Điểm mạnh" htmlFor={f("strengths")}>{textarea("strengths", 5000)}</Field>
            <Field label="Điểm yếu" htmlFor={f("weaknesses")}>{textarea("weaknesses", 5000)}</Field>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" onClick={() => setEditing(false)} className={`${BTN_OUTLINE}`} disabled={saving}>Huỷ</button>
            <button type="submit" className={BTN_SOLID} disabled={saving}>{saving ? "Đang lưu…" : "Lưu"}</button>
          </div>
        </form>
      </section>
    );
  }

  const website = info.website?.trim();
  const phone = c.phone?.trim();
  const email = c.email?.trim();
  return (
    <section className={CARD} aria-labelledby={titleId}>
      {header}
      <div className="space-y-2 px-4 pb-3">
        <Group title="Cơ bản">
          {(c.code || canChangeCode) && (
            <Row label="Mã KH" hint={canChangeCode ? undefined : "Mã do hệ thống cấp, không sửa được"}>
              <span className="font-mono">{c.code ?? "—"}</span>
              {canChangeCode && (
                <button type="button" onClick={() => setCodeOpen(true)} className={`ml-2 rounded text-[12px] font-medium text-blue-700 hover:text-blue-800 hover:underline ${FOCUS_RING}`}>
                  Đổi mã
                </button>
              )}
            </Row>
          )}
          <Row label="Tên hiển thị"><span className="font-medium">{c.name}</span></Row>
          <Row label="Thương hiệu">{textOrDash(info.brand)}</Row>
          <Row label="Ngành">{textOrDash(c.industry?.name)}</Row>
          <Row label="Tỉnh / quốc gia">{textOrDash([profile?.province, profile?.country].filter(Boolean).join(", "))}</Row>
          <Row label="Website">
            {website ? <a href={website} target="_blank" rel="noopener noreferrer" className={`${LINK} break-all`}>{website}</a> : EMPTY}
          </Row>
          <Row label="Ngày bắt đầu">{profile?.startDate ? profile.startDate.split("-").reverse().join("/") : EMPTY}</Row>
        </Group>
        {codeOpen && <CustomerCodeDialog customer={c} onClose={() => setCodeOpen(false)} />}
        <Group title="Liên hệ chung">
          <Row label="Số điện thoại">{phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={LINK}>{phone}</a> : EMPTY}</Row>
          <Row label="Email">{email ? <a href={`mailto:${email}`} className={`${LINK} break-all`}>{email}</a> : EMPTY}</Row>
          <Row label="Công ty">{textOrDash(c.company)}</Row>
          <Row label="Địa chỉ">{textOrDash(c.address)}</Row>
        </Group>
        <Group title="Trạng thái & PIC">
          <Row label="Trạng thái hồ sơ">{textOrDash(c.profileStatus?.name)}</Row>
          <Row label="PIC">{textOrDash(c.owner?.name)}</Row>
          <Row label="Nhóm khách">{textOrDash(c.customerGroup?.name)}</Row>
          {customerStage && <Row label="Stage khách hàng" hint="Đổi stage ở ô Stage trong Sheet của trang Khách hàng">{customerStage}</Row>}
          <Row label="Lý do chưa xác định đầu mối"><span className="whitespace-pre-line">{textOrDash(info.contactUnknownReason)}</span></Row>
        </Group>
        <Group title="Nguồn">
          <Row label="Nguồn lead">{textOrDash(c.leadSource?.name)}</Row>
          <Row label="Đối tác giới thiệu">{textOrDash(info.partner?.name)}</Row>
          <Row label="Người đưa khách về">{textOrDash(profile?.referrer?.name)}</Row>
        </Group>
        <Group title={canBilling ? "Pháp nhân & hoá đơn" : "Pháp nhân"}>
          <Row label="Pháp nhân ký HĐ">{textOrDash(info.legalEntity)}</Row>
          {canBilling && info.billing && (
            <>
              <Row label="MST"><span className="font-mono">{textOrDash(info.billing.taxCode)}</span></Row>
              <Row label="Tên xuất hoá đơn">{textOrDash(info.billing.invoiceName)}</Row>
              <Row label="Địa chỉ thanh toán"><span className="whitespace-pre-line">{textOrDash(info.billing.billingAddress)}</span></Row>
            </>
          )}
        </Group>
        <Group title="Tags & ghi chú">
          <Row label="Tags">{c.tags?.trim() ? <TagChips tags={splitTags(c.tags)} /> : EMPTY}</Row>
          <Row label="Ghi chú"><span className="whitespace-pre-line">{textOrDash(c.notes)}</span></Row>
          {(profile?.strengths || profile?.weaknesses) && (
            <>
              <Row label="Điểm mạnh"><span className="whitespace-pre-line">{textOrDash(profile?.strengths)}</span></Row>
              <Row label="Điểm yếu"><span className="whitespace-pre-line">{textOrDash(profile?.weaknesses)}</span></Row>
            </>
          )}
        </Group>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-500">
        <span>Người tạo: <span className="text-slate-700">{info.createdBy?.name ?? "—"}</span></span>
        <span>Ngày tạo: <span className="text-slate-700">{formatVnDateTime(info.createdAt)}</span></span>
        <span>Ngày sửa: <span className="text-slate-700">{formatVnDateTime(info.updatedAt)}</span></span>
        {canManageCatalog && (
          <Link href={`/spaces/${spaceId}/settings/partners`} className={`ml-auto rounded font-medium text-slate-500 hover:text-blue-700 ${FOCUS_RING}`}>
            Danh mục đối tác
          </Link>
        )}
      </div>
    </section>
  );
}
