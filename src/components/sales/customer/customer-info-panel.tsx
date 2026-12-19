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
import { ClampText } from "@/components/ui/clamp-text";
import { MODAL_INPUT, MODAL_TEXTAREA } from "@/components/goals/goal-modal";
import { CustomerCodeDialog } from "@/components/sales/customer/customer-code-dialog";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING, TagChips, splitTags } from "@/components/sales/customer/customer-ui";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import { catalogSelectOptions, profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { StatusChip, withStatusDots } from "@/components/crm/status-chip";
import { groupSelectOptions } from "@/lib/crm/customer-group-model";
import { isActiveBlockedMessage, isValidWebsite } from "@/lib/crm/customer-info-model";
import { DEFAULT_COUNTRY, VN_PROVINCES } from "@/lib/crm/customer-profile";
import { CancelReasonField } from "@/components/crm/cancel-reason-field";
import { CLIENT_STATUS_MSG, legacyFormCancelReason } from "@/lib/crm/client-status-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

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
type DraftKey = (typeof CUSTOMER_KEYS)[number] | (typeof PROFILE_KEYS)[number] | "cancelReason";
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
    cancelReason: c.cancelReason ?? "",
  };
}

/** Ô chọn người: "Chưa gán" + thành viên (người đang giữ mà không còn trong space vẫn hiện). */
function peopleOptions(tr: Translate, members: Member[], current: Member | null | undefined) {
  const list = current && !members.some((m) => m.id === current.id) ? [current, ...members] : members;
  return [{ value: "", label: tr("chuaGan"), leading: <EmptyOptionAvatar /> }, ...list.map((m) => personOption(m))];
}

const EMPTY = <span className="text-slate-400">—</span>;
const LINK = "font-medium text-blue-700 hover:text-blue-800 hover:underline";

const textOrDash = (v: string | null | undefined): ReactNode => (v && v.trim() ? v : EMPTY);

