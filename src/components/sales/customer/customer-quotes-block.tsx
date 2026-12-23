"use client";

// Khối "Báo giá" ở tab Tổng quan của hồ sơ khách (OGS-176), cạnh khối Nhãn: báo giá có phiên bản theo từng Nhãn (phiên bản, trạng thái,
// file, người duyệt / ngày, xác nhận của khách). Nút Tạo / Phiên bản mới / Nộp / Duyệt để trình / Duyệt / Gửi khách / Lưu xác nhận chỉ hiện
// với người có quyền (máy chủ kiểm lại — src/lib/quotes/quote-server.ts). Finance chỉ xem. Hộp thoại dùng DialogShell (createPortal).

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { LoaderCircle, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import {
  confirmCustomerQuote,
  createCustomerQuote,
  createQuoteVersion,
  getCustomerQuotes,
  stepCustomerQuote,
  type CustomerQuotesView,
} from "@/actions/crm-customer-quotes";
import { DialogShell } from "@/components/sales/customer/customer-linked-work-dialogs";
import { TASK_INPUT as INPUT, TASK_LABEL as LABEL } from "@/components/sales/customer/customer-task-fields";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { CONFIRMER_NAME_MAX, type QuoteDto, type QuoteStatusValue, type QuoteStepAction } from "@/lib/quotes/quote-model";
import { cn } from "@/lib/utils";

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; view: CustomerQuotesView };
type Brand = CustomerQuotesView["brands"][number];
type Dialog =
  | { kind: "create"; brand: Brand }
  | { kind: "version"; brand: Brand; quote: QuoteDto }
  | { kind: "confirm"; brand: Brand; quote: QuoteDto };
/** Hộp Tạo báo giá / Phiên bản mới — dùng lại ở tab Báo giá & xác nhận của trang Nhãn (OGS-211). */
export type QuoteFileDialogTarget = Exclude<Dialog, { kind: "confirm" }>;

const STATUS_TONE: Record<QuoteStatusValue, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  PENDING_MANAGER: "bg-amber-50 text-amber-800",
  PENDING_CEO: "bg-amber-50 text-amber-800",
  CEO_APPROVED: "bg-blue-50 text-blue-800",
  SENT: "bg-indigo-50 text-indigo-800",
  CONFIRMED: "bg-emerald-50 text-emerald-800",
  SUPERSEDED: "bg-slate-50 text-slate-500",
};

/** Bước kế tiếp của báo giá (theo trạng thái) — nút chỉ hiện khi người xem có quyền. */
const NEXT_STEP: Partial<Record<QuoteStatusValue, QuoteStepAction>> = {
  DRAFT: "submit",
  PENDING_MANAGER: "mgr-approve",
  PENDING_CEO: "ceo-approve",
  CEO_APPROVED: "send",
};

/** Upload file báo giá / bằng chứng lên kho (route /api/upload-quote) → URL. */
export async function uploadQuoteFile(brandId: string, file: File, fallback: string): Promise<string> {
  const form = new FormData();
  form.append("brandId", brandId);
  form.append("file", file);
  const res = await fetch("/api/upload-quote", { method: "POST", body: form });
  const data = (await res.json().catch(() => null)) as { fileUrl?: string; error?: string } | null;
  if (!res.ok || !data?.fileUrl) throw new Error(data?.error || fallback);
  return data.fileUrl;
}

/**
 * `brandId` (trang Nhãn — OGS-216): chỉ hiện báo giá của Nhãn này. `brandBase` (hồ sơ khách): đường dẫn gốc trang Nhãn
 * (/spaces/<space>/customers/<khách>/brands) → mỗi Nhãn có link "Mở ở trang Nhãn".
 */
