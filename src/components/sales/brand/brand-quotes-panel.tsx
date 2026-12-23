"use client";

import { useCallback, useEffect, useId, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Paperclip, Plus } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { confirmCustomerQuote, getCustomerQuotes, stepCustomerQuote, type CustomerQuotesView } from "@/actions/crm-customer-quotes";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenLoading } from "@/components/screen-state";
import { FileDialog, FilePicker, uploadQuoteFile, type QuoteFileDialogTarget } from "@/components/sales/customer/customer-quotes-block";
import { TASK_INPUT as INPUT, TASK_LABEL as LABEL } from "@/components/sales/customer/customer-task-fields";
import { BTN_OUTLINE } from "@/components/sales/customer/customer-styles";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { BrandLockLine, BrandStepList } from "@/components/sales/brand/brand-steps";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { CONFIRMER_NAME_MAX, type QuoteDto, type QuoteStatusValue, type QuoteStepAction } from "@/lib/quotes/quote-model";
import { QUOTE_APPROVAL_STEPS, canReviseQuote, quoteApprovalDone, quoteTurn } from "@/lib/crm/brand-page-model";

// Tab "Báo giá & xác nhận" của trang Nhãn (OGS-211, Mockup V6.3): thẻ "Các phiên bản báo giá" (Phiên bản · File · Trạng thái) + thẻ
// "Duyệt và gửi bản v{n}" (4 bước, nút theo vai — quoteTurn, dòng chờ khi không đúng lượt, form "Lưu xác nhận của khách" sau khi gửi).
// Dùng lại server action + hộp Tạo / Phiên bản mới của khối Báo giá hồ sơ khách (OGS-176); máy chủ kiểm lại quyền và lượt
// (quote-server.ts). Lưu / bấm xong → tải lại trang để Tổng quan, tab Việc triển khai trước ký, Phụ lục cập nhật theo.

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; view: CustomerQuotesView };
type Brand = CustomerQuotesView["brands"][number];

const TONE: Record<QuoteStatusValue, StatusTone> = {
  DRAFT: "gray",
  PENDING_MANAGER: "yellow",
  PENDING_CEO: "yellow",
  CEO_APPROVED: "blue",
  SENT: "blue",
  CONFIRMED: "green",
  SUPERSEDED: "gray",
};

