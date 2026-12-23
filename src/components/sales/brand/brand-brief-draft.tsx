"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import {
  getProposalDraft,
  proposalDraftFileToQuote,
  reviseProposalDraft,
  scoreProposalDraftFile,
  startProposalDraft,
  type ProposalDraftFileView,
  type ProposalDraftView,
} from "@/actions/proposal-draft";
import { SectionCard } from "@/components/os/os-ui";
import { BTN_OUTLINE, BTN_SOLID } from "@/components/sales/customer/customer-styles";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { DialogShell } from "@/components/sales/customer/customer-linked-work-dialogs";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import type { BriefStatus } from "@/lib/crm/brand-brief-model";
import { DRAFT_SCORES, REVISION_NOTE_MAX, canReviseDraft, type DraftScore } from "@/lib/crm/proposal-draft-model";

// Khối "Bản DRAFT" của tab Brief đề xuất (OGS-200, W41): nút Soạn (kiểm ô bắt buộc → hộp xác nhận → "Agent đang soạn"), bảng file DRAFT của
// round mới nhất (loại, tên + link, dòng kiểm giá, chấm điểm, Đưa vào Báo giá), Yêu cầu sửa (ghi chú bắt buộc). Chỉ hiện khi brief có cờ
// can_draft (CEO / Manager rà báo giá của khách) — máy chủ kiểm lại mọi hành động (proposal-draft-server.ts). Lỗi API → hiện câu lỗi, giữ
// nguyên dữ liệu đang thấy. Hộp thoại: DialogShell (createPortal ra document.body).

type Dialog = { kind: "start" } | { kind: "revise" } | { kind: "to-quote"; file: ProposalDraftFileView };