// OGS-116: điện thoại (< sm) nhãn ở trên, nội dung rộng hết khung; từ sm cột nhãn ≤ 30% (tối đa 150px).
function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:items-start sm:gap-3" title={hint}>
      <dt className="pt-px text-[12px] font-medium text-slate-500 sm:w-[30%] sm:max-w-[150px] sm:shrink-0">{label}</dt>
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
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.sales.customer.customerInfoPanel");
  const tlProfileStatus = useTranslations("common.profileStatusName");
  // Chữ trạng thái chuẩn theo ngôn ngữ — cùng chữ với chip trên thẻ khách (OGS-113 / OGS-124).
  const statusText = (name: string) => {
    const key = profileStatusLabelKey(name);
    return key ? tlProfileStatus(key) : name;
  };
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
  const [errors, setErrors] = useState<Partial<Record<"name" | "website" | "profileStatusId" | "cancelReason", string>>>({});

  const set = (patch: Partial<Draft>) => {
    setD((prev) => ({ ...prev, ...patch }));
    const keys = Object.keys(patch);
    // Sửa pháp nhân / PIC / lý do cũng gỡ lỗi chặn Active (người dùng đang bổ sung đúng thứ còn thiếu).
    setErrors((prev) => {
      const next = { ...prev };
      for (const k of keys) delete next[k as keyof typeof next];
      if (keys.some((k) => k === "legalEntity" || k === "ownerId" || k === "contactUnknownReason")) delete next.profileStatusId;
      if (keys.includes("profileStatusId")) delete next.cancelReason;
      return next;
    });
  };

  const ownerOptions = useMemo(() => peopleOptions(tr, members, c.owner), [tr, members, c.owner]);
  // OGS-169: ô Lý do hủy chỉ hiện khi chọn trạng thái hồ sơ ánh xạ sang Đã hủy (Cancel).
  const cancelOf = (draft: Draft) =>
    legacyFormCancelReason({
      currentStatus: c.status,
      chosenName: (leadOptions?.profileStatuses ?? []).find((s) => s.id === draft.profileStatusId)?.name ?? null,
      reason: draft.cancelReason,
    });
  const referrer = profile?.referrer ?? null;
  const referrerOptions = useMemo(() => peopleOptions(tr, members, referrer), [members, referrer, tr]);
  const statusOptions = useMemo(
    () => withStatusDots(catalogSelectOptions(leadOptions?.profileStatuses ?? [], c.profileStatus?.id, c.profileStatus ? null : tr("chuaCo")), leadOptions?.profileStatuses ?? []),
    [leadOptions?.profileStatuses, c.profileStatus, tr],
  );
  const industryOptions = useMemo(() => catalogSelectOptions(leadOptions?.industries ?? [], c.industry?.id, tr("chuaChon")), [leadOptions?.industries, c.industry?.id, tr]);
  const groupOptions = useMemo(() => groupSelectOptions(leadOptions?.customerGroups ?? [], c.customerGroup?.id), [leadOptions, c.customerGroup?.id]);
  const sourceOptions = useMemo(
    () => [
      { value: "", label: tr("chuaGan") },
      ...(leadOptions?.sources ?? []).filter((s) => s.active || s.id === c.leadSource?.id).map((s) => ({ value: s.id, label: s.name })),
    ],
    [tr, leadOptions?.sources, c.leadSource?.id],
  );
  const partnerOptions = useMemo(() => {
    const list = info.partner && !partners.some((p) => p.id === info.partner!.id) ? [info.partner, ...partners] : partners;
    return [{ value: "", label: tr("khongCo") }, ...list.map((p) => ({ value: p.id, label: p.name }))];
  }, [info.partner, partners, tr]);
  const isVn = !d.country.trim() || d.country.trim() === DEFAULT_COUNTRY;
  const provinceOptions = useMemo(() => {
    const list: string[] = [...VN_PROVINCES];
    if (d.province && !list.includes(d.province)) list.unshift(d.province);
    return [{ value: "", label: tr("chuaChon") }, ...list.map((p) => ({ value: p, label: p }))];
  }, [d.province, tr]);

  function startEdit() {
    setD(initial);
    setErrors({});
    setEditing(true);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const nextErrors: typeof errors = {};
    if (!d.name.trim()) nextErrors.name = tr("nhapTenKhachHang");
    if (d.website.trim() && !isValidWebsite(d.website)) nextErrors.website = tlLibText("WEBSITE_INVALID");
    // OGS-169: chọn Cancel (Đã hủy) mà khách chưa ở Đã hủy → bắt buộc lý do.
    const cancel = cancelOf(d);
    if (cancel.missing) nextErrors.cancelReason = tr("nhapLyDoHuy");
    if (Object.keys(nextErrors).length > 0) return setErrors(nextErrors);

    const changed = (k: DraftKey) => d[k].trim() !== initial[k].trim();
    const customerPatch: Record<string, string | null> = {};
    for (const k of CUSTOMER_KEYS) {
      if ((k === "taxCode" || k === "invoiceName" || k === "billingAddress") && !canBilling) continue;
      if (changed(k)) customerPatch[k] = d[k].trim() || null;
    }
    if (cancel.value !== undefined && (changed("profileStatusId") || changed("cancelReason"))) customerPatch.cancelReason = cancel.value;
    const profilePatch: CustomerProfilePatch = {};
    for (const k of PROFILE_KEYS) if (changed(k)) profilePatch[k] = d[k].trim() || null;
    if (Object.keys(customerPatch).length === 0 && Object.keys(profilePatch).length === 0) return setEditing(false);

    setSaving(true);
    try {
      if (Object.keys(customerPatch).length > 0) await updateCustomer(c.id, customerPatch);
      if (Object.keys(profilePatch).length > 0) await updateCustomerProfile(c.id, profilePatch);
      toast.success(tr("daLuuThongTinKhach"));
      setEditing(false);
      router.refresh();
    } catch (err) {
      const source = actionErrorSource(err);
      const msg = actionErrorMessage(err, tr("khongLuuDuocThongTin"));
      if (isActiveBlockedMessage(source)) setErrors({ profileStatusId: msg });
      else if (source === CLIENT_STATUS_MSG.cancelReasonRequired || source === CLIENT_STATUS_MSG.cancelReasonTooLong) setErrors({ cancelReason: msg });
      else if (source.startsWith("Đã có khách tên này")) setErrors({ name: msg });
      else if (source.startsWith("Website")) setErrors({ website: msg });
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
        {tr("thongTinKhachHang")}
      </h2>
      {!editing && (canEdit ? (
        <button type="button" onClick={startEdit} className={`${BTN_OUTLINE} h-8`}>{tr("sua")}</button>
      ) : (
        <span className="text-[12px] text-slate-500">{tr("chiXem")}</span>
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
            {groupTitle(tr("coBan"))}
            <Field label={tr("tenHienThi")} htmlFor={f("name")} error={errors.name} errorId={`${f("name")}-error`} wide>
              {input("name", 200, { invalid: !!errors.name })}
            </Field>
            <Field label={tr("thuongHieu")} htmlFor={f("brand")}>{input("brand", 200)}</Field>
            <Field label={tr("nganh")}>{select("industryId", tr("nganh"), industryOptions)}</Field>
            <Field label={tr("quocGia")} htmlFor={f("country")}>{input("country", 100, { placeholder: DEFAULT_COUNTRY })}</Field>
            <Field label={tr("tinhThanh")} htmlFor={isVn ? undefined : f("province")}>
              {isVn ? select("province", tr("tinhThanh"), provinceOptions) : input("province", 100)}
            </Field>
            <Field label={tr("website")} htmlFor={f("website")} error={errors.website} errorId={`${f("website")}-error`} hint={tr("batDauBangHttpHoac")}>
              {input("website", 500, { type: "url", placeholder: tr("https"), invalid: !!errors.website })}
            </Field>
            <Field label={tr("ngayBatDau")} htmlFor={f("startDate")}>{input("startDate", 10, { type: "date" })}</Field>

            {groupTitle(tr("lienHeChung"))}
            <Field label={tr("soDienThoai")} htmlFor={f("phone")}>{input("phone", 50, { type: "tel" })}</Field>
            <Field label={tr("email")} htmlFor={f("email")}>{input("email", 200, { type: "email" })}</Field>
            <Field label={tr("congTy")} htmlFor={f("company")}>{input("company", 200)}</Field>
            <Field label={tr("diaChi")} htmlFor={f("address")}>{input("address", 1000)}</Field>

            {groupTitle(tr("trangThaiPIC"))}
            <Field label={tr("trangThaiHoSo")} error={errors.profileStatusId} errorId={`${f("profileStatusId")}-error`}
              hint={tr("chuyenSangActiveCanPhap")}>
              <div className={errors.profileStatusId ? "rounded-lg ring-1 ring-red-400" : ""}>{select("profileStatusId", tr("trangThaiHoSo"), statusOptions)}</div>
            </Field>
            {cancelOf(d).show && (
              <div className="sm:col-span-2">
                <CancelReasonField id={f("cancelReason")} value={d.cancelReason} onChange={(v) => set({ cancelReason: v })} error={errors.cancelReason} className={MODAL_TEXTAREA} />
              </div>
            )}
            <Field label={tr("pICNguoiPhuTrach")} hint={canReassign ? undefined : tr("doiPICCanQuyenSua")}>
              {select("ownerId", "PIC", ownerOptions, !canReassign)}
            </Field>
            <Field label={tr("nhomKhach")}>{select("customerGroupId", tr("nhomKhach"), groupOptions)}</Field>
            <Field label={tr("lyDoChuaXacDinh")} htmlFor={f("contactUnknownReason")} wide hint={tr("dienKhiKhachChuaCo")}>
              {textarea("contactUnknownReason", 1000)}
            </Field>

            {groupTitle(tr("nguon"))}
            <Field label={tr("nguonLead")}>{select("leadSourceId", tr("nguonLead"), sourceOptions)}</Field>
            <Field label={tr("doiTacGioiThieu")}
              hint={partners.length === 0 ? (canManageCatalog ? tr("chuaCoDoiTacThem") : tr("chuaCoDoiTacTrong")) : undefined}>
              {select("partnerId", tr("doiTacGioiThieu"), partnerOptions)}
            </Field>
            <Field label={tr("nguoiDuaKhachVe")}>{select("referrerId", tr("nguoiDuaKhachVe"), referrerOptions)}</Field>

            {groupTitle(canBilling ? tr("phapNhanHoaDon") : tr("phapNhan"))}
            <Field label={tr("phapNhanKyHD")} htmlFor={f("legalEntity")} wide>{input("legalEntity", 300, { placeholder: tr("vDCongTyTNHHABC") })}</Field>
            {canBilling && (
              <>
                <Field label="MST" htmlFor={f("taxCode")}>{input("taxCode", 50)}</Field>
                <Field label={tr("tenXuatHoaDon")} htmlFor={f("invoiceName")}>{input("invoiceName", 300)}</Field>
                <Field label={tr("diaChiThanhToan")} htmlFor={f("billingAddress")} wide>{textarea("billingAddress", 2000)}</Field>
              </>
            )}

            {groupTitle(tr("tagsGhiChu"))}
            <Field label={tr("tags")} htmlFor={f("tags")} wide hint={tr("phanCachBangDauPhay")}>{input("tags", 500)}</Field>
            <Field label={tr("ghiChu")} htmlFor={f("notes")} wide>{textarea("notes", 5000, 3)}</Field>
            <Field label={tr("diemManh")} htmlFor={f("strengths")}>{textarea("strengths", 5000)}</Field>
            <Field label={tr("diemYeu")} htmlFor={f("weaknesses")}>{textarea("weaknesses", 5000)}</Field>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" onClick={() => setEditing(false)} className={`${BTN_OUTLINE}`} disabled={saving}>{tr("huy")}</button>
            <button type="submit" className={BTN_SOLID} disabled={saving}>{saving ? tr("dangLuu") : tr("luu")}</button>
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
        <Group title={tr("coBan")}>
          {(c.code || canChangeCode) && (
            <Row label={tr("maKH")} hint={canChangeCode ? undefined : tr("maDoHeThongCap")}>
              <span className="font-mono">{c.code ?? "—"}</span>
              {canChangeCode && (
                <button type="button" onClick={() => setCodeOpen(true)} className={`ml-2 rounded text-[12px] font-medium text-blue-700 hover:text-blue-800 hover:underline ${FOCUS_RING}`}>
                  {tr("doiMa")}
                </button>
              )}
            </Row>
          )}
          <Row label={tr("tenHienThi2")}><span className="font-medium">{c.name}</span></Row>
          <Row label={tr("thuongHieu")}>{textOrDash(info.brand)}</Row>
          <Row label={tr("nganh")}>{textOrDash(c.industry?.name)}</Row>
          <Row label={tr("tinhQuocGia")}>{textOrDash([profile?.province, profile?.country].filter(Boolean).join(", "))}</Row>
          <Row label={tr("website")}>
            {website ? <a href={website} target="_blank" rel="noopener noreferrer" className={`${LINK} break-all`}>{website}</a> : EMPTY}
          </Row>
          <Row label={tr("ngayBatDau")}>{profile?.startDate ? profile.startDate.split("-").reverse().join("/") : EMPTY}</Row>
        </Group>
        {codeOpen && <CustomerCodeDialog customer={c} onClose={() => setCodeOpen(false)} />}
        <Group title={tr("lienHeChung")}>
          <Row label={tr("soDienThoai")}>{phone ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className={LINK}>{phone}</a> : EMPTY}</Row>
          <Row label={tr("email")}>{email ? <a href={`mailto:${email}`} className={`${LINK} break-all`}>{email}</a> : EMPTY}</Row>
          <Row label={tr("congTy")}>{textOrDash(c.company)}</Row>
          <Row label={tr("diaChi")}>{textOrDash(c.address)}</Row>
        </Group>
        <Group title={tr("trangThaiPIC")}>
          <Row label={tr("trangThaiHoSo")}>{c.profileStatus ? <StatusChip color={c.profileStatus.color}>{statusText(c.profileStatus.name)}</StatusChip> : EMPTY}</Row>
          {c.status === "CANCELLED" && <Row label={tr("lyDoHuy")}><span className="whitespace-pre-line">{textOrDash(c.cancelReason)}</span></Row>}
          <Row label="PIC">{textOrDash(c.owner?.name)}</Row>
          <Row label={tr("nhomKhach")}>{textOrDash(c.customerGroup?.name)}</Row>
          {customerStage && <Row label={tr("stageKhachHang")} hint={tr("doiStageOOStage")}>{customerStage}</Row>}
          <Row label={tr("lyDoChuaXacDinh")}><span className="whitespace-pre-line">{textOrDash(info.contactUnknownReason)}</span></Row>
        </Group>
        <Group title={tr("nguon")}>
          <Row label={tr("nguonLead")}>{textOrDash(c.leadSource?.name)}</Row>
          <Row label={tr("doiTacGioiThieu")}>{textOrDash(info.partner?.name)}</Row>
          <Row label={tr("nguoiDuaKhachVe")}>{textOrDash(profile?.referrer?.name)}</Row>
        </Group>
        <Group title={canBilling ? tr("phapNhanHoaDon") : tr("phapNhan")}>
          <Row label={tr("phapNhanKyHD")}>{textOrDash(info.legalEntity)}</Row>
          {canBilling && info.billing && (
            <>
              <Row label="MST"><span className="font-mono">{textOrDash(info.billing.taxCode)}</span></Row>
              <Row label={tr("tenXuatHoaDon")}>{textOrDash(info.billing.invoiceName)}</Row>
              <Row label={tr("diaChiThanhToan")}><span className="whitespace-pre-line">{textOrDash(info.billing.billingAddress)}</span></Row>
            </>
          )}
        </Group>
        <Group title={tr("tagsGhiChu")}>
          <Row label={tr("tags")}>{c.tags?.trim() ? <TagChips tags={splitTags(c.tags)} /> : EMPTY}</Row>
          {/* OGS-116: ghi chú dài giữ xuống dòng, hiện ~6 dòng + "Xem thêm" / "Thu gọn". */}
          <Row label={tr("ghiChu")}>{c.notes?.trim() ? <ClampText text={c.notes} lines={6} className="whitespace-pre-wrap" /> : EMPTY}</Row>
          {(profile?.strengths || profile?.weaknesses) && (
            <>
              <Row label={tr("diemManh")}><span className="whitespace-pre-line">{textOrDash(profile?.strengths)}</span></Row>
              <Row label={tr("diemYeu")}><span className="whitespace-pre-line">{textOrDash(profile?.weaknesses)}</span></Row>
            </>
          )}
        </Group>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-2.5 text-[12px] text-slate-500">
        <span>{tr("nguoiTao")} <span className="text-slate-700">{info.createdBy?.name ?? "—"}</span></span>
        <span>{tr("ngayTao")} <span className="text-slate-700">{formatVnDateTime(info.createdAt)}</span></span>
        <span>{tr("ngaySua")} <span className="text-slate-700">{formatVnDateTime(info.updatedAt)}</span></span>
        {canManageCatalog && (
          <Link href={`/spaces/${spaceId}/settings/partners`} className={`ml-auto rounded font-medium text-slate-500 hover:text-blue-700 ${FOCUS_RING}`}>
            {tr("danhMucDoiTac")}
          </Link>
        )}
      </div>
    </section>
  );
}
