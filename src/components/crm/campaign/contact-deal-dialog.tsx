"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { getCustomerDealOptions, linkCampaignContactDeal, type CampaignContactRow } from "@/actions/crm-campaign";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, ModalField } from "@/components/goals/goal-modal";
import { CreateDealDialog } from "@/components/sales/customer/customer-quick-actions";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Chuyển khách trong chiến dịch thành Deal: tạo deal mới (popup Tạo deal sẵn có, gắn khách) hoặc gắn deal có sẵn của khách.
// Gắn xong → kết quả "Có nhu cầu" + 1 hoạt động trên thẻ khách.

export interface DealContext {
  spaceId: string;
  dealTypeId: string | null;
  stages: { id: string; name: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  meId: string;
}

export function ContactDealDialog({ contact, campaignName, ctx, onClose }: {
  contact: CampaignContactRow;
  campaignName: string;
  ctx: DealContext;
  onClose: () => void;
}) {
  const t = useTranslations("components.crm.campaign.contactDealDialog");
  const router = useRouter();
  const [mode, setMode] = useState<"choose" | "create">("choose");
  const [options, setOptions] = useState<{ id: string; label: string }[] | null>(null);
  const [dealId, setDealId] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getCustomerDealOptions(contact.id)
      .then((o) => alive && setOptions(o))
      .catch(() => alive && setOptions([]));
    return () => {
      alive = false;
    };
  }, [contact.id]);

  async function link(id: string) {
    await linkCampaignContactDeal(contact.id, id);
    toast.success(t("daChuyenKhachThanhDeal"));
  }

  if (mode === "create" && ctx.dealTypeId) {
    return (
      <CreateDealDialog
        spaceId={ctx.spaceId}
        customerId={contact.customer.id}
        customerName={contact.customer.name}
        dealTypeId={ctx.dealTypeId}
        stages={ctx.stages}
        members={ctx.members}
        meId={ctx.meId}
        defaultTitle={`${contact.customer.name} — ${campaignName}`.slice(0, 200)}
        defaultAssigneeId={contact.assignee?.id ?? ctx.meId}
        onCreated={async (id) => {
          try {
            await link(id);
          } catch (err) {
            toast.error(actionErrorMessage(err, t("daTaoDealNhungChua")));
          }
        }}
        onClose={onClose}
      />
    );
  }

  return (
    <GoalModal
      open
      title={t("chuyenThanhDeal")}
      subtitle={contact.customer.name}
      onClose={onClose}
      width="max-w-lg"
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={saving || !dealId}
            onClick={async () => {
              setSaving(true);
              try {
                await link(dealId);
                onClose();
                router.refresh();
              } catch (err) {
                toast.error(actionErrorMessage(err, t("khongGanDuocDeal")));
              } finally {
                setSaving(false);
              }
            }}
          >
            {t("ganDealDaChon")}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {ctx.dealTypeId ? (
          <button type="button" onClick={() => setMode("create")} className="w-full rounded-lg border-2 border-dashed border-blue-300 bg-blue-50/50 px-4 py-3 text-left hover:bg-blue-50">
            <span className="block text-[13px] font-semibold text-blue-800">{t("taoDealMoiChoKhach")}</span>
            <span className="block text-[12px] text-slate-600">{t("dealGanKhachNguoiPhu", { name: contact.customer.name })}</span>
          </button>
        ) : (
          <p className="text-[12px] text-amber-700">{t("spaceChuaCoLoaiCong")}</p>
        )}
        <ModalField label={t("hoacGanDealCoSan")} labelId="cd-existing">
          {options === null ? (
            <p className="text-[12px] text-slate-500">{t("dangTai")}</p>
          ) : options.length === 0 ? (
            <p className="text-[12px] text-slate-500">{t("khachChuaCoDealNao")}</p>
          ) : (
            <CustomSelect aria-labelledby="cd-existing" value={dealId} onChange={setDealId} options={[{ value: "", label: t("chonDeal") }, ...options.map((o) => ({ value: o.id, label: o.label }))]} />
          )}
        </ModalField>
      </div>
    </GoalModal>
  );
}
