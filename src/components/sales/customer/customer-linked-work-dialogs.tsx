"use client";

// 3 hộp thoại của tab "Dự án & Việc" (OGS-61): Gắn dự án có sẵn · Gắn task có sẵn (tìm theo mã TASK-0042, mã cũ OGS-55 hoặc tiêu đề) · Tạo task
// (điền sẵn khách; nơi lưu cố định là space Clients của khách, loại Task — OGS-150; nhập Tên, Người làm, Hạn ngày giờ GMT+7, Nội dung;
// mục "Thêm thông tin" giống hộp Tạo nhanh — trạng thái, ưu tiên, phối hợp, người duyệt, link, nhắc việc — OGS-35).
// Hộp thoại createPortal ra document.body, Esc / nút X đóng (không đóng khi đang lưu).

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { BTN_OUTLINE, BTN_SOLID, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import {
  CustomerTaskFields,
  customerTaskDraftIssue,
  customerTaskDraftToInput,
  emptyCustomerTaskDraft,
  TASK_INPUT as INPUT,
  type CustomerTaskDraft,
  type CustomerTaskProject,
} from "@/components/sales/customer/customer-task-fields";
import { taskStatusLabel, taskStatusTone } from "@/components/projects/project-ui";
import type { BrandPickerHandle } from "@/components/quick-create/brand-picker";
import { revealField } from "@/components/quick-create/reveal-field";
import {
  createCustomerTask,
  linkCustomerProject,
  linkCustomerTask,
  searchCustomerLinkableProjects,
  searchCustomerLinkableTasks,
  type LinkableProject,
  type LinkableTask,
} from "@/actions/crm-customer-work";
import { actionErrorMessage } from "@/lib/action-error";
import { brandRuns, createPerBrand, summarizeBrandOutcomes, withBrandId, type BrandRun } from "@/lib/quick-create/multi-brand-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

const SEARCH_DEBOUNCE_MS = 300;

// ---------- Khung hộp thoại ----------

export function DialogShell({
  title,
  onClose,
  busy = false,
  wide = false,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    // Esc của ô chọn đang mở (CustomSelect gọi preventDefault) chỉ đóng ô chọn.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || busy) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-3 py-4 sm:px-4 sm:py-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        className={cn("flex max-h-full w-full flex-col rounded-xl border border-slate-200 bg-white shadow-2xl", wide ? "max-w-2xl" : "max-w-xl")}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={tr("dong")}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        {children}
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Tìm + gắn (dùng chung cho dự án / task) ----------

type SearchState<T> = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; items: T[] };

function useDebouncedSearch<T>(query: string, search: (q: string) => Promise<T[]>, allowEmpty: boolean): [SearchState<T>, (fn: (items: T[]) => T[]) => void] {
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  const [state, setState] = useState<SearchState<T>>(allowEmpty ? { status: "loading" } : { status: "idle" });
  useEffect(() => {
    const q = query.trim();
    if (!q && !allowEmpty) {
      setState({ status: "idle" });
      return;
    }
    let alive = true;
    setState({ status: "loading" });
    const timer = setTimeout(() => {
      search(q)
        .then((items) => alive && setState({ status: "ready", items }))
        .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, tr("khongTimDuocThuLai")) }));
    }, q ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, search, allowEmpty, tr]);
  const update = useCallback((fn: (items: T[]) => T[]) => setState((s) => (s.status === "ready" ? { status: "ready", items: fn(s.items) } : s)), []);
  return [state, update];
}

