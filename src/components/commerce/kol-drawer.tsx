"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, ClipboardList } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { OS_ACTION_CLASS, StatusChip } from "@/components/os/os-ui";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { ApplyTemplateDialog } from "@/components/projects/apply-template-dialog";
import { projectHref } from "@/components/projects/project-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { BookingDrawer, DrawerSection, IntInput, MoneyInput, SelectInput, TextArea, TextInput, decimalFromText, formatDateTimeVn, intFromText } from "@/components/commerce/booking-ui";
import { getCommerceOpsFormOptions } from "@/actions/commerce-ops";
import {
  createCreatorBooking,
  getCreatorBookingHistory,
  getCreatorFeeScope,
  moveCreatorBooking,
  setCreatorBookingArchived,
  updateCreatorBooking,
} from "@/actions/commerce-creator";
import { actionErrorMessage } from "@/lib/action-error";
import { KOL_TEMPLATE_NAME } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import type { FieldErrors } from "@/lib/commerce/booking-form";
import type { CreatorCardRow, CreatorFeeScope, CreatorLogRow } from "@/lib/commerce/booking-types";
import type { OpsFormOptions } from "@/lib/commerce/commerce-ops-types";
import { CREATOR_STATUSES, type CreatorStatus } from "@/lib/commerce/creator-booking-model";
import { useTranslations } from "next-intl";

// Ngăn kéo thẻ creator (OGS-82 mục 7): form tạo / sửa (lỗi theo ô), "Chuyển sang…", lịch sử chuyển trạng thái, "Áp checklist UGC
// Booking v1" (hộp thoại OGS-67 chọn sẵn mẫu + khách + dự án của thẻ), lưu trữ. Người chỉ có commerce.view: xem, không sửa.
// Phí / hoa hồng: chỉ hiện ô khi người dùng được xem phí (server đã bỏ số nếu không có quyền; khi lưu server giữ giá trị cũ).

const label = (code: string | null | undefined, name: string) => (code ? `${code} · ${name}` : name);

export const statusLabelKey = (s: CreatorStatus) => `kol.status.${s}` as CommerceMsgKey;

interface FormState {
  customerId: string;
  projectId: string;
  picUserId: string;
  creatorName: string;
  contact: string;
  product: string;
  deliverables: string;
  sampleQty: string;
  sampleSentAt: string;
  sampleReceivedAt: string;
  approvedAt: string;
  feeVnd: number | null;
  commissionPct: string;
  usageRights: string;
  postUrl: string;
}

function initialForm(card: CreatorCardRow | null): FormState {
  return {
    customerId: card?.customer?.id ?? "",
    projectId: card?.project.id ?? "",
    picUserId: card?.pic?.id ?? "",
    creatorName: card?.creatorName ?? "",
    contact: card?.contact ?? "",
    product: card?.product ?? "",
    deliverables: card?.deliverables ?? "",
    sampleQty: String(card?.sampleQty ?? 0),
    sampleSentAt: card?.sampleSentAt ?? "",
    sampleReceivedAt: card?.sampleReceivedAt ?? "",
    approvedAt: card?.approvedAt ?? "",
    feeVnd: card?.feeVnd ?? null,
    commissionPct: card?.commissionPct === null || card?.commissionPct === undefined ? "" : String(card.commissionPct),
    usageRights: card?.usageRights ?? "",
    postUrl: card?.postUrl ?? "",
  };
}

