"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { createWorkItem, updateWorkItem } from "@/actions/work-items";
import type { DealTabData, DealTabRow } from "@/actions/crm-deals";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption, type PersonOptionSource } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { formatVnDateTime, formatYmd } from "@/components/sales/customer/customer-format";
import { DealStatusBadge } from "@/components/crm/deals/deal-format";
import { actionErrorMessage } from "@/lib/action-error";
import {
  DEAL_CHANNEL_LABEL,
  DEAL_CHANNELS,
  DEAL_CURRENCIES,
  isValidQuoteUrl,
  LOSS_REASON_MAX,
  measureRangeError,
  NEXT_ACTION_MAX,
  QUOTE_URL_ERROR,
  QUOTE_VERSION_MAX,
  type DealChannel,
  type DealStatus,
} from "@/lib/crm/deal-model";

// Form thêm / sửa deal của tab Deal (OGS-60): đủ trường nhập của spec mục 6; Mã, Customer_ID, tuổi deal, thời điểm đổi stage,
// Deal Status, dự án đã bàn giao chỉ đọc. Lưu qua createWorkItem / updateWorkItem — server kiểm lại mọi luật (lý do mất khi
// Cancel, kỳ đo, quyền). Lỗi máy chủ: báo lỗi, form giữ nguyên dữ liệu đã nhập.

export interface DealSaved {
  id: string;
  title: string;
  before: DealStatus | null;
  after: DealStatus;
  handedOver: boolean;
}

interface Props {
  spaceId: string;
  customerId: string;
  customerName: string;
  data: DealTabData;
  members: PersonOptionSource[];
  meId: string;
  /** null = thêm deal mới. */
  deal: DealTabRow | null;
  onClose: () => void;
  onSaved: (saved: DealSaved) => void;
}

/** Ô số tiền có thể để trống (null). Chỉ nhận chữ số. */
function AmountInput({ id, value, onChange }: { id: string; value: number | null; onChange: (v: number | null) => void }) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      value={value == null ? "" : new Intl.NumberFormat("vi-VN").format(value)}
      placeholder="—"
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 15);
        onChange(digits ? Number(digits) : null);
      }}
      className={`${MODAL_INPUT} text-right tabular-nums`}
    />
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="col-span-full pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{children}</h3>;
}

