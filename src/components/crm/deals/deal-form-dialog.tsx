"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { createWorkItem, updateWorkItem } from "@/actions/work-items";
import type { DealTabData, DealTabRow } from "@/actions/crm-deals";
import { CustomSelect } from "@/components/custom-select";
import { EmptyOptionAvatar, personOption, type PersonOptionSource } from "@/components/ui/person-option";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { useFormat } from "@/components/i18n/use-format";
import { DealStatusBadge } from "@/components/crm/deals/deal-format";
import { useProfileStatusText } from "@/components/crm/use-profile-status-text";
import { defaultWonProject, WonProjectFields, type WonProjectValues } from "@/components/crm/deals/deal-won";
import { actionErrorMessage } from "@/lib/action-error";
import { DEAL_CURRENCIES, isValidQuoteUrl, LOSS_REASON_MAX, measureRangeError, NEXT_ACTION_MAX, QUOTE_VERSION_MAX, type DealStatus } from "@/lib/crm/deal-model";
import { vnToday } from "@/lib/calendar-time";
import { useTranslations } from "next-intl";

// Form thêm / sửa deal của tab Deal (OGS-60): đủ trường nhập của spec mục 6; Mã, Customer_ID, tuổi deal, thời điểm đổi stage,
// Deal Status, dự án của deal chỉ đọc. Lưu qua createWorkItem / updateWorkItem — server kiểm lại mọi luật (lý do mất khi
// Cancel, kỳ đo, quyền). Lỗi máy chủ: báo lỗi, form giữ nguyên dữ liệu đã nhập.
// OGS-142: chọn stage nhóm Thắng cho deal đang mở / thua chưa có dự án → hiện ô "PIC dự án" + "Ngày bắt đầu"; lưu = tự tạo dự án PRJ.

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
  /** Hôm nay (YYYY-MM-DD giờ VN) — Ngày bắt đầu mặc định của dự án tự tạo khi Thắng. Thiếu → tính ở trình duyệt (giờ VN). */
  today?: string;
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

