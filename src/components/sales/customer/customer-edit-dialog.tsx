"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateCustomer } from "@/actions/crm";
import type { Customer360 } from "@/actions/crm-customer-360";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";

// Popup "Sửa thông tin" (menu •••): sửa mọi trường cơ bản cùng lúc — tiện trên mobile khi khối thông tin đang gập.
// Chỉ gửi các trường đã đổi → updateCustomer ghi lịch sử thay đổi đúng từng trường.

type Draft = { name: string; phone: string; email: string; company: string; address: string; tags: string; notes: string; ownerId: string };

export function CustomerEditDialog({ customer, members, canReassign, onClose }: {
  customer: Customer360["customer"];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  /** Đổi người phụ trách ("Sửa khách hàng của người khác") — không có thì ô bị khoá. */
  canReassign: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const initial: Draft = {
    name: customer.name,
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    company: customer.company ?? "",
    address: customer.address ?? "",
    tags: customer.tags ?? "",
    notes: customer.notes ?? "",
    ownerId: customer.owner?.id ?? "",
  };
  const [d, setD] = useState<Draft>(initial);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<Draft>) => setD((p) => ({ ...p, ...patch }));
  const ownerOptions = [
    { value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> },
    ...(customer.owner && !members.some((m) => m.id === customer.owner!.id) ? [customer.owner] : []).map((m) => personOption(m)),
    ...members.map((m) => personOption(m)),
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!d.name.trim()) return;
    const patch: Record<string, string | null> = {};
    for (const key of Object.keys(d) as (keyof Draft)[]) {
      const next = d[key].trim();
      if (next !== initial[key].trim()) patch[key] = next || null;
    }
    if (Object.keys(patch).length === 0) return onClose();
    setSaving(true);
    try {
      await updateCustomer(customer.id, patch);
      toast.success("Đã lưu thông tin khách hàng");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được thông tin khách"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title="Sửa thông tin khách hàng"
      subtitle={customer.name}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>Huỷ</button>
          <button type="submit" form="customer-edit-form" className={BTN_PRIMARY} disabled={saving || !d.name.trim()}>
            {saving ? "Đang lưu…" : "Lưu thay đổi"}
          </button>
        </>
      }
    >
      <form id="customer-edit-form" onSubmit={submit} className="space-y-3">
        <ModalField label="Tên khách hàng" htmlFor="ce-name" required>
          <input id="ce-name" autoFocus value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={200} className={MODAL_INPUT} />
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label="Số điện thoại" htmlFor="ce-phone">
            <input id="ce-phone" type="tel" inputMode="tel" value={d.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={50} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Email" htmlFor="ce-email">
            <input id="ce-email" type="email" value={d.email} onChange={(e) => set({ email: e.target.value })} maxLength={200} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Công ty" htmlFor="ce-company">
            <input id="ce-company" value={d.company} onChange={(e) => set({ company: e.target.value })} maxLength={200} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Người phụ trách">
            <CustomSelect value={d.ownerId} onChange={(v) => set({ ownerId: v })} options={ownerOptions} aria-label="Người phụ trách" disabled={!canReassign} />
          </ModalField>
        </div>
        <ModalField label="Địa chỉ" htmlFor="ce-address">
          <input id="ce-address" value={d.address} onChange={(e) => set({ address: e.target.value })} maxLength={1000} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label="Tags" htmlFor="ce-tags" hint="Phân cách bằng dấu phẩy, VD: vip, enterprise">
          <input id="ce-tags" value={d.tags} onChange={(e) => set({ tags: e.target.value })} maxLength={500} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label="Ghi chú" htmlFor="ce-notes">
          <textarea id="ce-notes" rows={3} value={d.notes} onChange={(e) => set({ notes: e.target.value })} maxLength={5000} className={MODAL_TEXTAREA} />
        </ModalField>
      </form>
    </GoalModal>
  );
}