function ResultList<T extends { id: string; linked: boolean }>({
  state,
  hint,
  pendingId,
  onLink,
  render,
}: {
  state: SearchState<T>;
  hint: string;
  pendingId: string | null;
  onLink: (item: T) => void;
  render: (item: T) => ReactNode;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  if (state.status === "idle") return <p className="px-5 py-6 text-[13px] text-slate-500">{hint}</p>;
  if (state.status === "loading")
    return (
      <p className="flex items-center gap-2 px-5 py-6 text-[13px] text-slate-500" role="status">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTim")}
      </p>
    );
  if (state.status === "error")
    return (
      <p role="alert" className="px-5 py-6 text-[13px] text-red-700">
        {state.message}
      </p>
    );
  if (state.items.length === 0) return <p className="px-5 py-6 text-[13px] font-medium text-slate-600">{tlLibText("LINK_NOT_FOUND")}</p>;
  return (
    <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-2 py-1" aria-label={tr("ketQuaTim")}>
      {state.items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 rounded-md px-3 py-2.5 hover:bg-slate-50">
          <div className="min-w-0 flex-1">{render(item)}</div>
          {item.linked ? (
            <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-[12px] font-semibold text-emerald-700">{tlLibText("ALREADY_LINKED")}</span>
          ) : (
            <button type="button" onClick={() => onLink(item)} disabled={pendingId !== null} className={cn(BTN_OUTLINE, "h-8 shrink-0")}>
              {pendingId === item.id && <LoaderCircle size={13} className="animate-spin" aria-hidden />}
              {tr("gan")}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="border-b border-slate-100 px-5 py-3">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoFocus
          autoComplete="off"
          className={cn(INPUT, "pl-9")}
        />
      </div>
    </div>
  );
}

interface LinkDialogProps {
  spaceId: string;
  customerId: string;
  onClose: () => void;
  /** Gắn xong 1 mục (để tải lại tab). */
  onLinked: () => void;
}

export function LinkTaskDialog({ spaceId, customerId, onClose, onLinked }: LinkDialogProps) {
  const tWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const search = useCallback((q: string) => searchCustomerLinkableTasks(spaceId, customerId, q), [spaceId, customerId]);
  const [state, update] = useDebouncedSearch<LinkableTask>(query, search, false);

  const link = async (item: LinkableTask) => {
    setPendingId(item.id);
    try {
      const res = await linkCustomerTask(spaceId, customerId, item.id);
      if (res.status === "already") toast.info(`${item.code || item.title}: ${res.message}`);
      else toast.success(tr("daGan", { value: item.code || item.title }));
      update((items) => items.map((x) => (x.id === item.id ? { ...x, linked: true } : x)));
      onLinked();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("chuaGanDuocTaskThu")));
    } finally {
      setPendingId(null);
    }
  };

  return (
    <DialogShell title={tr("ganTaskCoSan")} onClose={onClose} busy={pendingId !== null} footer={<button type="button" onClick={onClose} className={BTN_OUTLINE}>{tr("xong")}</button>}>
      <SearchBox value={query} onChange={setQuery} placeholder={tr("nhapMaVdTASK0042")} label={tr("timTaskTheoMaHoac")} />
      <div className="flex min-h-[200px] flex-col">
        <ResultList
          state={state}
          hint={tr("timTrongMoiSpaceBan")}
          pendingId={pendingId}
          onLink={link}
          render={(t) => (
            <>
              <p className="truncate text-[13px] text-slate-800">
                <span className="font-semibold text-blue-700">
                  {t.code}
                </span>{" "}
                {t.title}
              </p>
              <p className="mt-0.5 flex items-center gap-2 text-[12px] text-slate-500">
                <span className="truncate">{t.spaceName}</span>
                <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", taskStatusTone(t.status))}>{taskStatusLabel(tWorkStatus, t.status)}</span>
              </p>
            </>
          )}
        />
      </div>
    </DialogShell>
  );
}

export function LinkProjectDialog({ spaceId, customerId, onClose, onLinked }: LinkDialogProps) {
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const search = useCallback((q: string) => searchCustomerLinkableProjects(spaceId, customerId, q), [spaceId, customerId]);
  const [state, update] = useDebouncedSearch<LinkableProject>(query, search, true);

  const link = async (item: LinkableProject) => {
    setPendingId(item.id);
    try {
      const res = await linkCustomerProject(spaceId, customerId, item.id);
      if (res.status === "already") toast.info(`${item.name}: ${res.message}`);
      else toast.success(tr("daGanDuAn", { name: item.name }));
      update((items) => items.map((x) => (x.id === item.id ? { ...x, linked: true } : x)));
      onLinked();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("chuaGanDuocDuAn")));
    } finally {
      setPendingId(null);
    }
  };

  return (
    <DialogShell title={tr("ganDuAnCoSan")} onClose={onClose} busy={pendingId !== null} footer={<button type="button" onClick={onClose} className={BTN_OUTLINE}>{tr("xong")}</button>}>
      <SearchBox value={query} onChange={setQuery} placeholder={tr("timTheoTenDuAn")} label={tr("timDuAnTheoTen")} />
      <div className="flex min-h-[200px] flex-col">
        <ResultList
          state={state}
          hint=""
          pendingId={pendingId}
          onLink={link}
          render={(p) => (
            <>
              <p className="truncate text-[13px] font-semibold text-slate-800">{p.name}</p>
              <p className="mt-0.5 truncate text-[12px] text-slate-500">
                {p.spaceName}
                {p.service ? ` · ${p.service}` : ""}
              </p>
            </>
          )}
        />
      </div>
    </DialogShell>
  );
}

