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
import { actionErrorMessage } from "@/lib/action-error";
import {
  CONTACT_CHANNELS,
  CONTACT_CHANNEL_LABELS,
  CONTACT_ROLES,
  CONTACT_ROLE_LABELS,
  contactChannelLabel,
  contactFieldErrors,
  contactRoleLabel,
  type ContactChannel,
  type ContactRole,
} from "@/lib/crm/customer-info-model";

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

const ROLE_OPTIONS = [{ value: "", label: "Chưa chọn" }, ...CONTACT_ROLES.map((r) => ({ value: r, label: CONTACT_ROLE_LABELS[r] }))];
const CHANNEL_OPTIONS = [{ value: "", label: "Chưa chọn" }, ...CONTACT_CHANNELS.map((c) => ({ value: c, label: CONTACT_CHANNEL_LABELS[c] }))];

const DASH = <span className="text-slate-400">—</span>;
const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-slate-700";

export function CustomerContactsPanel({ customerId, initial, canEdit }: { customerId: string; initial: CustomerContactItem[]; canEdit: boolean }) {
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
      toast.success(`Đã xoá đầu mối ${deleting.fullName}`);
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được đầu mối"));
    } finally {
      setBusy(false);
    }
  }

  const addButton = canEdit && (
    <button type="button" onClick={() => setEditing("new")} className={`${BTN_OUTLINE} h-8`}>
      + Thêm đầu mối
    </button>
  );

  return (
    <section className={CARD} aria-labelledby={titleId}>
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h2 id={titleId} className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
          <Icon name="user" size={14} />
          Đầu mối
          {contacts.length > 0 && <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">{contacts.length}</span>}
        </h2>
        {contacts.length > 0 ? addButton : !canEdit && <span className="text-[12px] text-slate-500">Chỉ xem</span>}
      </div>

      {contacts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-4 pb-8 pt-4 text-center">
          <p className="text-[13px] text-slate-500">Chưa có đầu mối</p>
          {addButton}
        </div>
      ) : (
        <div className="overflow-x-auto pb-2">
          <table className="w-full min-w-[760px]">
            <thead>
              <tr className="border-y border-slate-100 bg-slate-50/70">
                <th className={TH}>Họ tên</th>
                <th className={TH}>Chức danh</th>
                <th className={TH}>Công ty</th>
                <th className={TH}>Vai trò</th>
                <th className={TH}>Email</th>
                <th className={TH}>SĐT</th>
                <th className={TH}>Kênh</th>
                {canEdit && <th className={`${TH} text-right`}><span className="sr-only">Thao tác</span></th>}
              </tr>
            </thead>
            <tbody>
              {contacts.map((c) => (
                <tr key={c.id} className={`border-b border-slate-100 last:border-0 ${c.isActive ? "" : "bg-slate-50/60 text-slate-500"}`}>
                  <td className={TD}>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-medium ${c.isActive ? "text-slate-900" : "text-slate-500"}`}>{c.fullName}</span>
                      {c.isPrimary && <span className="rounded-full bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700">Chính</span>}
                      {!c.isActive && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">Hết hiệu lực</span>}
                    </div>
                  </td>
                  <td className={TD}>{c.title || DASH}</td>
                  <td className={TD}>{c.company || DASH}</td>
                  <td className={TD}>{contactRoleLabel(c.role) || DASH}</td>
                  <td className={`${TD} break-all`}>
                    {c.email ? <a href={`mailto:${c.email}`} className="text-blue-700 hover:underline">{c.email}</a> : DASH}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>
                    {c.phone ? <a href={`tel:${c.phone}`} className="text-blue-700 hover:underline">{c.phone}</a> : DASH}
                  </td>
                  <td className={TD}>{contactChannelLabel(c.channel) || DASH}</td>
                  {canEdit && (
                    <td className={`${TD} whitespace-nowrap text-right`}>
                      <button type="button" onClick={() => setEditing(c)} className={`rounded px-1.5 py-0.5 text-[12px] font-medium text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}
                        aria-label={`Sửa đầu mối ${c.fullName}`}>
                        Sửa
                      </button>
                      <button type="button" onClick={() => setDeleting(c)} className={`ml-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-red-600 hover:bg-red-50 ${FOCUS_RING}`}
                        aria-label={`Xoá đầu mối ${c.fullName}`}>
                        Xoá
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
        title="Xoá đầu mối?"
        description={
          deleting
            ? `Xoá "${deleting.fullName}" khỏi danh sách đầu mối của khách.${deleting.isPrimary ? " Đây là đầu mối chính — khách sẽ không còn đầu mối chính." : ""}`
            : undefined
        }
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        busyLabel="Đang xoá…"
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
      toast.success(contact ? "Đã lưu đầu mối" : "Đã thêm đầu mối");
      onSaved(list);
    } catch (err) {
      const msg = actionErrorMessage(err, "Không lưu được đầu mối");
      if (msg.startsWith("Email")) setErrors({ email: msg });
      else if (msg.startsWith("SĐT")) setErrors({ phone: msg });
      else toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const err = (k: "fullName" | "email" | "phone") =>
    errors[k] ? <p id={id(`${k}-error`)} role="alert" className="text-[12px] text-red-600">{errors[k]}</p> : null;
  const aria = (k: "fullName" | "email" | "phone") =>
    errors[k] ? { "aria-invalid": true as const, "aria-describedby": id(`${k}-error`) } : {};

  return (
    <GoalModal
      open
      title={contact ? "Sửa đầu mối" : "Thêm đầu mối"}
      subtitle={contact?.fullName}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>Huỷ</button>
          <button type="submit" form={id("form")} className={BTN_PRIMARY} disabled={saving}>
            {saving ? "Đang lưu…" : contact ? "Lưu" : "Thêm"}
          </button>
        </>
      }
    >
      <form id={id("form")} onSubmit={submit} className="space-y-3" noValidate>
        <ModalField label="Họ tên" htmlFor={id("fullName")} required>
          <input id={id("fullName")} autoFocus value={d.fullName} maxLength={200} onChange={(e) => set({ fullName: e.target.value })}
            className={`${MODAL_INPUT} ${errors.fullName ? "border-red-400" : ""}`} {...aria("fullName")} />
          {err("fullName")}
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label="Chức danh" htmlFor={id("title")}>
            <input id={id("title")} value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={MODAL_INPUT} placeholder="VD Giám đốc" />
          </ModalField>
          <ModalField label="Công ty" htmlFor={id("company")}>
            <input id={id("company")} value={d.company} maxLength={200} onChange={(e) => set({ company: e.target.value })} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Vai trò">
            <CustomSelect value={d.role} onChange={(v) => set({ role: v as Draft["role"] })} options={ROLE_OPTIONS} aria-label="Vai trò" />
          </ModalField>
          <ModalField label="Kênh liên hệ">
            <CustomSelect value={d.channel} onChange={(v) => set({ channel: v as Draft["channel"] })} options={CHANNEL_OPTIONS} aria-label="Kênh liên hệ" />
          </ModalField>
          <ModalField label="Email" htmlFor={id("email")}>
            <input id={id("email")} type="email" value={d.email} maxLength={200} onChange={(e) => set({ email: e.target.value })}
              className={`${MODAL_INPUT} ${errors.email ? "border-red-400" : ""}`} placeholder="ten@congty.com" {...aria("email")} />
            {err("email")}
          </ModalField>
          <ModalField label="SĐT" htmlFor={id("phone")}>
            <input id={id("phone")} type="tel" inputMode="tel" value={d.phone} maxLength={50} onChange={(e) => set({ phone: e.target.value })}
              className={`${MODAL_INPUT} ${errors.phone ? "border-red-400" : ""}`} placeholder="VD 0901 234 567 hoặc +84…" {...aria("phone")} />
            {err("phone")}
          </ModalField>
        </div>
        <div className="space-y-2 pt-1">
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={d.isPrimary} onChange={(e) => set({ isPrimary: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
            <span>
              Đầu mối chính
              {willReplacePrimary && <span className="block text-[12px] text-amber-700">Đầu mối chính hiện tại sẽ tự bỏ chính.</span>}
            </span>
          </label>
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={d.isActive} onChange={(e) => set({ isActive: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
            <span>
              Còn hiệu lực
              {!d.isActive && d.isPrimary && (
                <span className="block text-[12px] text-amber-700">Đầu mối hết hiệu lực không được tính là đầu mối chính khi chuyển khách sang Active.</span>
              )}
            </span>
          </label>
        </div>
      </form>
    </GoalModal>
  );
}