export function CustomerQuotesBlock({ customerId, brandId, brandBase }: { customerId: string; brandId?: string; brandBase?: string }) {
  const t = useTranslations("components.sales.customer.customerQuotesBlock");
  const titleId = useId();
  const [state, setState] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const load = useCallback(async () => {
    try {
      const view = await getCustomerQuotes(customerId);
      setState({ status: "ready", view });
    } catch (err) {
      setState({ status: "error", message: actionErrorMessage(err, "") });
    }
  }, [customerId]);

  useEffect(() => {
    let alive = true;
    getCustomerQuotes(customerId)
      .then((view) => alive && setState({ status: "ready", view }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, "") }));
    return () => {
      alive = false;
    };
  }, [customerId]);

  const step = async (quote: QuoteDto, action: QuoteStepAction) => {
    setBusy(quote.id);
    try {
      await stepCustomerQuote(quote.id, action);
      toast.success(t("daCapNhat"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      await load();
      setBusy(null);
    }
  };

  const view = state.status === "ready" ? state.view : null;
  const can = view?.can;
  const brands = view?.brands.filter((b) => (brandId ? b.id === brandId : !b.archived || b.quotes.length > 0)) ?? [];

  return (
    <section className={cn(CARD, "min-w-0 p-4")} aria-labelledby={titleId} data-customer-quotes>
      <h2 id={titleId} className="mb-3 text-[13px] font-semibold text-slate-800">
        {t("baoGia")}
      </h2>
      {state.status === "loading" ? (
        <p className="flex items-center gap-2 text-[13px] text-slate-500" role="status">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("dangTai")}
        </p>
      ) : state.status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-red-700">
          <span>{state.message || t("khongTaiDuoc")}</span>
          <button type="button" className={BTN_OUTLINE} onClick={() => void load()}>
            {t("thuLai")}
          </button>
        </div>
      ) : brands.length === 0 ? (
        <p className="text-[13px] text-slate-500">{brandId ? t("chuaCoBaoGia") : t("chuaCoNhan")}</p>
      ) : (
        <ul className="space-y-4">
          {brands.map((brand) => (
            <li key={brand.id} className="min-w-0">
              <div className="mb-1.5 flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{brand.name}</span>
                {brand.archived && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">{t("nhanDaAn")}</span>}
                {brandBase && (
                  <Link
                    href={`${brandBase}/${brand.id}?tab=quotes`}
                    data-open-brand-page={brand.id}
                    className={cn("shrink-0 whitespace-nowrap text-[12px] font-medium text-blue-700 hover:underline", FOCUS_RING)}
                  >
                    {t("moOTrangNhan")}
                  </Link>
                )}
                {can?.create && !brand.archived && brand.quotes.length === 0 && (
                  <button type="button" className={BTN_OUTLINE} disabled={!!busy} onClick={() => setDialog({ kind: "create", brand })}>
                    {t("taoBaoGia")}
                  </button>
                )}
              </div>
              {brand.quotes.length === 0 ? (
                <p className="text-[12px] text-slate-500">{t("chuaCoBaoGia")}</p>
              ) : (
                <ol className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                  {brand.quotes.map((q, i) => (
                    <QuoteRow
                      key={q.id}
                      quote={q}
                      latest={i === 0}
                      busy={busy === q.id}
                      disabled={!!busy}
                      can={can}
                      onStep={(action) => void step(q, action)}
                      onNewVersion={() => setDialog({ kind: "version", brand, quote: q })}
                      onConfirm={() => setDialog({ kind: "confirm", brand, quote: q })}
                    />
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ul>
      )}
      {dialog && (dialog.kind === "confirm" ? (
        <ConfirmDialog brand={dialog.brand} quote={dialog.quote} onClose={() => setDialog(null)} onDone={load} />
      ) : (
        <FileDialog dialog={dialog} onClose={() => setDialog(null)} onDone={load} />
      ))}
    </section>
  );
}

function QuoteRow({
  quote: q,
  latest,
  busy,
  disabled,
  can,
  onStep,
  onNewVersion,
  onConfirm,
}: {
  quote: QuoteDto;
  latest: boolean;
  busy: boolean;
  disabled: boolean;
  can: CustomerQuotesView["can"] | undefined;
  onStep: (action: QuoteStepAction) => void;
  onNewVersion: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations("components.sales.customer.customerQuotesBlock");
  const status = q.status as QuoteStatusValue;
  const next = NEXT_STEP[status];
  const stepLabel: Record<QuoteStepAction, string> = {
    submit: t("nop"),
    "mgr-approve": t("duyetDeTrinh"),
    "ceo-approve": t("duyet"),
    send: t("guiKhach"),
  };
  const c = q.confirmation;
  return (
    <li id={`quote-${q.id}`} className={cn("px-3 py-2 text-[12px]", !latest && "opacity-70")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-800">{t("banSo", { version: q.version })}</span>
        <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", STATUS_TONE[status])}>{t(`status.${status}`)}</span>
        {q.read_only && status !== "SUPERSEDED" && <span className="text-[11px] text-slate-500">{t("chiDoc")}</span>}
        <a href={q.file_url} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1 text-blue-700 hover:underline", FOCUS_RING)}>
          <Paperclip size={12} aria-hidden /> {t("xemFile")}
        </a>
      </div>
      <p className="mt-1 text-slate-500">
        {[
          q.created_by && t("nguoiTao", { name: q.created_by.name, date: formatVnDate(q.created_at) }),
          q.mgr_approved_by && t("quanLyDuyet", { name: q.mgr_approved_by.name, date: formatVnDate(q.mgr_approved_at) }),
          q.ceo_approved_by && t("ceoDuyet", { name: q.ceo_approved_by.name, date: formatVnDate(q.ceo_approved_at) }),
          q.sent_at && t("daGui", { date: formatVnDate(q.sent_at) }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {c && (
        <p className="mt-1 text-emerald-800">
          {t("khachXacNhan", { version: c.confirmed_version, name: c.confirmer_name, date: formatVnDate(c.confirmed_at) })}
          {c.evidence_url && (
            <>
              {" · "}
              <a href={c.evidence_url} target="_blank" rel="noopener noreferrer" className={cn("hover:underline", FOCUS_RING)}>
                {t("bangChung")}
              </a>
            </>
          )}
        </p>
      )}
      {latest && (
        <div className="mt-2 flex flex-wrap gap-2">
          {next && can?.[next] && (
            <button type="button" className={BTN_SOLID} disabled={disabled} onClick={() => onStep(next)}>
              {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
              {stepLabel[next]}
            </button>
          )}
          {status === "SENT" && can?.confirm && (
            <button type="button" className={BTN_SOLID} disabled={disabled} onClick={onConfirm}>
              {t("luuXacNhan")}
            </button>
          )}
          {status !== "CONFIRMED" && status !== "SUPERSEDED" && can?.["new-version"] && (
            <button type="button" className={BTN_OUTLINE} disabled={disabled} onClick={onNewVersion}>
              {t("phienBanMoi")}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Ô chọn file (tải lên kho) hoặc dán link. */
export function FilePicker({ id, label, file, link, onFile, onLink, disabled, hint }: {
  id: string;
  label: string;
  file: File | null;
  link: string;
  onFile: (f: File | null) => void;
  onLink: (v: string) => void;
  disabled: boolean;
  hint?: string;
}) {
  const t = useTranslations("components.sales.customer.customerQuotesBlock");
  return (
    <div>
      <label htmlFor={`${id}-file`} className={LABEL}>
        {label}
      </label>
      <input
        id={`${id}-file`}
        type="file"
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        className="block w-full text-[13px] text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-[13px]"
      />
      {file && <p className="mt-1 text-[12px] text-slate-500">{file.name}</p>}
      <label htmlFor={`${id}-link`} className="mt-2 block text-[12px] text-slate-600">
        {t("hoacDanLink")}
      </label>
      <input id={`${id}-link`} type="url" value={link} onChange={(e) => onLink(e.target.value)} disabled={disabled || !!file} className={INPUT} placeholder="https://" /* i18n-ignore — mẫu link */ />
      {hint && <p className="mt-1 text-[12px] text-slate-500">{hint}</p>}
    </div>
  );
}

export function FileDialog({ dialog, onClose, onDone }: { dialog: QuoteFileDialogTarget; onClose: () => void; onDone: () => Promise<void> }) {
  const t = useTranslations("components.sales.customer.customerQuotesBlock");
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isVersion = dialog.kind === "version";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file && !link.trim() && !isVersion) {
      setError(t("chonFileHoacLink"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const url = file ? await uploadQuoteFile(dialog.brand.id, file, t("khongTaiDuocFile")) : link.trim();
      if (dialog.kind === "version") await createQuoteVersion(dialog.quote.id, url || null);
      else await createCustomerQuote(dialog.brand.id, url);
      toast.success(t("daLuu"));
      await onDone();
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, err instanceof Error && err.message ? err.message : t("chuaLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  const title = isVersion
    ? t("phienBanMoiCho", { brand: dialog.brand.name, version: dialog.quote.version + 1 })
    : t("taoBaoGiaCho", { brand: dialog.brand.name });
  return (
    <DialogShell
      title={title}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={saving}>
            {t("huy")}
          </button>
          <button type="submit" form={id} className={BTN_SOLID} disabled={saving}>
            {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {t("luu")}
          </button>
        </>
      }
    >
      <form id={id} onSubmit={(e) => void submit(e)} className="space-y-3 overflow-y-auto px-5 py-4">
        <FilePicker
          id={id}
          label={t("fileBaoGia")}
          file={file}
          link={link}
          onFile={setFile}
          onLink={setLink}
          disabled={saving}
          hint={isVersion ? t("boTrongDungFileCu") : undefined}
        />
        {error && (
          <p role="alert" className="text-[13px] text-red-700">
            {error}
          </p>
        )}
      </form>
    </DialogShell>
  );
}

function ConfirmDialog({ brand, quote, onClose, onDone }: { brand: Brand; quote: QuoteDto; onClose: () => void; onDone: () => Promise<void> }) {
  const t = useTranslations("components.sales.customer.customerQuotesBlock");
  const id = useId();
  const [version, setVersion] = useState(String(quote.version));
  const [date, setDate] = useState(() => vnToday());
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError(t("nhapTenNguoiXacNhan"));
    if (!file && !link.trim()) return setError(t("chonFileBangChung"));
    setSaving(true);
    setError(null);
    try {
      const evidenceUrl = file ? await uploadQuoteFile(brand.id, file, t("khongTaiDuocFile")) : link.trim();
      const r = await confirmCustomerQuote(quote.id, { confirmedVersion: Number(version), confirmedAt: date, confirmerName: name, evidenceUrl });
      if (!r.created) toast.info(t("daCoXacNhan"));
      else toast.success(r.appendixTaskCode ? t("daLuuXacNhanCoViec", { code: r.appendixTaskCode }) : t("daLuuXacNhan"));
      if (r.warning) toast.warning(r.warning, { duration: 10_000 });
      await onDone();
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, err instanceof Error && err.message ? err.message : t("chuaLuuDuoc")));
      await onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <DialogShell
      title={t("luuXacNhanCho", { brand: brand.name, version: quote.version })}
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className={BTN_OUTLINE} onClick={onClose} disabled={saving}>
            {t("huy")}
          </button>
          <button type="submit" form={id} className={BTN_SOLID} disabled={saving}>
            {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {t("luuXacNhan")}
          </button>
        </>
      }
    >
      <form id={id} onSubmit={(e) => void submit(e)} className="space-y-3 overflow-y-auto px-5 py-4">
        <p className="rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{t("chiNhanDungPhienBan", { version: quote.version })}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`${id}-version`} className={LABEL}>
              {t("phienBanKhachXacNhan")}
            </label>
            <input id={`${id}-version`} type="number" min={1} step={1} value={version} onChange={(e) => setVersion(e.target.value)} disabled={saving} className={INPUT} required />
          </div>
          <div>
            <label htmlFor={`${id}-date`} className={LABEL}>
              {t("ngayXacNhan")}
            </label>
            <input id={`${id}-date`} type="date" value={date} max={vnToday()} onChange={(e) => setDate(e.target.value)} disabled={saving} className={INPUT} required />
          </div>
        </div>
        <div>
          <label htmlFor={`${id}-name`} className={LABEL}>
            {t("tenNguoiXacNhan")}
          </label>
          <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={CONFIRMER_NAME_MAX} disabled={saving} className={INPUT} autoComplete="off" />
        </div>
        <FilePicker id={`${id}-ev`} label={t("fileBangChung")} file={file} link={link} onFile={setFile} onLink={setLink} disabled={saving} />
        {error && (
          <p role="alert" className="text-[13px] text-red-700">
            {error}
          </p>
        )}
      </form>
    </DialogShell>
  );
}
