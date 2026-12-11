"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  createCustomerContact,
  deleteCustomerContact,
  updateCustomerContact,
  type CustomerContactItem,
} from "@/actions/crm-customer-info";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { Icon } from "@/components/sales/customer/customer-icons";
import { BTN_OUTLINE, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage, actionErrorSource, localizeActionText } from "@/lib/action-error";
import { CONTACT_CHANNELS, CONTACT_ROLES, contactChannelLabel, contactFieldErrors, contactRoleLabel, type ContactChannel, type ContactRole } from "@/lib/crm/customer-info-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Phần "Đầu mối" của tab Thông tin & Đầu mối (OGS-59): bảng họ tên, chức danh, công ty, vai trò, email, SĐT, kênh + nhãn
// "Chính" / "Hết hiệu lực". Thêm / Sửa mở popup; Xoá hỏi xác nhận. Đặt 1 đầu mối làm chính → chính cũ tự bỏ (server làm).
// Email / SĐT sai dạng → báo dưới ô, không lưu (server kiểm lại cùng luật). Không có quyền sửa khách → chỉ xem.

type Draft = {
  fullName: string;
  title: string;
  company: string;
  role: ContactRole | "";
  email: string;
  phone: string;
  channel: ContactChannel | "";
  isPrimary: boolean;
  isActive: boolean;
};

const EMPTY_DRAFT: Draft = { fullName: "", title: "", company: "", role: "", email: "", phone: "", channel: "", isPrimary: false, isActive: true };

const toDraft = (c: CustomerContactItem): Draft => ({
  fullName: c.fullName,
  title: c.title ?? "",
  company: c.company ?? "",
  role: c.role ?? "",
  email: c.email ?? "",
  phone: c.phone ?? "",
  channel: c.channel ?? "",
  isPrimary: c.isPrimary,
  isActive: c.isActive,
});

const ROLE_OPTIONS = (t: Translate, tl: Translate) => [{ value: "", label: t("chuaChon") }, ...CONTACT_ROLES.map((r) => ({ value: r, label: tl(r) }))];
const CHANNEL_OPTIONS = (t: Translate, tl: Translate) => [{ value: "", label: t("chuaChon") }, ...CONTACT_CHANNELS.map((c) => ({ value: c, label: tl(c) }))];

const DASH = <span className="text-slate-400">—</span>;
const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-slate-700";