export function BrandBriefDraft({
  view,
  status,
  briefMissing,
  dirty,
  onChange,
}: {
  view: ProposalDraftView;
  /** Trạng thái brief đang hiện ở tab (đổi theo cả lần Lưu brief). */
  status: BriefStatus;
  /** Ô bắt buộc còn trống trên brief ĐÃ LƯU (mã). */
  briefMissing: readonly string[];
  /** Form brief có thay đổi chưa lưu — Agent soạn theo brief ĐÃ LƯU nên phải Lưu trước khi Soạn / Yêu cầu sửa. */
  dirty: boolean;
  onChange: (next: ProposalDraftView) => void;
}) {
  const t = useTranslations("components.sales.brandPage.brief.draft");
  const tb = useTranslations("components.sales.brandPage.brief");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [missing, setMissing] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const drafting = status === "AGENT_DANG_SOAN";
  const canRevise = canReviseDraft(status) && !!view.request;

  const missingText = (codes: readonly string[]) => t("conThieu", { fields: codes.map((c) => tb(`field.${c}`)).join(", ") });

  const run = async <T,>(key: string, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(key);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongThucHienDuoc")));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const clickStart = () => {
    setError(null);
    if (dirty) {
      setMissing(null);
      setError(t("luuTruoc"));
      return;
    }
    if (briefMissing.length > 0) {
      setMissing([...briefMissing]);
      return;
    }
    setMissing(null);
    setDialog({ kind: "start" });
  };

  const clickRevise = () => {
    setError(dirty ? t("luuTruoc") : null);
    if (!dirty) setDialog({ kind: "revise" });
  };

  const refresh = () =>
    void run("refresh", async () => {
      onChange(await getProposalDraft(view.brand.id));
    });

  const score = (file: ProposalDraftFileView, value: DraftScore) => {
    if (file.score?.value === value) return;
    void run(`score-${file.id}`, async () => {
      onChange(await scoreProposalDraftFile(view.brand.id, file.id, value));
    });
  };

  return (
    <SectionCard
      id="brief-draft"
      title={t("tieuDe")}
      subtitle={t("goiY")}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {drafting && (
            <button type="button" className={BTN_OUTLINE} disabled={!!busy} onClick={refresh} data-draft-refresh>
              <RefreshCw size={14} className={cn(busy === "refresh" && "animate-spin")} aria-hidden />
              {t("lamMoi")}
            </button>
          )}
          <button type="button" className={BTN_OUTLINE} disabled={!canRevise || !!busy} onClick={clickRevise} data-draft-revise>
            {t("yeuCauSua")}
          </button>
          <button type="button" className={BTN_SOLID} disabled={drafting || !!busy} onClick={clickStart} data-draft-start>
            {t("soan")}
          </button>
        </div>
      }
    >
      <div className="min-w-0 space-y-3" data-brief-draft data-status={status}>
        {drafting && (
          <p className="flex items-center gap-2 text-[13px] font-medium text-os-ink" data-draft-drafting>
            <LoaderCircle size={14} className="animate-spin" aria-hidden />
            {tb("status.AGENT_DANG_SOAN")}
          </p>
        )}
        {view.request && (
          <div className="min-w-0 text-[12px] text-os-muted" data-draft-request>
            <p>{t("lanSoan", { round: view.request.round, name: view.request.created_by ?? "—", time: formatVnDateTime(view.request.created_at) })}</p>
            {view.request.revision_note && <p className="mt-0.5 break-words">{t("ghiChuSuaGanNhat", { note: view.request.revision_note })}</p>}
          </div>
        )}
        {missing && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-900" role="alert" data-draft-missing>
            {missingText(missing)}
          </p>
        )}
        {error && (
          <p className="text-[12px] text-os-danger" role="alert" data-draft-error>
            {error}
          </p>
        )}
        {view.files.length === 0 ? (
          <p className="text-[13px] text-os-muted" data-draft-empty>
            {drafting ? t("dangChoDraft") : t("chuaCoDraft")}
          </p>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-[12px]" data-draft-table>
              <thead>
                <tr className="border-b border-os-line text-os-muted">
                  <th className="px-2 py-1.5 font-medium">{t("cot.loai")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("cot.ten")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("cot.kiemGia")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("cot.chamDiem")}</th>
                  <th className="px-2 py-1.5 font-medium">{t("cot.baoGia")}</th>
                </tr>
              </thead>
              <tbody>
                {view.files.map((f) => {
                  const quotation = f.kind === "QUOTATION";
                  return (
                    <tr key={f.id} className="border-b border-os-line align-top last:border-0" data-draft-file={f.kind}>
                      <td className="whitespace-nowrap px-2 py-2 font-medium text-os-ink">{t(`kind.${f.kind}`)}</td>
                      <td className="min-w-[180px] px-2 py-2">
                        <a href={f.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 break-words font-medium text-os-accent hover:underline">
                          <span className="min-w-0">{f.title}</span>
                          <ExternalLink size={12} className="mt-0.5 shrink-0" aria-hidden />
                        </a>
                      </td>
                      <td className="min-w-[180px] px-2 py-2" data-draft-price-check>
                        {!quotation ? (
                          <span className="text-os-muted">—</span>
                        ) : f.price_check_note ? (
                          <span className="break-words text-slate-700">{f.price_check_note}</span>
                        ) : (
                          <span className="text-amber-700">{t("chuaCoDongKiemGia")}</span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <div role="radiogroup" aria-label={t("chamDiemFile", { name: f.title })} className="flex flex-wrap gap-1" data-draft-score={f.score?.value ?? ""}>
                          {DRAFT_SCORES.map((s) => {
                            const active = f.score?.value === s;
                            return (
                              <button
                                key={s}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                disabled={!!busy}
                                onClick={() => score(f, s)}
                                className={cn(
                                  "rounded-md border px-2 py-1 text-[12px] transition-colors disabled:opacity-60",
                                  active ? (s === "WRONG" ? "border-os-danger bg-red-50 font-semibold text-os-danger" : "border-os-accent bg-os-soft font-semibold text-os-ink") : "border-os-line text-slate-700 hover:bg-os-soft",
                                )}
                                data-score-option={s}
                              >
                                {t(`score.${s}`)}
                              </button>
                            );
                          })}
                        </div>
                        {f.score && <p className="mt-1 text-[11px] text-os-muted">{t("chamBoi", { name: f.score.scored_by ?? "—", time: formatVnDateTime(f.score.scored_at) })}</p>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2" data-draft-quote>
                        {!quotation ? (
                          <span className="text-os-muted">—</span>
                        ) : f.quote ? (
                          <Link href={view.quotes_href} className="font-medium text-os-accent hover:underline">
                            {t("daTaoPhienBan", { version: f.quote.version })}
                          </Link>
                        ) : (
                          <button type="button" className={BTN_OUTLINE} disabled={!!busy} onClick={() => setDialog({ kind: "to-quote", file: f })} data-draft-to-quote>
                            {t("duaVaoBaoGia")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {dialog?.kind === "start" && (
        <StartDialog
          brandId={view.brand.id}
          onClose={() => setDialog(null)}
          onMissing={(codes) => {
            setMissing(codes);
            setDialog(null);
          }}
          onDone={(next) => {
            onChange(next);
            setDialog(null);
            toast.success(t("daGuiSoan"));
          }}
        />
      )}
      {dialog?.kind === "revise" && (
        <ReviseDialog
          brandId={view.brand.id}
          onClose={() => setDialog(null)}
          onMissing={(codes) => {
            setMissing(codes);
            setDialog(null);
          }}
          onDone={(next) => {
            onChange(next);
            setDialog(null);
            toast.success(t("daGuiYeuCauSua"));
          }}
        />
      )}
      {dialog?.kind === "to-quote" && (
        <ToQuoteDialog
          brandId={view.brand.id}
          brandName={view.brand.name}
          version={view.next_quote_version}
          file={dialog.file}
          onClose={() => setDialog(null)}
          onDone={(next, version) => {
            onChange(next);
            setDialog(null);
            toast.success(t("daTaoPhienBan", { version }));
          }}
        />
      )}
    </SectionCard>
  );
}

function DialogError({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-[13px] text-red-700">
      {error}
    </p>
  );
}

function StartDialog({
  brandId,
  onClose,
  onMissing,
  onDone,
}: {
  brandId: string;
  onClose: () => void;
  onMissing: (codes: string[]) => void;
  onDone: (next: ProposalDraftView) => void;
}) {
  const t = useTranslations("components.sales.brandPage.brief.draft");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await startProposalDraft(brandId);
      if (r.ok) onDone(r.draft);
      else onMissing(r.missing);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongThucHienDuoc")));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogShell
      title={t("soanTieuDe")}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={saving}>
            {t("huy")}
          </button>
          <button type="button" className={BTN_SOLID} onClick={() => void submit()} disabled={saving} data-draft-start-confirm>
            {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {t("soan")}
          </button>
        </>
      }
    >
      <div className="space-y-3 px-5 py-4 text-[13px] text-slate-700">
        <p>{t("xacNhanSoan")}</p>
        <DialogError error={error} />
      </div>
    </DialogShell>
  );
}

function ReviseDialog({
  brandId,
  onClose,
  onMissing,
  onDone,
}: {
  brandId: string;
  onClose: () => void;
  onMissing: (codes: string[]) => void;
  onDone: (next: ProposalDraftView) => void;
}) {
  const t = useTranslations("components.sales.brandPage.brief.draft");
  const id = useId();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (!note.trim()) {
      setError(t("nhapGhiChu"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const r = await reviseProposalDraft(brandId, note);
      if (r.ok) onDone(r.draft);
      else onMissing(r.missing);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongThucHienDuoc")));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogShell
      title={t("yeuCauSuaTieuDe")}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={saving}>
            {t("huy")}
          </button>
          <button type="button" className={BTN_SOLID} onClick={() => void submit()} disabled={saving || !note.trim()} data-draft-revise-confirm>
            {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {t("guiYeuCauSua")}
          </button>
        </>
      }
    >
      <div className="space-y-2 px-5 py-4">
        <label htmlFor={id} className="block text-[12px] font-medium text-slate-600">
          {t("ghiChu")} <span className="text-os-danger">*</span>
        </label>
        <textarea
          id={id}
          rows={4}
          value={note}
          maxLength={REVISION_NOTE_MAX}
          onChange={(e) => setNote(e.target.value)}
          disabled={saving}
          placeholder={t("ghiChuPlaceholder")}
          className="w-full resize-y rounded-lg border border-os-line bg-os-surface px-2.5 py-2 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20"
          data-draft-note
        />
        <p className="text-[11px] text-os-muted">{t("ghiChuGoiY", { max: REVISION_NOTE_MAX })}</p>
        <DialogError error={error} />
      </div>
    </DialogShell>
  );
}

function ToQuoteDialog({
  brandId,
  brandName,
  version,
  file,
  onClose,
  onDone,
}: {
  brandId: string;
  brandName: string;
  version: number;
  file: ProposalDraftFileView;
  onClose: () => void;
  onDone: (next: ProposalDraftView, version: number) => void;
}) {
  const t = useTranslations("components.sales.brandPage.brief.draft");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await proposalDraftFileToQuote(brandId, file.id);
      onDone(r.draft, r.quote.version);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongThucHienDuoc")));
    } finally {
      setSaving(false);
    }
  };
  return (
    <DialogShell
      title={t("duaVaoBaoGia")}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={saving}>
            {t("huy")}
          </button>
          <button type="button" className={BTN_SOLID} onClick={() => void submit()} disabled={saving} data-draft-to-quote-confirm>
            {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {t("taoPhienBan")}
          </button>
        </>
      }
    >
      <div className="space-y-3 px-5 py-4 text-[13px] text-slate-700">
        <p>{t("xacNhanDuaVaoBaoGia", { version, brand: brandName })}</p>
        <p className="break-words text-[12px] text-os-muted">{file.title}</p>
        <DialogError error={error} />
      </div>
    </DialogShell>
  );
}
