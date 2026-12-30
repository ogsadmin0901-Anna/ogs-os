"use client";

// OGS-368 — nhóm «Hợp đồng & Phụ lục» (tab Phụ lục & file của Project + chi tiết phụ lục ở Finance): trạng thái phụ lục (6 trạng thái), số,
// PIC soạn, 3 ngày (gửi, follow-up, ký), 2 link (bản nháp, bản ký), CEO duyệt, lịch sử. Chuyển trạng thái tự do, trừ «Đã gửi khách» khi CEO
// chưa duyệt (lựa chọn đó tắt + dòng nhắc; máy chủ kiểm lại). Mã PRJ không đổi khi phụ lục đổi trạng thái. Người không sửa được chỉ xem.

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { LoaderCircle } from "lucide-react";
import { OS_ACTION_CLASS, SectionCard, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { DocLink, InfoGrid, SelectField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { formatVnDate, formatVnDateTime } from "@/components/sales/customer/customer-format";
import { approveFinAnnex, updateAnnexTrack, type AnnexDetailView, type AnnexTrackForm } from "@/actions/finance-annexes";
import { ANNEX_NUMBER_MAX, ANNEX_STATUSES, annexStatusOf, type AnnexStatusValue } from "@/lib/annexes/annex-model";

export const ANNEX_STATUS_TONE: Record<AnnexStatusValue, StatusTone> = {
  NOT_STARTED: "gray",
  DRAFTING: "yellow",
  SENT: "blue",
  WAITING_SIGN: "blue",
  SIGNED: "green",
  NOT_APPLICABLE: "gray",
};

export function useAnnexStatusLabel() {
  const t = useTranslations("components.finance.annexes");
  return (status: AnnexStatusValue) => t(`status.${status}`);
}

export function AnnexStatusChip({ status }: { status: AnnexStatusValue }) {
  const label = useAnnexStatusLabel();
  return <StatusChip label={label(status)} tone={ANNEX_STATUS_TONE[status]} />;
}

interface FormState {
  status: AnnexStatusValue;
  number: string;
  draftPicId: string;
  sentDate: string;
  followUpDate: string;
  signedDate: string;
  draftUrl: string;
  signedUrl: string;
}

function formOf(view: AnnexDetailView): FormState {
  const a = view.annex;
  return {
    status: a.status,
    number: a.number ?? "",
    draftPicId: a.draft_pic?.id ?? "",
    sentDate: a.sent_date ?? "",
    followUpDate: a.follow_up_date ?? "",
    signedDate: a.signed_date ?? "",
    draftUrl: a.draft_url ?? "",
    signedUrl: a.signed_url ?? "",
  };
}

/** Chỉ ô đã đổi (so bản đang lưu) — trống gửi null (xoá). */
function changedFields(before: FormState, after: FormState): AnnexTrackForm {
  const out: AnnexTrackForm = {};
  for (const key of Object.keys(after) as (keyof FormState)[]) {
    if (before[key] === after[key]) continue;
    const v = after[key].trim();
    (out as Record<string, string | null>)[key] = key === "status" ? v : v || null;
  }
  return out;
}

const DATE_FIELDS = new Set(["sentDate", "followUpDate", "signedDate"]);
const LINK_FIELDS = new Set(["finalFileUrl", "signedFileUrl"]);

/** Lưu / duyệt xong → máy chủ trả bản mới (updated_at đổi) → form dựng lại theo bản đã lưu. */
export function AnnexTrackPanel({ view, title }: { view: AnnexDetailView; title?: string }) {
  return <AnnexTrackPanelBody key={`${view.annex.updated_at}-${view.history.length}`} view={view} title={title} />;
}

function AnnexTrackPanelBody({ view, title }: { view: AnnexDetailView; title?: string }) {
  const t = useTranslations("components.finance.annexTrack");
  const statusLabel = useAnnexStatusLabel();
  const { run, busy } = useFinanceAction();
  const a = view.annex;
  const saved = useMemo(() => formOf(view), [view]);
  const [form, setForm] = useState<FormState>(saved);
  const [error, setError] = useState<string | null>(null);
  const approved = !!a.ceo_approved_at;
  const changes = changedFields(saved, form);
  const dirty = Object.keys(changes).length > 0;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const peopleById = useMemo(() => new Map(view.people.map((p) => [p.id, p.name])), [view.people]);
  const historyPeople = useMemo(() => {
    const m = new Map(peopleById);
    if (a.draft_pic) m.set(a.draft_pic.id, a.draft_pic.name);
    return m;
  }, [peopleById, a.draft_pic]);

  const statusOptions = ANNEX_STATUSES.map((s) => ({
    value: s,
    label: s === "SENT" && !approved ? `${statusLabel(s)} — ${t("canCeoDuyet")}` : statusLabel(s),
  }));
  const peopleOptions = view.people.map((p) => ({ value: p.id, label: p.name }));

  const save = async () => {
    if (form.status === "SENT" && saved.status !== "SENT" && !approved) return setError(t("canCeoDuyetTruoc"));
    setError(null);
    await run(() => updateAnnexTrack(a.id, changes), t("daLuu"));
  };

  const historyValue = (field: string, value: string | null): string => {
    if (!value) return "—";
    if (field === "status") return statusLabel(annexStatusOf(value));
    if (field === "draftPicId") return historyPeople.get(value) ?? t("nguoiKhac");
    if (field === "ceoApproved") return formatVnDate(value);
    if (DATE_FIELDS.has(field)) return formatVnDate(`${value}T00:00:00+07:00`);
    if (LINK_FIELDS.has(field)) return t("link");
    return value;
  };
  const fieldLabel = (field: string): string => (t.has(`field.${field}`) ? t(`field.${field}`) : field);

  const ceoLine = approved ? t("ceoDaDuyet", { name: a.ceo_approved_by?.name ?? "—", date: formatVnDate(a.ceo_approved_at) }) : t("ceoChuaDuyet");

  return (
    <SectionCard title={title ?? t("tieuDe")} subtitle={t("phuDe")} action={<AnnexStatusChip status={a.status} />}>
      <div className="space-y-4" data-annex-track={a.id}>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className={approved ? "text-emerald-800" : "text-amber-800"}>{ceoLine}</span>
          {!approved && view.can["ceo-approve"] && (
            <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={() => void run(() => approveFinAnnex(a.id), t("daDuyet"))}>
              {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
              {t("duyetPhuLuc")}
            </button>
          )}
        </div>

        {view.canEdit ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <SelectField label={t("field.status")} value={form.status} onChange={(v) => set("status", v as AnnexStatusValue)} options={statusOptions} />
              <TextField label={t("field.number")} value={form.number} onChange={(v) => set("number", v.slice(0, ANNEX_NUMBER_MAX))} />
              <SelectField label={t("field.draftPicId")} value={form.draftPicId} onChange={(v) => set("draftPicId", v)} options={peopleOptions} allowEmpty />
              <TextField type="date" label={t("field.sentDate")} value={form.sentDate} onChange={(v) => set("sentDate", v)} />
              <TextField type="date" label={t("field.followUpDate")} value={form.followUpDate} onChange={(v) => set("followUpDate", v)} />
              <TextField type="date" label={t("field.signedDate")} value={form.signedDate} onChange={(v) => set("signedDate", v)} />
              <TextField type="url" label={t("field.finalFileUrl")} value={form.draftUrl} onChange={(v) => set("draftUrl", v)} placeholder="https://" /* i18n-ignore — mẫu link */ />
              <TextField type="url" label={t("field.signedFileUrl")} value={form.signedUrl} onChange={(v) => set("signedUrl", v)} placeholder="https://" /* i18n-ignore — mẫu link */ />
            </div>
            {form.status === "SENT" && !approved && saved.status !== "SENT" && <p className="text-[12px] text-amber-800">{t("canCeoDuyetTruoc")}</p>}
            {error && (
              <p role="alert" className="text-[12px] text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className={OS_ACTION_CLASS} disabled={busy || !dirty}>
                {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
                {t("luu")}
              </button>
              {dirty && (
                <button type="button" className="text-[12px] text-slate-600 underline underline-offset-2" disabled={busy} onClick={() => setForm(saved)}>
                  {t("huyThayDoi")}
                </button>
              )}
            </div>
          </form>
        ) : (
          <InfoGrid
            items={[
              { label: t("field.status"), value: statusLabel(a.status) },
              { label: t("field.number"), value: a.number ?? "—" },
              { label: t("field.draftPicId"), value: a.draft_pic?.name ?? "—" },
              { label: t("field.sentDate"), value: a.sent_date ? formatVnDate(`${a.sent_date}T00:00:00+07:00`) : "—" },
              { label: t("field.followUpDate"), value: a.follow_up_date ? formatVnDate(`${a.follow_up_date}T00:00:00+07:00`) : "—" },
              { label: t("field.signedDate"), value: a.signed_date ? formatVnDate(`${a.signed_date}T00:00:00+07:00`) : "—" },
              { label: t("field.finalFileUrl"), value: <DocLink url={a.draft_url} /> },
              { label: t("field.signedFileUrl"), value: <DocLink url={a.signed_url} /> },
            ]}
          />
        )}

        <section aria-label={t("lichSu")} className="space-y-2">
          <h4 className="text-[13px] font-semibold text-os-ink">{t("lichSu")}</h4>
          {view.history.length === 0 ? (
            <p className="text-[12px] text-os-muted">{t("chuaCoLichSu")}</p>
          ) : (
            <ol className="space-y-1.5 text-[12px] text-slate-700" data-annex-history>
              {view.history.map((h) => (
                <li key={h.id} className="flex flex-wrap gap-x-2">
                  <span className="text-slate-500">{formatVnDateTime(h.at)}</span>
                  <span className="font-medium">{h.by?.name ?? t("heThong")}</span>
                  <span>
                    {h.field === "ceoApproved"
                      ? t("dongDuyet")
                      : t("dongDoi", { field: fieldLabel(h.field), old: historyValue(h.field, h.old_value), new: historyValue(h.field, h.new_value) })}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </SectionCard>
  );
}