// ---------- Tạo task ----------

/** Chỗ cuộn tới khi bấm Tạo thất bại (OGS-327). */
const ERROR_SELECTOR = "[data-customer-task-error]";
const BRAND_SELECTOR = "[data-brand-picker] [data-brand-field]";

export interface CreatedCustomerTask {
  id: string;
  code: string;
  spaceId: string;
  /** OGS-332: tên nhãn của task ("" = không gắn nhãn) — để báo "Đã tạo N việc" kèm nhãn. */
  brandName: string;
}

/**
 * OGS-332: ô Nhãn tick nhiều nhãn — bấm Tạo → mỗi nhãn 1 task (createCustomerTask, các ô khác sao y). Nút Tạo khoá khi đang gửi. Có nhãn
 * lỗi → form không đóng, nêu tên nhãn lỗi và tự bỏ tick các nhãn đã tạo xong (bấm Tạo lại chỉ tạo cho nhãn lỗi). `onCreated(list, done)`:
 * done = false khi còn nhãn lỗi (form vẫn mở — nơi gọi chỉ báo + làm mới, không đóng).
 */
export function CreateCustomerTaskDialog({
  spaceId,
  customerId,
  customerName,
  projects,
  onClose,
  onCreated,
}: {
  spaceId: string;
  customerId: string;
  customerName: string;
  /** Dự án của khách — form chỉ hiện dự án trong Clients (đúng 1 dự án thì chọn sẵn). */
  projects: readonly CustomerTaskProject[];
  onClose: () => void;
  onCreated: (created: CreatedCustomerTask[], done: boolean) => void;
}) {
  const tCustomerTaskFields = useTranslations("components.sales.customer.customerTaskFields");
  const tr = useTranslations("components.sales.customer.customerLinkedWorkDialogs");
  const formId = `${useId()}-form`;
  const [draft, setDraft] = useState<CustomerTaskDraft>(() => emptyCustomerTaskDraft());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // OGS-327: nút Tạo chỉ khoá lúc đang gửi. Bấm Tạo khi form chưa đủ → báo đỏ dưới ô sai + cuộn tới; ô Nhãn còn tên gõ dở chưa Lưu →
  // tự lưu nhãn rồi tạo task; lỗi máy chủ → thông báo đỏ, cuộn tới cho thấy.
  const [submitted, setSubmitted] = useState<{ brandPending: boolean } | null>(null);
  const [reveal, setReveal] = useState<{ selector: string; seq: number } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const brandRef = useRef<BrandPickerHandle>(null);
  const submittingRef = useRef(false);
  // Nhãn gõ dở chưa Lưu coi như đã có (bấm Tạo sẽ tự lưu) → báo ô sai kế tiếp.
  const issueOf = (brandPending: boolean) =>
    customerTaskDraftIssue(tCustomerTaskFields, brandPending && !draft.brandId ? { ...draft, brandId: "pending" } : draft);
  const issue = submitted ? issueOf(submitted.brandPending) : null;

  useEffect(() => {
    if (reveal) revealField(formRef.current, reveal.selector, !reveal.selector.includes("error"));
  }, [reveal]);
  const revealAt = (selector: string) => setReveal((r) => ({ selector, seq: (r?.seq ?? 0) + 1 }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    const pendingBrand = brandRef.current?.pendingName() ?? "";
    setSubmitted({ brandPending: !!pendingBrand });
    const blocking = issueOf(!!pendingBrand);
    if (blocking) {
      // Nơi lưu chưa dùng được → câu lỗi ở ô thông báo đỏ; ô khác → báo dưới ô đó.
      if (blocking.field === "target") {
        setError(blocking.message);
        revealAt(ERROR_SELECTOR);
      } else {
        revealAt(blocking.field === "brand" ? BRAND_SELECTOR : `[data-customer-task-field="${blocking.field}"]`);
      }
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    setError(null);
    let brandIds = draft.brandIds;
    if (pendingBrand) {
      const saved = (await brandRef.current?.savePending()) ?? null;
      if (!saved) {
        // Lưu nhãn lỗi (vd trùng tên) → không tạo task, lỗi đỏ dưới ô Nhãn.
        submittingRef.current = false;
        setSaving(false);
        setSubmitted({ brandPending: false });
        revealAt(BRAND_SELECTOR);
        return;
      }
      // Nhãn vừa lưu được tick luôn → tạo cho cả nhóm.
      brandIds = withBrandId(brandIds, saved);
    }
    const runs = brandRuns(brandIds);
    const nameOf = (brandId: BrandRun) => (brandId ? brandRef.current?.nameOf(brandId) || "" : "");
    const outcomes = await createPerBrand(runs, (brandId) =>
      createCustomerTask(spaceId, customerId, customerTaskDraftToInput({ ...draft, brandId: brandId ?? "" })),
    );
    const { created, failed, remainingBrandIds } = summarizeBrandOutcomes(outcomes);
    const list = created.map((c) => ({ ...c.value, brandName: nameOf(c.brandId) }));
    if (failed.length === 0) {
      onCreated(list, true);
      return;
    }
    if (list.length) onCreated(list, false);
    if (runs.length === 1) {
      setError(actionErrorMessage(failed[0].error, tr("chuaTaoDuocTaskThu")));
    } else {
      // Bỏ tick nhãn đã tạo xong → bấm Tạo lại chỉ tạo cho nhãn lỗi (không sinh trùng).
      setDraft((d) => ({ ...d, brandIds: remainingBrandIds }));
      const lines = failed.map((f) => `• ${nameOf(f.brandId) || tr("khongTenNhan")}: ${actionErrorMessage(f.error, tr("chuaTaoDuocTaskThu"))}`);
      setError([tr("chuaTaoDuocChoNhan", { count: failed.length }), ...lines].join("\n"));
    }
    setSaving(false);
    submittingRef.current = false;
    revealAt(ERROR_SELECTOR);
  };

  return (
    <DialogShell
      title={tr("taoTask")}
      onClose={onClose}
      busy={saving}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={BTN_OUTLINE}>
            {tr("huy")}
          </button>
          <button type="submit" form={formId} disabled={saving} className={cn(BTN_SOLID, "min-w-[88px]")}>
            {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
            {saving ? tr("dangTao") : tr("tao")}
          </button>
        </>
      }
    >
      <form ref={formRef} id={formId} onSubmit={submit} noValidate className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <CustomerTaskFields
          spaceId={spaceId}
          customerId={customerId}
          customerName={customerName}
          projects={projects}
          draft={draft}
          setDraft={setDraft}
          disabled={saving}
          autoFocusTitle
          issue={issue}
          brandRef={brandRef}
          multiBrand
        />
        {error && (
          <p role="alert" data-customer-task-error className="whitespace-pre-line rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
            {error}
          </p>
        )}
      </form>
    </DialogShell>
  );
}