export function BrandQuotesPanel({ customerId, brandId }: { customerId: string; brandId: string }) {
  const t = useTranslations("components.sales.brandPage.quotes");
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [state, setState] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<QuoteFileDialogTarget | null>(null);

  const load = useCallback(async () => {
    try {
      setState({ status: "ready", view: await getCustomerQuotes(customerId) });
    } catch (err) {
      setState({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) });
    }
  }, [customerId, t]);

  useEffect(() => {
    let alive = true;
    getCustomerQuotes(customerId)
      .then((view) => alive && setState({ status: "ready", view }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [customerId, t]);

  /** Sau mỗi lần ghi: nạp lại báo giá + tải lại phần máy chủ của trang (Tổng quan, tab 5, tab 6). */
  const reload = useCallback(async () => {
    await load();
    startTransition(() => router.refresh());
  }, [load, router]);

  if (state.status === "loading") return <ScreenLoading variant="table" />;
  if (state.status === "error") {
    return (
      <SectionCard title={t("cacPhienBan")}>
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-red-700">
          <span>{state.message}</span>
          <button type="button" className={BTN_OUTLINE} onClick={() => void load()}>
            {t("thuLai")}
          </button>
        </div>
      </SectionCard>
    );
  }
  const { view } = state;
  const brand = view.brands.find((b) => b.id === brandId) ?? null;
  const quotes = brand?.quotes ?? [];
  const latest = quotes[0] ?? null;
  const can = view.can;

  const step = async (quote: QuoteDto, action: QuoteStepAction) => {
    setBusy(true);
    try {
      await stepCustomerQuote(quote.id, action);
      toast.success(t("daCapNhat"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      await reload();
      setBusy(false);
    }
  };

  const columns: OsColumn<QuoteDto>[] = [
    { key: "version", header: t("phienBan"), mobile: "title", cell: (q) => <span className="font-semibold">{t("banSo", { version: q.version })}</span> },
    {
      key: "file",
      header: t("file"),
      cell: (q) => (
        <a href={q.file_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-os-accent-ink underline-offset-2 hover:underline">
          <Paperclip size={12} aria-hidden /> {t("xemFile")}
        </a>
      ),
      mobileCell: () => t("xemFile"),
    },
    {
      key: "status",
      header: t("trangThai"),
      mobile: "status",
      cell: (q) => <StatusChip label={t(`status.${q.status as QuoteStatusValue}`)} tone={TONE[q.status as QuoteStatusValue]} />,
    },
  ];

  const createAction =
    brand && can.create && !brand.archived && quotes.length === 0 ? (
      <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={() => setDialog({ kind: "create", brand })}>
        <Plus size={14} aria-hidden /> {t("taoBaoGia")}
      </button>
    ) : undefined;

  return (
    <div className="min-w-0" data-brand-quotes>
      <SectionCard title={t("cacPhienBan")} action={quotes.length > 0 ? createAction : undefined}>
        {quotes.length === 0 ? (
          <ScreenEmpty title={t("chuaCoBaoGia")} action={createAction} />
        ) : (
          <OsTable columns={columns} rows={quotes} rowKey={(q) => q.id} />
        )}
        <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuChiDoc")}</p>
      </SectionCard>
      {brand && latest && <ApprovalCard brand={brand} quote={latest} quotes={quotes} can={can} busy={busy} onStep={step} onRevise={() => setDialog({ kind: "version", brand, quote: latest })} onSaved={reload} />}
      {dialog && <FileDialog dialog={dialog} onClose={() => setDialog(null)} onDone={reload} />}
    </div>
  );
}

function ApprovalCard({
  brand,
  quote,
  quotes,
  can,
  busy,
  onStep,
  onRevise,
  onSaved,
}: {
  brand: Brand;
  quote: QuoteDto;
  quotes: readonly QuoteDto[];
  can: CustomerQuotesView["can"];
  busy: boolean;
  onStep: (quote: QuoteDto, action: QuoteStepAction) => Promise<void>;
  onRevise: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("components.sales.brandPage.quotes");
  const status = quote.status as QuoteStatusValue;
  const done = quoteApprovalDone(status);
  const firstOpen = QUOTE_APPROVAL_STEPS.find((s) => !done[s]);
  const stepLabel = { mgr: t("buocMgr"), ceo: t("buocCeo"), send: t("buocGui"), confirm: t("buocXacNhan") } as const;
  const steps = QUOTE_APPROVAL_STEPS.map((key) => ({
    key,
    label: stepLabel[key],
    done: done[key],
    current: firstOpen === key,
    stateLabel: done[key] ? t("daXong") : firstOpen === key ? t("dangCho") : t("chuaMo"),
  }));
  const turn = quoteTurn(status, can);
  const v = quote.version;
  const actionLabel: Record<QuoteStepAction, string> = {
    submit: t("nutNop"),
    "mgr-approve": t("nutMgr"),
    "ceo-approve": t("nutCeo", { version: v }),
    send: t("nutGui", { version: v }),
  };
  const c = quote.confirmation;
  return (
    <SectionCard title={t("duyetVaGui", { version: v })}>
      <div className="space-y-4">
        <BrandStepList steps={steps} ariaLabel={t("duyetVaGui", { version: v })} direction="horizontal" />
        <div className="flex flex-wrap items-center gap-2">
          {turn.kind === "action" && (
            <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={() => void onStep(quote, turn.action)} data-quote-action={turn.action}>
              {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
              {actionLabel[turn.action]}
            </button>
          )}
          {turn.kind === "wait" && (
            <p className="text-[13px] text-os-muted" role="status">
              {t(`cho.${turn.for}`)}
            </p>
          )}
          {canReviseQuote(status) && can["new-version"] && (
            <button type="button" className={BTN_OUTLINE} disabled={busy} onClick={onRevise}>
              {t("nutSua", { version: v + 1 })}
            </button>
          )}
        </div>
        {c && (
          <p className="text-[13px] text-os-accent-ink">
            {t("daXacNhan", { version: c.confirmed_version, name: c.confirmer_name, date: formatVnDate(c.confirmed_at) })}
            {c.evidence_url && (
              <>
                {" · "}
                <a href={c.evidence_url} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
                  {t("xemBangChung")}
                </a>
              </>
            )}
          </p>
        )}
        {turn.kind === "confirm-form" && <ConfirmForm brand={brand} quote={quote} quotes={quotes} onSaved={onSaved} />}
        <BrandLockLine tone={c ? "muted" : "warning"}>{t("cua1")}</BrandLockLine>
      </div>
    </SectionCard>
  );
}

/** Form "Lưu xác nhận của khách" (chỉ hiện với Commercial Manager / CEO khi bản mới nhất Đã gửi khách). */
function ConfirmForm({ brand, quote, quotes, onSaved }: { brand: Brand; quote: QuoteDto; quotes: readonly QuoteDto[]; onSaved: () => Promise<void> }) {
  const t = useTranslations("components.sales.brandPage.quotes");
  const id = useId();
  const [version, setVersion] = useState(String(quote.version));
  const [date, setDate] = useState(() => vnToday());
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const versionOptions = quotes.map((q) => ({ value: String(q.version), label: t("banSo", { version: q.version }) }));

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
      await onSaved();
    } catch (err) {
      setError(actionErrorMessage(err, err instanceof Error && err.message ? err.message : t("chuaLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-3 rounded-lg border border-os-line p-3 sm:p-4" aria-labelledby={`${id}-title`} data-quote-confirm-form>
      <h3 id={`${id}-title`} className="text-[14px] font-semibold text-os-ink">
        {t("luuXacNhanTieuDe")}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={`${id}-version-label`} className={LABEL}>
            {t("phienBanKhachXacNhan")}
          </span>
          <CustomSelect value={version} onChange={setVersion} options={versionOptions} disabled={saving} fullWidth aria-labelledby={`${id}-version-label`} />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-date`} className={LABEL}>
            {t("ngayXacNhan")}
          </label>
          <input id={`${id}-date`} type="date" value={date} max={vnToday()} onChange={(e) => setDate(e.target.value)} disabled={saving} className={INPUT} required />
        </div>
      </div>
      <div className="min-w-0">
        <label htmlFor={`${id}-name`} className={LABEL}>
          {t("nguoiXacNhan")}
        </label>
        <input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={CONFIRMER_NAME_MAX} disabled={saving} className={INPUT} autoComplete="off" />
      </div>
      <FilePicker id={`${id}-ev`} label={t("bangChung")} file={file} link={link} onFile={setFile} onLink={setLink} disabled={saving} />
      {error && (
        <p role="alert" className="break-words text-[13px] text-red-700" data-quote-confirm-error>
          {error}
        </p>
      )}
      <button type="submit" className={OS_ACTION_CLASS} disabled={saving}>
        {saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
        {t("luuXacNhan")}
      </button>
    </form>
  );
}