export function KolDrawer({ card, canManage, onClose, onCreated }: { card: CreatorCardRow | null; canManage: boolean; onClose: () => void; onCreated?: (id: string) => void }) {
  const tr = useTranslations("components.commerce.kolDrawer");
  const { t, locale } = useCommerceT();
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialForm(card));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [options, setOptions] = useState<OpsFormOptions | null>(null);
  const [scope, setScope] = useState<CreatorFeeScope | null>(null);
  const [history, setHistory] = useState<CreatorLogRow[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);

  const editable = canManage;
  const cardId = card?.id ?? null;
  const cardStatus = card?.status ?? null;

  useEffect(() => {
    if (!canManage) return;
    let alive = true;
    Promise.all([getCommerceOpsFormOptions(), getCreatorFeeScope()])
      .then(([o, s]) => {
        if (!alive) return;
        setOptions(o);
        setScope(s);
      })
      .catch((err: unknown) => alive && toast.error(actionErrorMessage(err, t("form.loadOptionsError"))));
    return () => {
      alive = false;
    };
  }, [canManage, t]);

  // Lịch sử: tải lại khi mở thẻ khác hoặc thẻ vừa đổi cột.
  useEffect(() => {
    if (!cardId) return;
    let alive = true;
    setHistory(null);
    setHistoryError(false);
    getCreatorBookingHistory(cardId)
      .then((rows) => alive && setHistory(rows))
      .catch(() => alive && setHistoryError(true));
    return () => {
      alive = false;
    };
  }, [cardId, cardStatus]);

  const set = <K extends keyof FormState>(key: K) => (v: FormState[K]) => setForm((f) => ({ ...f, [key]: v }));
  const err = (key: string) => (errors[key] ? t(errors[key]) : undefined);

  const withCurrent = (opts: readonly { value: string; label: string }[], current: { id: string; label: string } | null) =>
    current && !opts.some((o) => o.value === current.id) ? [{ value: current.id, label: current.label }, ...opts] : [...opts];
  const customerOptions = withCurrent(options?.customers ?? [], card?.customer ? { id: card.customer.id, label: label(card.customer.code, card.customer.name) } : null);
  const projectOptions = withCurrent(options?.projects ?? [], card ? { id: card.project.id, label: label(card.project.code, card.project.name) } : null);
  const userOptions = withCurrent(options?.users ?? [], card?.pic ? { id: card.pic.id, label: card.pic.name } : null);

  // Ô phí: thẻ đã có mà người xem không thấy phí → ẩn hẳn. Sửa được khi có quyền xem phí ở dự án đang chọn (server kiểm lại).
  const scopeAllows = !!scope && (scope.financeView || scope.ownedProjectIds.includes(form.projectId));
  const showFee = card ? card.feeVisible && (!editable || scopeAllows) : scopeAllows;
  const feeNote = card && !card.feeVisible ? t("kol.feeHidden") : !showFee && editable ? t("kol.feeHiddenCreate") : null;

  async function save() {
    setBusy(true);
    try {
      const payload = {
        customerId: form.customerId,
        projectId: form.projectId,
        picUserId: form.picUserId,
        creatorName: form.creatorName,
        contact: form.contact,
        product: form.product,
        deliverables: form.deliverables,
        sampleQty: intFromText(form.sampleQty) ?? 0,
        sampleSentAt: form.sampleSentAt,
        sampleReceivedAt: form.sampleReceivedAt,
        approvedAt: form.approvedAt,
        feeVnd: form.feeVnd,
        commissionPct: decimalFromText(form.commissionPct),
        usageRights: form.usageRights,
        postUrl: form.postUrl,
      };
      const result = card ? await updateCreatorBooking(card.id, payload) : await createCreatorBooking(payload);
      if (!result.ok) {
        setErrors(result.fieldErrors);
        toast.error(t("form.fixErrors"));
        return;
      }
      setErrors({});
      toast.success(card ? t("form.saved") : t("form.created"));
      router.refresh();
      if (!card) {
        onCreated?.(result.id);
        onClose();
      }
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  async function move(to: string) {
    if (!card || !to || to === card.status) return;
    setBusy(true);
    try {
      await moveCreatorBooking(card.id, to);
      toast.success(t("kol.moved", { status: t(statusLabelKey(to as CreatorStatus)) }));
      router.refresh();
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!card) return;
    setBusy(true);
    try {
      await setCreatorBookingArchived(card.id, !card.archived);
      toast.success(t(card.archived ? "detail.unarchivedDone" : "detail.archivedDone"));
      router.refresh();
      if (!card.archived) onClose();
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !editable || busy;
  const chips = card ? (
    <>
      <StatusChip label={t(statusLabelKey(card.status))} tone="blue" />
      {card.missingPostUrl && <StatusChip label={t("kol.flag.missingPost")} tone="red" />}
      {card.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
    </>
  ) : null;

  const footer = (
    <>
      {card && <p className="text-[11px] text-slate-500">{t("kol.applyHint", { template: KOL_TEMPLATE_NAME })}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {card && canManage && (
          <button type="button" data-commerce-archive onClick={() => void toggleArchive()} disabled={busy} className={BTN_GHOST}>
            {card.archived ? <ArchiveRestore size={12} aria-hidden /> : <Archive size={12} aria-hidden />}
            {t(card.archived ? "detail.unarchive" : "detail.archive")}
          </button>
        )}
        {card && (
          <button type="button" data-commerce-apply onClick={() => setApplying(true)} disabled={busy} className={BTN_GHOST}>
            <ClipboardList size={12} aria-hidden /> {t("kol.apply")}
          </button>
        )}
        {editable ? (
          <button type="button" data-commerce-save onClick={() => void save()} disabled={busy || !options} className={OS_ACTION_CLASS}>
            {busy ? t("form.saving") : t("form.save")}
          </button>
        ) : (
          <button type="button" onClick={onClose} className={BTN_GHOST}>
            {t("detail.close")}
          </button>
        )}
      </div>
    </>
  );

  return (
    <>
      <BookingDrawer
        title={card ? card.creatorName : t("kol.form.createTitle")}
        eyebrow={card ? t("kol.form.editTitle") : t("tab.kol")}
        chips={chips}
        onClose={onClose}
        busy={busy}
        paused={applying}
        footer={footer}
        dataAttr={{ "data-commerce-kol-drawer": card?.id ?? "new" }}
      >
        {!canManage && <p className="rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{t("kol.readOnly")}</p>}
        {card && canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500">{t("field.status")}</span>
            <CustomSelect
              size="sm"
              value=""
              onChange={(v) => void move(v)}
              disabled={busy}
              placeholder={t("kol.moveTo")}
              aria-label={t("kol.moveTo")}
              options={CREATOR_STATUSES.filter((s) => s !== card.status).map((s) => ({ value: s, label: t(statusLabelKey(s)) }))}
            />
          </div>
        )}
        <DrawerSection title={t("detail.info")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextInput label={t("field.creatorName")} required wide value={form.creatorName} onChange={set("creatorName")} error={err("creatorName")} disabled={disabled} />
            <SelectInput label={t("field.customerId")} required value={form.customerId} onChange={set("customerId")} options={customerOptions} error={err("customerId")} disabled={disabled} />
            <SelectInput label={t("field.projectId")} required value={form.projectId} onChange={set("projectId")} options={projectOptions} error={err("projectId")} disabled={disabled} />
            <SelectInput label={t("field.picUserId")} allowEmpty value={form.picUserId} onChange={set("picUserId")} options={userOptions} error={err("picUserId")} disabled={disabled} />
            <TextInput label={t("field.contact")} value={form.contact} onChange={set("contact")} error={err("contact")} disabled={disabled} />
            <TextInput label={t("field.product")} wide value={form.product} onChange={set("product")} error={err("product")} disabled={disabled} />
            <TextArea label={t("field.deliverables")} wide value={form.deliverables} onChange={set("deliverables")} error={err("deliverables")} disabled={disabled} />
            <IntInput label={t("field.sampleQty")} value={form.sampleQty} onChange={set("sampleQty")} error={err("sampleQty")} disabled={disabled} />
            <TextInput label={t("field.sampleSentAt")} type="date" value={form.sampleSentAt} onChange={set("sampleSentAt")} error={err("sampleSentAt")} disabled={disabled} />
            <TextInput label={t("field.sampleReceivedAt")} type="date" value={form.sampleReceivedAt} onChange={set("sampleReceivedAt")} error={err("sampleReceivedAt")} disabled={disabled} />
            <TextInput label={t("field.approvedAt")} type="date" value={form.approvedAt} onChange={set("approvedAt")} error={err("approvedAt")} disabled={disabled} />
            {showFee && (
              <>
                <MoneyInput label={t("field.feeVnd")} value={form.feeVnd} onChange={set("feeVnd")} error={err("feeVnd")} disabled={disabled} />
                <TextInput label={t("field.commissionPct")} value={form.commissionPct} onChange={(v) => set("commissionPct")(v.replace(/[^0-9.,]/g, ""))} error={err("commissionPct")} disabled={disabled} />
              </>
            )}
            {feeNote && <p className="rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-800 sm:col-span-2">{feeNote}</p>}
            <TextArea label={t("field.usageRights")} wide value={form.usageRights} onChange={set("usageRights")} error={err("usageRights")} disabled={disabled} />
            <TextInput label={t("field.postUrl")} type="url" wide placeholder={tr("https")} value={form.postUrl} onChange={set("postUrl")} error={err("postUrl")} disabled={disabled} />
          </div>
          {card && (
            <p className="mt-2 text-[11px] text-slate-500">
              <Link href={projectHref(card.project.spaceId, card.project.id)} className="text-[#377301] underline underline-offset-2">
                {t("detail.openProject")}
              </Link>
            </p>
          )}
        </DrawerSection>
        {card && (
          <DrawerSection title={t("kol.history")}>
            {historyError ? (
              <p className="text-[12px] text-red-600">{t("kol.historyError")}</p>
            ) : history === null ? (
              <p className="text-[12px] text-slate-400">{t("kol.historyLoading")}</p>
            ) : history.length === 0 ? (
              <p className="text-[12px] text-slate-400">{t("kol.historyEmpty")}</p>
            ) : (
              <ol data-commerce-kol-history className="space-y-1.5 text-[12px]">
                {history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-[#EEF2EF] px-2.5 py-1.5">
                    <span className="font-semibold text-slate-800">
                      {t(statusLabelKey(h.fromStatus))} → {t(statusLabelKey(h.toStatus))}
                    </span>
                    <span className="text-slate-500">
                      {h.userName ?? "—"} · {formatDateTimeVn(h.createdAt, locale)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </DrawerSection>
        )}
      </BookingDrawer>
      {applying && card && (
        <ApplyTemplateDialog
          currentSpaceId={card.project.spaceId}
          onClose={() => setApplying(false)}
          preset={{
            templateName: KOL_TEMPLATE_NAME,
            customer: card.customer ? { id: card.customer.id, label: label(card.customer.code, card.customer.name) } : null,
            projectId: card.project.id,
            commerceRecordId: card.id,
          }}
        />
      )}
    </>
  );
}