export function DealFormDialog({ spaceId, customerId, customerName, data, members, meId, deal, today, onClose, onSaved }: Props) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.crm.deals.dealFormDialog");
  const statusText = useProfileStatusText(); // OGS-288: tên stage chuẩn chưa đổi → tiếng Việt
  const fmt = useFormat();
  const uid = useId();
  const f = (name: string) => `${uid}-${name}`;
  const [title, setTitle] = useState(deal?.title ?? "");
  const [serviceCategoryId, setServiceCategoryId] = useState(deal?.serviceCategory?.id ?? "");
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
  const [wonProject, setWonProject] = useState<WonProjectValues>(() => defaultWonProject(members, data.customerOwnerId, today ?? vnToday()));

  const stage = data.stages.find((s) => s.id === stageId) ?? null;
  const status: DealStatus = stage?.status ?? "OPEN";
  const readOnly = deal !== null && !deal.canEdit;
  // Lần lưu này làm deal vào Thắng lần đầu (deal đang mở / thua, chưa có dự án) → server tự tạo dự án với 2 ô dưới.
  const createsProject = deal !== null && status === "WON" && deal.status !== "WON" && !deal.handover;

  const errors = {
    title: title.trim() ? null : t("nhapTenDeal"),
    // i18n-ignore — "Cancel" là tên stage gốc (dữ liệu); statusText đổi ra chữ hiển thị (Đã hủy).
    lossReason: status === "LOST" && !lossReason.trim() ? t("nhapLyDoMatTam", { value: statusText(stage?.name ?? "Cancel") }) : null,
    measure: measureRangeError(measureFrom || null, measureTo || null),
    quoteUrl: quoteUrl.trim() && !isValidQuoteUrl(quoteUrl.trim()) ? tlLibText("QUOTE_URL_ERROR") : null,
    wonStart: createsProject && !wonProject.startDate ? t("chonNgayBatDau") : null,
  };
  const firstError = Object.values(errors).find(Boolean) ?? null;
  const showError = (key: keyof typeof errors) => (submitted && errors[key] ? <span className="text-red-600">{errors[key]}</span> : null);

  // Service Category / Nguồn: mục đang dùng + mục deal đang có (đã ngừng dùng vẫn giữ được).
  const categoryItems = data.serviceCategories
    .filter((c) => c.active || c.id === deal?.serviceCategory?.id)
    .map((c) => ({ value: c.id, label: c.active ? c.name : t("ngungDung", { name: c.name }) }));
  const sourceItems = data.leadSources
    .filter((s) => s.active || s.id === deal?.leadSourceId)
    .map((s) => ({ value: s.id, label: s.active ? s.name : t("ngungDung", { name: s.name }) }));
  // OGS-100: danh sách rỗng → ô không hiện "— Chưa chọn —" trơn mà gợi ý thêm trong Cài đặt (kèm link tới đúng trang Cài đặt).
  const emptyLabel = t("chuaCoLuaChon");
  const categoryOptions = [{ value: "", label: categoryItems.length ? t("chuaChon") : emptyLabel }, ...categoryItems];
  const sourceOptions = [{ value: "", label: sourceItems.length ? t("chuaChon") : emptyLabel }, ...sourceItems];
  const settingsHint = (items: readonly unknown[], suffix: string) =>
    items.length === 0 ? (
      <Link href={`/spaces/${spaceId}/settings/${suffix}`} className="font-medium text-[var(--os-primary)] underline">
        {t("themTrongCaiDat")}
      </Link>
    ) : null;

  async function submit() {
    setSubmitted(true);
    if (firstError) { toast.error(firstError); return; }
    if (!data.dealTypeId && !deal) { toast.error(t("spaceChuaCoLoaiViec")); return; }
    setSaving(true);
    const fields = {
      title: title.trim(),
      stageId: stageId || null,
      serviceCategoryId: serviceCategoryId || null,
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
        await updateWorkItem(deal.id, {
          ...fields,
          assigneeId: ownerId || null,
          leadSourceId: leadSourceId || null,
          dealValue: value,
          ...(createsProject ? { wonProject: { ownerId: wonProject.ownerId, startDate: wonProject.startDate } } : {}),
        });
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
      toast.success(deal ? t("daLuuDeal") : t("daThemDeal"));
      onSaved({ id, title: title.trim(), before: deal?.status ?? null, after: status, handedOver: !!deal?.handover });
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocDeal")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      width="max-w-3xl"
      title={deal ? t("coHoiMa", { code: deal.code ?? deal.key ?? "" }).trim() : t("themDeal")}
      subtitle={t("khachHang", { customerName })}
      onClose={onClose}
      footer={
        <>
          {readOnly && <span className="text-[12px] text-slate-500">{t("banChiXemDuocDeal")}</span>}
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{readOnly ? t("dong") : t("huy")}</button>
          {!readOnly && (
            <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={saving}>{saving ? t("dangLuu") : deal ? t("luu") : t("themDeal")}</button>
          )}
        </>
      }
    >
      <fieldset disabled={readOnly || saving} className="grid gap-3 sm:grid-cols-2">
        {/* Chỉ đọc (máy ghi) */}
        <dl className="col-span-full grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-[12px] sm:grid-cols-3">
          <ReadOnly label={t("maDeal")} value={deal?.code ?? t("capKhiLuu")} />
          <ReadOnly label={t("customerID")} value={data.customerCode ?? "—"} />
          <div>
            <dt className="text-slate-500">{t("dealStatus")}</dt>
            <dd className="mt-0.5"><DealStatusBadge status={status} /></dd>
          </div>
          <ReadOnly label={t("tuoiDeal")} value={deal ? t("soNgay", { count: deal.ageDays }) : "—"} />
          <ReadOnly label={t("doiStageLuc")} value={deal ? fmt.dateTime(deal.stageChangedAt) : "—"} />
          <div className="min-w-0">
            <dt className="text-slate-500">{t("duAnCuaDeal")}</dt>
            <dd className="mt-0.5 truncate font-medium text-slate-800">
              {deal?.handover
                ? deal.handover.name
                  ? (
                    <Link className="text-blue-700 hover:underline" href={`/spaces/${deal.handover.spaceId}/projects/${deal.handover.projectId}`}>
                      {[deal.handover.code, deal.handover.name].filter(Boolean).join(" · ")}
                    </Link>
                  )
                  : t("daCoDuAn")
                : t("chuaCoDuAn")}
            </dd>
          </div>
        </dl>

        <SectionTitle>{t("coHoiBan")}</SectionTitle>
        <div className="col-span-full">
          <ModalField label={t("tenDeal")} htmlFor={f("title")} required hint={showError("title")}>
            <input id={f("title")} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={MODAL_INPUT} placeholder={t("vDGoiVanHanhGian")} aria-invalid={submitted && !!errors.title} />
          </ModalField>
        </div>
        <ModalField label={t("serviceCategory")} labelId={f("cat")} hint={settingsHint(categoryItems, "service-categories")}>
          <CustomSelect value={serviceCategoryId} onChange={setServiceCategoryId} options={categoryOptions} aria-labelledby={f("cat")} emptyText={t("khongCoDichVuPhuHop")} alwaysSearchable />
        </ModalField>
        <ModalField label={t("dealSource")} labelId={f("source")} hint={settingsHint(sourceItems, "lead-sources")}>
          <CustomSelect value={leadSourceId} onChange={setLeadSourceId} options={sourceOptions} aria-labelledby={f("source")} emptyText={t("khongCo")} />
        </ModalField>
        <ModalField label={t("nguoiPhuTrach")} labelId={f("owner")}>
          <CustomSelect
            value={ownerId}
            onChange={setOwnerId}
            options={[{ value: "", label: t("chuaGan"), leading: <EmptyOptionAvatar /> }, ...members.map((m) => personOption(m))]}
            aria-labelledby={f("owner")}
          />
        </ModalField>
        <ModalField
          label={t("pipelineStage")}
          labelId={f("stage")}
          hint={settingsHint(data.stages, "pipeline-stages") ?? <>{t("dealStatusTuTinh")} <DealStatusBadge status={status} /></>}
        >
          <CustomSelect
            value={stageId}
            onChange={setStageId}
            options={data.stages.length ? data.stages.map((s) => ({ value: s.id, label: statusText(s.name) })) : [{ value: "", label: emptyLabel }]}
            aria-labelledby={f("stage")}
          />
        </ModalField>
        <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
          <ModalField label={t("giaTriDuKien")} htmlFor={f("value")} hint={t("khongTinhVaoDoanhThu")}>
            <AmountInput id={f("value")} value={value} onChange={setValue} />
          </ModalField>
          <ModalField label={t("tienTe")} labelId={f("cur")}>
            <CustomSelect value={currency} onChange={setCurrency} options={DEAL_CURRENCIES.map((c) => ({ value: c, label: c }))} aria-labelledby={f("cur")} />
          </ModalField>
        </div>
        <ModalField label={t("ngayDuKienChot")} htmlFor={f("close")}>
          <input id={f("close")} type="date" value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("ngayFollowUp")} htmlFor={f("follow")}>
          <input id={f("follow")} type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <div className="col-span-full">
          <ModalField label={t("viecTiepTheo")} htmlFor={f("next")}>
            <textarea id={f("next")} rows={2} maxLength={NEXT_ACTION_MAX} value={nextAction} onChange={(e) => setNextAction(e.target.value)} className={MODAL_TEXTAREA} />
          </ModalField>
        </div>

        <SectionTitle>{t("baoGia")}</SectionTitle>
        <ModalField label={t("linkBaoGia")} htmlFor={f("quote")} hint={showError("quoteUrl")}>
          <input id={f("quote")} type="url" value={quoteUrl} onChange={(e) => setQuoteUrl(e.target.value)} className={MODAL_INPUT} placeholder={t("https")} aria-invalid={submitted && !!errors.quoteUrl} />
        </ModalField>
        <ModalField label={t("phienBanBaoGia")} htmlFor={f("qver")}>
          <input id={f("qver")} value={quoteVersion} maxLength={QUOTE_VERSION_MAX} onChange={(e) => setQuoteVersion(e.target.value)} className={MODAL_INPUT} placeholder="VD: v2" />
        </ModalField>
        <div className="col-span-full">
          <ModalField
            label={t("lyDoMatTamDung")}
            htmlFor={f("loss")}
            required={status === "LOST"}
            hint={showError("lossReason") ?? (status === "LOST" ? t("batBuocKhiDealO") : null)}
          >
            <textarea id={f("loss")} rows={2} maxLength={LOSS_REASON_MAX} value={lossReason} onChange={(e) => setLossReason(e.target.value)} className={MODAL_TEXTAREA} aria-invalid={submitted && !!errors.lossReason} />
          </ModalField>
        </div>

        {createsProject && (
          <>
            <SectionTitle>{t("duAnSeTaoKhiLuu")}</SectionTitle>
            <p className="col-span-full -mt-1 text-[12px] text-slate-500">{t("dealThangTuTaoDuAn")}</p>
            <WonProjectFields members={members} value={wonProject} onChange={setWonProject} />
            {showError("wonStart") && <p className="col-span-full text-[12px]">{showError("wonStart")}</p>}
          </>
        )}

        <SectionTitle>{t("chuyenSangDuAnKhi")}</SectionTitle>
        <ModalField label={t("nMVTarget", { currency })} htmlFor={f("nmv")}>
          <AmountInput id={f("nmv")} value={nmvTarget} onChange={setNmvTarget} />
        </ModalField>
        <ModalField label={t("nganSachDaDuyet", { currency })} htmlFor={f("budget")}>
          <AmountInput id={f("budget")} value={approvedBudget} onChange={setApprovedBudget} />
        </ModalField>
        <ModalField label={t("kyDoTuNgay")} htmlFor={f("mfrom")} hint={showError("measure")}>
          <input id={f("mfrom")} type="date" value={measureFrom} onChange={(e) => setMeasureFrom(e.target.value)} className={MODAL_INPUT} />
        </ModalField>
        <ModalField label={t("kyDoDenNgay")} htmlFor={f("mto")}>
          <input id={f("mto")} type="date" value={measureTo} min={measureFrom || undefined} onChange={(e) => setMeasureTo(e.target.value)} className={MODAL_INPUT} aria-invalid={submitted && !!errors.measure} />
        </ModalField>
        {deal?.handover && (
          <p className="col-span-full text-[12px] text-slate-500">
            {t("dealDaCoDuAnSua", { value: deal.handover.at ? t("luc", { value: fmt.dateTime(deal.handover.at) }) : "" })}
          </p>
        )}
        {deal && <p className="col-span-full text-[12px] text-slate-500">{t("taoNgay", { value: fmt.date(deal.createdAt) })}</p>}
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