export function CustomerContactsPanel({ customerId, initial, canEdit }: { customerId: string; initial: CustomerContactItem[]; canEdit: boolean }) {
  const tlContactChannel = useTranslations("common.contactChannel");
  const tlContactRole = useTranslations("common.contactRole");
  const t = useTranslations("components.sales.customer.customerContactsPanel");
  const router = useRouter();
  const titleId = useId();
  const [contacts, setContacts] = useState(initial);
  // null = đóng; "new" = thêm; còn lại = sửa đầu mối đó.
  const [editing, setEditing] = useState<CustomerContactItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<CustomerContactItem | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      setContacts(await deleteCustomerContact(deleting.id));
      toast.success(t("daXoaDauMoi", { fullName: deleting.fullName }));
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocDauMoi")));
    } finally {
      setBusy(false);
    }
  }

  const addButton = canEdit && (
    <button type="button" onClick={() => setEditing("new")} className={`${BTN_OUTLINE} h-8`}>
      {t("themDauMoi")}
    </button>
  );

  return (
    <section className={CARD} aria-labelledby={titleId}>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h2 id={titleId} className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
          <Icon name="user" size={14} />
          {t("dauMoi")}
          {contacts.length > 0 && <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">{contacts.length}</span>}
        </h2>
        {contacts.length > 0 ? addButton : !canEdit && <span className="text-[12px] text-slate-500">{t("chiXem")}</span>}
      </div>

      {contacts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 pb-8 pt-4 text-center">
          <p className="text-[13px] text-slate-500">{t("chuaCoDauMoi")}</p>
          {addButton}
        </div>
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="border-y border-slate-100 bg-slate-50/70">
                <th className={TH}>{t("hoTen")}</th>
                <th className={TH}>{t("chucDanh")}</th>
                <th className={TH}>{t("congTy")}</th>
                <th className={TH}>{t("vaiTro")}</th>
                <th className={TH}>{t("email")}</th>
                <th className={TH}>{t("sDT")}</th>
                <th className={TH}>{t("kenh")}</th>
                {canEdit && <th className={`${TH} text-right`}><span className="sr-only">{t("thaoTac")}</span></th>}
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id} className={`border-b border-slate-100 last:border-0 ${c.isActive ? "" : "bg-slate-50/60 text-slate-500"}`}>
                  <td className={TD}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-medium ${c.isActive ? "text-slate-900" : "text-slate-500"}`}>{c.fullName}</span>
                      {c.isPrimary && <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">{t("chinh")}</span>}
                      {!c.isActive && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{t("hetHieuLuc")}</span>}
                    </div>
                  </td>
                  <td className={TD}>{c.title || DASH}</td>
                  <td className={TD}>{c.company || DASH}</td>
                  <td className={TD}>{(c.role && contactRoleLabel(c.role) ? tlContactRole(c.role) : "") || DASH}</td>
                  <td className={`${TD} break-all`}>
                    {c.email ? <a href={`mailto:${c.email}`} className="text-blue-700 hover:underline">{c.email}</a> : DASH}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {c.phone ? <a href={`tel:${c.phone}`} className="text-blue-700 hover:underline">{c.phone}</a> : DASH}
                  </td>
                  <td className={TD}>{(c.channel && contactChannelLabel(c.channel) ? tlContactChannel(c.channel) : "") || DASH}</td>
                  {canEdit && (
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <button type="button" onClick={() => setEditing(c)} className={`rounded px-1.5 py-0.5 text-[12px] font-medium text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}
                        aria-label={t("suaDauMoi", { fullName: c.fullName })}>
                        {t("sua")}
                      </button>
                      <button type="button" onClick={() => setDeleting(c)} className={`ml-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-red-600 hover:bg-red-50 ${FOCUS_RING}`}
                        aria-label={t("xoaDauMoi", { fullName: c.fullName })}>
                        {t("xoa")}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <ContactDialog
          customerId={customerId}
          contact={editing === "new" ? null : editing}
          hasPrimary={contacts.some((c) => c.isPrimary)}
          onClose={() => setEditing(null)}
          onSaved={(list) => {
            setContacts(list);
            setEditing(null);
            router.refresh();
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={t("xoaDauMoi2")}
        description={
          deleting
            ? t("xoaKhoiDanhSachDau", { fullName: deleting.fullName, value: deleting.isPrimary ? t("dayLaDauMoiChinh") : "" })
            : undefined
        }
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXoa")}
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}

function ContactDialog({ customerId, contact, hasPrimary, onClose, onSaved }: {
  customerId: string;
  contact: CustomerContactItem | null;
  hasPrimary: boolean;
  onClose: () => void;
  onSaved: (list: CustomerContactItem[]) => void;
}) {
  const tlContactChannel = useTranslations("common.contactChannel");
  const tlContactRole = useTranslations("common.contactRole");
  const t = useTranslations("components.sales.customer.customerContactsPanel");
  const uid = useId();
  const [d, setD] = useState<Draft>(() => (contact ? toDraft(contact) : { ...EMPTY_DRAFT, isPrimary: !hasPrimary }));
  const [errors, setErrors] = useState<Partial<Record<"fullName" | "email" | "phone", string>>>({});
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Draft>) => {
    setD((p) => ({ ...p, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(patch)) delete next[k as keyof typeof next];
      return next;
    });
  };
  const id = (k: string) => `${uid}-${k}`;
  const willReplacePrimary = d.isPrimary && hasPrimary && !contact?.isPrimary;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const found = contactFieldErrors(d);
    if (Object.keys(found).length > 0) return setErrors(found);
    const payload = { ...d, role: d.role || null, channel: d.channel || null };
    setSaving(true);
    try {
      const list = contact ? await updateCustomerContact(contact.id, payload) : await createCustomerContact(customerId, payload);
      toast.success(contact ? t("daLuuDauMoi") : t("daThemDauMoi"));
      onSaved(list);
    } catch (err) {
      const source = actionErrorSource(err);
      const msg = actionErrorMessage(err, t("khongLuuDuocDauMoi"));
      if (source.startsWith("Email")) setErrors({ email: msg });
      else if (source.startsWith("SĐT")) setErrors({ phone: msg });
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const err = (k: "fullName" | "email" | "phone") =>
    errors[k] ? <p id={id(`${k}-error`)} role="alert" className="text-[12px] text-red-600">{localizeActionText(errors[k])}</p> : null;
  const aria = (k: "fullName" | "email" | "phone") =>
    errors[k] ? { "aria-invalid": true as const, "aria-describedby": id(`${k}-error`) } : {};

  return (
    <GoalModal
      open
      title={contact ? t("suaDauMoi2") : t("themDauMoi2")}
      subtitle={contact?.fullName}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button type="submit" form={id("form")} className={BTN_PRIMARY} disabled={saving}>
            {saving ? t("dangLuu") : contact ? t("luu") : t("them")}
          </button>
        </>
      }
    >
      <form id={id("form")} onSubmit={submit} className="space-y-3" noValidate>
        <ModalField label={t("hoTen")} htmlFor={id("fullName")} required>
          <input id={id("fullName")} autoFocus value={d.fullName} maxLength={200} onChange={(e) => set({ fullName: e.target.value })}
            className={`${MODAL_INPUT} ${errors.fullName ? "border-red-400" : ""}`} {...aria("fullName")} />
          {err("fullName")}
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label={t("chucDanh")} htmlFor={id("title")}>
            <input id={id("title")} value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={MODAL_INPUT} placeholder={t("vDGiamDoc")} />
          </ModalField>
          <ModalField label={t("congTy")} htmlFor={id("company")}>
            <input id={id("company")} value={d.company} maxLength={200} onChange={(e) => set({ company: e.target.value })} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label={t("vaiTro")}>
            <CustomSelect value={d.role} onChange={(v) => set({ role: v as Draft["role"] })} options={ROLE_OPTIONS(t, tlContactRole)} aria-label={t("vaiTro")} />
          </ModalField>
          <ModalField label={t("kenhLienHe")}>
            <CustomSelect value={d.channel} onChange={(v) => set({ channel: v as Draft["channel"] })} options={CHANNEL_OPTIONS(t, tlContactChannel)} aria-label={t("kenhLienHe")} />
          </ModalField>
          <ModalField label={t("email")} htmlFor={id("email")}>
            <input id={id("email")} type="email" value={d.email} maxLength={200} onChange={(e) => set({ email: e.target.value })}
              className={`${MODAL_INPUT} ${errors.email ? "border-red-400" : ""}`} placeholder={t("tenCongtyCom")} {...aria("email")} />
            {err("email")}
          </ModalField>
          <ModalField label={t("sDT")} htmlFor={id("phone")}>
            <input id={id("phone")} type="tel" inputMode="tel" value={d.phone} maxLength={50} onChange={(e) => set({ phone: e.target.value })}
              className={`${MODAL_INPUT} ${errors.phone ? "border-red-400" : ""}`} placeholder={t("vD0901234567Hoac")} {...aria("phone")} />
            {err("phone")}
          </ModalField>
        </div>
        <div className="space-y-2 pt-1">
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={d.isPrimary} onChange={(e) => set({ isPrimary: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
            <span>
              {t("dauMoiChinh")}
              {willReplacePrimary && <span className="block text-[12px] text-amber-700">{t("dauMoiChinhHienTai")}</span>}
            </span>
          </label>
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={d.isActive} onChange={(e) => set({ isActive: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
            <span>
              {t("conHieuLuc")}
              {!d.isActive && d.isPrimary && (
                <span className="block text-[12px] text-amber-700">{t("dauMoiHetHieuLuc")}</span>
              )}
            </span>
          </label>
        </div>
      </form>
    </GoalModal>
  );
}