export function DealFormDialog({ spaceId, customerId, customerName, data, members, meId, deal, onClose, onSaved }: Props) {
  const uid = useId();
  const f = (name: string) => `${uid}-${name}`;
  const [title, setTitle] = useState(deal?.title ?? "");
  const [serviceCategoryId, setServiceCategoryId] = useState(deal?.serviceCategory?.id ?? "");
  const [channel, setChannel] = useState<DealChannel | "">(deal?.channel ?? "");
  const [leadSourceId, setLeadSourceId] = useState(deal?.leadSourceId ?? "");
  const [ownerId, setOwnerId] = useState(deal ? deal.owner?.id ?? "" : meId);
  const [stageId, setStageId] = useState(deal?.stage?.id ?? data.stages[0]?.id ?? "");
  const [value, setValue] = useState<number | null>(deal?.value ?? null);
  const [currency, setCurrency] = useState(deal?.currency ?? "VND");
  const [expectedCloseDate, setExpectedCloseDate] = useState(deal?.expectedCloseDate ?? "");
  const [followUpDate, setFollowUpDate] = useState(deal?.followUpDate ?? "");
  const [nextAction, setNextAction] = useState(deal?.nextAction ?? "");
  const [quoteUrl, setQuoteUrl] = useState(deal?.quoteUrl ?? "");
  const [quoteVersion, setQuoteVersion] = useState(deal?.quoteVersion ?? "");
  const [lossReason, setLossReason] = useState(deal?.lossReason ?? "");
  const [nmvTarget, setNmvTarget] = useState<number | null>(deal?.nmvTarget ?? null);
  const [approvedBudget, setApprovedBudget] = useState<number | null>(deal?.approvedBudget ?? null);
  const [measureFrom, setMeasureFrom] = useState(deal?.measureFrom ?? "");
  const [measureTo, setMeasureTo] = useState(deal?.measureTo ?? "");
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const stage = data.stages.find((s) => s.id === stageId) ?? null;
  const status: DealStatus = stage?.status ?? "OPEN";
  const readOnly = deal !== null && !deal.canEdit;

  const errors = {
    title: title.trim() ? null : "Nhập tên deal",
    lossReason: status === "LOST" && !lossReason.trim() ? `Nhập lý do mất / tạm dừng khi deal ở ${stage?.name ?? "Cancel"}` : null,
    measure: measureRangeError(measureFrom || null, measureTo || null),
    quoteUrl: quoteUrl.trim() && !isValidQuoteUrl(quoteUrl.trim()) ? QUOTE_URL_ERROR : null,
  };
  const firstError = Object.values(errors).find(Boolean) ?? null;
  const showError = (key: keyof typeof errors) => (submitted && errors[key] ? <span className="text-red-600">{errors[key]}</span> : null);

  // Service Category / Nguồn: mục đang dùng + mục deal đang có (đã ngừng dùng vẫn giữ được).
  const categoryOptions = [
    { value: "", label: "— Chưa chọn —" },
    ...data.serviceCategories.filter((c) => c.active || c.id === deal?.serviceCategory?.id).map((c) => ({ value: c.id, label: c.active ? c.name : `${c.name} (ngừng dùng)` })),
  ];
  const sourceOptions = [
    { value: "", label: "— Chưa chọn —" },
    ...data.leadSources.filter((s) => s.active || s.id === deal?.leadSourceId).map((s) => ({ value: s.id, label: s.active ? s.name : `${s.name} (ngừng dùng)` })),
  ];

  async function submit() {
    setSubmitted(true);
    if (firstError) { toast.error(firstError); return; }
    if (!data.dealTypeId && !deal) { toast.error("Space chưa có loại việc Deal"); return; }
    setSaving(true);
    const fields = {
      title: title.trim(),
      stageId: stageId || null,
      serviceCategoryId: serviceCategoryId || null,
      channel: channel || null,
      expectedCloseDate: expectedCloseDate || null,
      followUpDate: followUpDate || null,
      nextAction: nextAction.trim() || null,
      quoteUrl: quoteUrl.trim() || null,
      quoteVersion: quoteVersion.trim() || null,
      lossReason: lossReason.trim() || null,
      nmvTarget,
      approvedBudget,
      measureFrom: measureFrom || null,
      measureTo: measureTo || null,
      currency,
    };
    try {
      let id: string;
      if (deal) {
        await updateWorkItem(deal.id, { ...fields, assigneeId: ownerId || null, leadSourceId: leadSourceId || null, dealValue: value });
        id = deal.id;
      } else {
        const created = await createWorkItem({
          ...fields,
          stageId: stageId || undefined,
          typeId: data.dealTypeId ?? undefined,
          spaceId,
          customerId,
          assigneeId: ownerId || undefined,
          leadSourceId: leadSourceId || undefined,
          dealValue: value ?? undefined,
        });
        id = created.id;
      }
      toast.success(deal ? "Đã lưu deal" : "Đã thêm deal");
      onSaved({ id, title: title.trim(), before: deal?.status ?? null, after: status, handedOver: !!deal?.handover });
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được deal"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      width="max-w-3xl"
      title={deal ? `Deal ${deal.code ?? deal.key ?? ""}`.trim() : "Thêm deal"}
      subtitle={`Khách hàng: ${customerName}`}
      onClose={onClose}
      footer={
        <>
          {readOnly && <span className="text-[12px] text-slate-500">Bạn chỉ xem được deal này.</span>}
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{readOnly ? "Đóng" : "Huỷ"}</button>
          {!readOnly && (
            <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={saving}>{saving ? "Đang lưu…" : deal ? "Lưu" : "Thêm deal"}</button>
          )}
        </>
      }
    >
      <fieldset disabled={readOnly || saving} className="grid gap-3 sm:grid-cols-2">
        {/* Chỉ đọc (máy ghi) */}
        <dl className="col-span-full grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-[12px] sm:grid-cols-3">
          <ReadOnly label="Mã deal" value={deal?.code ?? "Cấp khi lưu"} />
          <ReadOnly label="Customer_ID" value={data.customerCode ?? "—"} />
          <div>
            <dt className="text-slate-500">Deal Status</dt>
            <dd className="mt-0.5"><DealStatusBadge status={status} /></dd>
          </div>
          <ReadOnly label="Tuổi deal" value={deal ? `${deal.ageDays} ngày` : "—"} />
          <ReadOnly label="Đổi stage lúc" value={deal ? formatVnDateTime(deal.stageChangedAt) : "—"} />
          <div>
            <dt className="text-slate-500">Dự án đã bàn giao</dt>
            <dd className="mt-0.5 truncate font-medium text-slate-800">
              {deal?.handover
                ? deal.handover.name
                  ? <Link className="text-blue-700 hover:underline" href={`/spaces/${deal.handover.spaceId}/projects/${deal.handover.projectId}`}>{deal.handover.name}</Link>
                  : "Đã bàn giao"
                : "Chưa bàn giao"}
            </dd>
          </div>
        </dl>

        <SectionTitle>Cơ hội bán</SectionTitle>
        <div className="col-span-full">
          <ModalField label="Tên deal" htmlFor={f("title")} required hint={showError("title")}>
            <input id={f("title")} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={MODAL_INPUT} placeholder="VD: Gói vận hành gian hàng 2027" aria-invalid={submitted && !!errors.title} />
          </ModalField>
        </div>
        <ModalField label="Service Category" labelId={f("cat")}>
          <CustomSelect value={serviceCategoryId} onChange={setServiceCategoryId} options={categoryOptions} aria-labelledby={f("cat")} emptyText="Không có" />
        </ModalField>
        <ModalField label="Kênh" labelId={f("channel")}>
          <CustomSelect
            value={channel}
            onChange={(v) => setChannel(v as DealChannel | "")}
            options={[{ value: "", label: "— Chưa chọn —" }, ...DEAL_CHANNELS.map((c) => ({ value: c, label: DEAL_CHANNEL_LABEL[c] }))]}
            aria-labelledby={f("channel")}
          />
        </ModalField>
        <ModalField label="Deal Source" labelId={f("source")}>
          <CustomSelect value={leadSourceId} onChange={setLeadSourceId} options={sourceOptions} aria-labelledby={f("source")} emptyText="Không có" />
        </ModalField>
        <ModalField label="Người phụ trách" labelId={f("owner")}>
          <CustomSelect
            value={ownerId}
            onChange={setOwnerId}
            options={[{ value: "", label: "— Chưa gán —", leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
            aria-labelledby={f("owner")}
          />
        </ModalField>
        <ModalField label="Pipeline Stage" labelId={f("stage")} hint={<>Deal Status tự tính: <DealStatusBadge status={status} /></>}>
          <CustomSelect value={stageId} onChange={setStageId} options={data.stages.map((s) => ({ value: s.id, label: s.name }))} aria-labelledby={f("stage")} />
        </ModalField>
        <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
          <ModalField label="Giá trị dự kiến" htmlFor={f("value")} hint="Không tính vào doanh thu.">
            <AmountInput id={f("value")} value={value} onChange={setValue} />
          </ModalField>
          <ModalField label="Tiền tệ" labelId={f("cur")}>
            <CustomSelect value={currency} onChange={setCurrency} options={DEAL_CURRENCIES.map((c) => ({ value: c, label: c }))} aria-labelledby={f("cur")} />
          </ModalField>
        </div>
        <ModalField label="Ngày dự kiến chốt" htmlFor={f("close")}>
          <input id={f("close")} type="date" value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label="Ngày follow up" htmlFor={f("follow")}>
          <input id={f("follow")} type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <div className="col-span-full">
          <ModalField label="Việc tiếp theo" htmlFor={f("next")}>
            <textarea id={f("next")} rows={2} maxLength={NEXT_ACTION_MAX} value={nextAction} onChange={(e) => setNextAction(e.target.value)} className={MODAL_TEXTAREA} />
          </ModalField>
        </div>

        <SectionTitle>Báo giá</SectionTitle>
        <ModalField label="Link báo giá" htmlFor={f("quote")} hint={showError("quoteUrl")}>
          <input id={f("quote")} type="url" value={quoteUrl} onChange={(e) => setQuoteUrl(e.target.value)} className={MODAL_INPUT} placeholder="https://…" aria-invalid={submitted && !!errors.quoteUrl} />
        </ModalField>
        <ModalField label="Phiên bản báo giá" htmlFor={f("qver")}>
          <input id={f("qver")} value={quoteVersion} maxLength={QUOTE_VERSION_MAX} onChange={(e) => setQuoteVersion(e.target.value)} className={MODAL_INPUT} placeholder="VD: v2" />
        </ModalField>
        <div className="col-span-full">
          <ModalField
            label="Lý do mất / tạm dừng"
            htmlFor={f("loss")}
            required={status === "LOST"}
            hint={showError("lossReason") ?? (status === "LOST" ? "Bắt buộc khi deal ở Cancel." : null)}
          >
            <textarea id={f("loss")} rows={2} maxLength={LOSS_REASON_MAX} value={lossReason} onChange={(e) => setLossReason(e.target.value)} className={MODAL_TEXTAREA} aria-invalid={submitted && !!errors.lossReason} />
          </ModalField>
        </div>

        <SectionTitle>Chuyển sang dự án khi Won</SectionTitle>
        <ModalField label={`NMV target (${currency})`} htmlFor={f("nmv")}>
          <AmountInput id={f("nmv")} value={nmvTarget} onChange={setNmvTarget} />
        </ModalField>
        <ModalField label={`Ngân sách đã duyệt (${currency})`} htmlFor={f("budget")}>
          <AmountInput id={f("budget")} value={approvedBudget} onChange={setApprovedBudget} />
        </ModalField>
        <ModalField label="Kỳ đo — từ ngày" htmlFor={f("mfrom")} hint={showError("measure")}>
          <input id={f("mfrom")} type="date" value={measureFrom} onChange={(e) => setMeasureFrom(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label="Kỳ đo — đến ngày" htmlFor={f("mto")}>
          <input id={f("mto")} type="date" value={measureTo} min={measureFrom || undefined} onChange={(e) => setMeasureTo(e.target.value)} className={MODAL_INPUT} aria-invalid={submitted && !!errors.measure} />
        </ModalField>
        {deal?.handover && (
          <p className="col-span-full text-[12px] text-slate-500">
            Deal đã bàn giao{deal.handover.at ? ` lúc ${formatVnDateTime(deal.handover.at)}` : ""} — sửa NMV / ngân sách / kỳ đo ở đây không đổi số của dự án.
          </p>
        )}
        {deal && <p className="col-span-full text-[12px] text-slate-500">Tạo ngày {formatYmd(deal.createdAt)}.</p>}
      </fieldset>
    </GoalModal>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-0.5 truncate font-medium tabular-nums text-slate-800">{value}</dd>
    </div>
  );
}
