"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCampaign, updateCampaign } from "@/actions/crm-campaign";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { CAMPAIGN_STATUSES } from "@/lib/crm/campaign";
import { actionErrorMessage } from "@/lib/action-error";

// Popup tạo / sửa chiến dịch: tên, mô tả, người phụ trách (= người thực hiện mặc định của khách thêm vào), thời gian, trạng thái.

export interface CampaignFormValue {
  id?: string;
  name: string;
  description: string | null;
  status: string;
  startDate: string | null;
  endDate: string | null;
  ownerId: string | null;
}

type Member = { id: string; name: string; avatarUrl?: string | null };

export function CampaignFormDialog({ spaceId, members, meId, initial, onClose }: {
  spaceId: string;
  members: Member[];
  meId: string;
  initial?: CampaignFormValue;
  onClose: () => void;
}) {
  const router = useRouter();
  const editing = !!initial?.id;
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [status, setStatus] = useState(initial?.status ?? "RUNNING");
  const [startDate, setStartDate] = useState(initial?.startDate ?? "");
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [ownerId, setOwnerId] = useState(initial ? initial.ownerId ?? "" : meId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (startDate && endDate && startDate > endDate) return setError("Ngày kết thúc phải sau ngày bắt đầu");
    setSaving(true);
    setError(null);
    const data = { name: name.trim(), description: description.trim() || null, status: status as "RUNNING", startDate: startDate || null, endDate: endDate || null, ownerId: ownerId || null };
    try {
      if (editing && initial?.id) {
        await updateCampaign(initial.id, data);
        toast.success("Đã lưu chiến dịch");
        onClose();
        router.refresh();
      } else {
        const c = await createCampaign({ spaceId, ...data });
        toast.success("Đã tạo chiến dịch — thêm khách vào để bắt đầu");
        onClose();
        router.push(`/spaces/${spaceId}/campaigns/${c.id}`);
      }
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được chiến dịch"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={editing ? "Sửa chiến dịch" : "Tạo chiến dịch"}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          {error ? <p role="alert" className="min-w-0 flex-1 text-[12px] font-medium text-red-600">{error}</p> : <div className="flex-1" />}
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>Huỷ</button>
          <button type="submit" form="campaign-form" className={BTN_PRIMARY} disabled={saving || !name.trim()}>
            {saving ? "Đang lưu…" : editing ? "Lưu" : "Tạo chiến dịch"}
          </button>
        </>
      }
    >
      <form id="campaign-form" onSubmit={submit} className="space-y-3">
        <ModalField label="Tên chiến dịch" htmlFor="cp-name" required>
          <input id="cp-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={MODAL_INPUT} placeholder="VD: Chào sản phẩm mới — khách miền Tây Q4" />
        </ModalField>
        <ModalField label="Mô tả / kịch bản" htmlFor="cp-desc">
          <textarea id="cp-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={10_000} className={MODAL_TEXTAREA} placeholder="Mục tiêu, ưu đãi, kịch bản gọi…" />
        </ModalField>
        <div className="grid gap-3 sm:grid-cols-2">
          <ModalField label="Người phụ trách" labelId="cp-owner" hint="Mặc định là người thực hiện của khách thêm vào chiến dịch">
            <CustomSelect
              aria-labelledby="cp-owner"
              value={ownerId}
              onChange={setOwnerId}
              options={[{ value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
            />
          </ModalField>
          <ModalField label="Trạng thái" labelId="cp-status">
            <CustomSelect aria-labelledby="cp-status" value={status} onChange={setStatus} options={CAMPAIGN_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
          </ModalField>
          <ModalField label="Bắt đầu" htmlFor="cp-start">
            <input id="cp-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Kết thúc" htmlFor="cp-end">
            <input id="cp-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={MODAL_INPUT} />
          </ModalField>
        </div>
      </form>
    </GoalModal>
  );
}
