"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { toast } from "sonner";
import { ClipboardCheck, ChevronDown, ExternalLink, GitPullRequest, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { useFormat } from "@/components/i18n/use-format";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { approvalsEntryVisible, groupApprovalItems, parseChangeReason, withoutItem, type ApprovalItem } from "@/lib/approvals/approval-model";

// Nút "Chờ tôi duyệt" ở đầu màn Công việc (OGS-179) — chỉ CEO / Quản trị / Manager (server quyết `canApprove`). Số đếm = số dòng của
// GET /api/v1/approvals/mine (0 vẫn hiện, số mờ). Bấm → danh sách xổ ra, chia nhóm Báo giá · Phụ lục · Kế hoạch · Ngân sách · Việc; mỗi
// dòng: tên, người trình, ngày trình, Duyệt, Trả sửa (hộp nhập lý do — bắt buộc), Mở chi tiết. Duyệt / Trả sửa xong → dòng rời danh sách,
// số giảm 1. Lỗi → hiện câu lỗi ở dòng (mục vẫn còn) + tải lại danh sách (mục đã có người khác xử lý sẽ tự biến mất).
// Máy tính: bảng nổi dưới nút; điện thoại: danh sách xổ ngay dưới nút, rộng hết khung.
// OGS-323: thêm dòng "Duyệt mã" (việc Agent AI chờ duyệt PR, người xem là người chịu trách nhiệm duyệt) — mỗi dòng có nhãn loại (Duyệt mã /
// Duyệt kết quả); dòng Duyệt mã: link PR (tab mới, chỉ khi có) + Mở việc, không Duyệt / Trả sửa trên danh sách. Người không phải CEO /
// Quản trị / Manager thấy nút khi có ít nhất 1 dòng (`alwaysShow` = false).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

type ListState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number; items: ApprovalItem[] };

async function callApi<T>(url: string, init: RequestInit | undefined, fallback: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new Error(fallback);
  }
  const json = (await res.json().catch(() => null)) as { data?: T; error?: string } | null;
  if (!res.ok) throw new Error(json?.error || fallback);
  return json?.data as T;
}

const itemPath = (id: string) => `/api/v1/approvals/${encodeURIComponent(id)}`;

/** Danh sách chờ duyệt của người xem + thao tác Duyệt / Trả sửa. `enabled` = false → không gọi API (người không có quyền duyệt). */
export function useMyApprovals(fallbackError: string, enabled = true) {
  const [state, setState] = useState<ListState>({ status: "loading" });
  const requestRef = useRef(0);
  const load = useCallback(
    (quiet = false) => {
      const request = ++requestRef.current;
      if (!quiet) setState({ status: "loading" });
      callApi<{ count: number; items: ApprovalItem[] }>("/api/v1/approvals/mine", undefined, fallbackError)
        .then((data) => {
          if (request === requestRef.current) setState({ status: "ready", count: data.count, items: data.items });
        })
        .catch((err: unknown) => {
          if (request !== requestRef.current) return;
          const message = err instanceof Error ? err.message : fallbackError;
          if (quiet) toast.error(message);
          else setState({ status: "error", message });
        });
    },
    [fallbackError],
  );
  useEffect(() => {
    if (enabled) load();
  }, [load, enabled]);
  /** Bỏ dòng vừa xử lý xong ngay (số giảm 1) rồi tải lại lặng lẽ. */
  const remove = useCallback((id: string) => {
    setState((s) => (s.status === "ready" ? { status: "ready", ...withoutItem(s, id) } : s));
  }, []);
  return { state, load, remove };
}

export type MyApprovalsState = ReturnType<typeof useMyApprovals>;

// ---------- Hộp Trả sửa ----------

function RequestChangesDialog({
  item,
  busy,
  onSubmit,
  onCancel,
}: {
  item: ApprovalItem;
  busy: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("components.approvals.myApprovals");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const titleId = useId();
  const fieldId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: inputRef });
  const parsed = parseChangeReason(reason);
  const invalid = "error" in parsed;
  const showError = touched && invalid;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [busy, onCancel]);

  const submit = () => {
    setTouched(true);
    if ("error" in parsed) {
      inputRef.current?.focus();
      return;
    }
    onSubmit(parsed.value);
  };

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full rounded-t-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:w-[min(92vw,440px)] sm:rounded-xl"
        data-approval-return-dialog
      >
        <h3 id={titleId} className="pr-6 text-[15px] font-semibold text-slate-900">
          {t("traSuaTieuDe", { title: item.title })}
        </h3>
        <label htmlFor={fieldId} className="mt-3 block text-[13px] font-medium text-slate-700">
          {t("lyDo")} <span className="text-red-600">*</span>
        </label>
        <textarea
          ref={inputRef}
          id={fieldId}
          value={reason}
          rows={4}
          maxLength={2000}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder={t("lyDoGoiY")}
          aria-invalid={showError || undefined}
          aria-describedby={showError ? errorId : undefined}
          className={`mt-1.5 w-full resize-y rounded-lg border px-3 py-2 text-[14px] text-slate-900 placeholder:text-slate-400 ${FOCUS_RING} ${
            showError ? "border-red-400" : "border-slate-300"
          }`}
        />
        {showError && (
          <p id={errorId} role="alert" className="mt-1 text-[12px] text-red-600">
            {t("canLyDo")}
          </p>
        )}
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
            {t("huy")}
          </Button>
          <Button size="sm" onClick={submit} disabled={busy || (touched && invalid)} aria-busy={busy || undefined} data-approval-return-submit>
            {busy ? t("dangGui") : t("guiTraSua")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- 1 dòng ----------

function ApprovalRow({
  item,
  busy,
  error,
  onApprove,
  onRequestChanges,
}: {
  item: ApprovalItem;
  busy: "approve" | "changes" | null;
  error: string | null;
  onApprove: () => void;
  onRequestChanges: () => void;
}) {
  const t = useTranslations("components.approvals.myApprovals");
  const fmt = useFormat();
  const submitted = item.submittedAt ? fmt.date(item.submittedAt) : null;
  const who = item.submittedBy?.name ?? null;
  const meta = who && submitted ? t("nguoiTrinhNgay", { name: who, date: submitted }) : who ? t("nguoiTrinh", { name: who }) : submitted ? t("ngayTrinh", { date: submitted }) : null;
  const isCode = item.reviewKind === "code_review";
  return (
    <li className="px-3 py-2.5" data-approval-item={item.id} data-review-kind={item.reviewKind}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="break-words text-[13px] font-semibold leading-snug text-slate-900">
            {item.code && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{item.code}</span>}
            {item.title}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-500">
            <span
              className={`rounded px-1 text-[11px] font-semibold ${isCode ? "bg-violet-50 text-violet-700" : "bg-blue-50 text-blue-700"}`}
              data-review-kind-label
            >
              {isCode ? t("loaiDuyetCode") : t("loaiDuyetKetQua")}
            </span>
            {item.kind === "task" && (
              <span className="rounded bg-slate-100 px-1 text-[11px] font-semibold text-slate-600">{item.level === 1 ? t("capMot") : t("capCeo")}</span>
            )}
            {item.context && <span className="min-w-0 truncate">{item.context}</span>}
            {meta && <span>{meta}</span>}
          </p>
        </div>
        {item.href && (
          <Link
            href={item.href}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}
            aria-label={isCode ? t("moViecAria", { title: item.title }) : t("moChiTietAria", { title: item.title })}
            data-approval-open
          >
            {isCode ? t("moViec") : t("moChiTiet")}
            <ExternalLink size={13} aria-hidden />
          </Link>
        )}
      </div>
      {isCode ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {item.prLinks.map((pr) => (
            <a
              key={pr.url}
              href={pr.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-800 hover:bg-slate-50 sm:min-h-8 ${FOCUS_RING}`}
              aria-label={t("xemPrAria", { title: item.prLinks.length > 1 ? `${item.title} · ${pr.repo}` : item.title })}
              data-approval-pr
            >
              <GitPullRequest size={13} aria-hidden className="text-violet-700" />
              {item.prLinks.length > 1 ? t("xemPrRepo", { repo: pr.repo.split("/").pop() || pr.repo }) : t("xemPr")}
            </a>
          ))}
          <span className="text-[12px] text-slate-500">{t("goiYDuyetCode")}</span>
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={onApprove}
            disabled={busy !== null}
            aria-busy={busy === "approve" || undefined}
            className="min-h-9 sm:min-h-8"
            data-approval-approve
          >
            {busy === "approve" ? t("dangDuyet") : t("duyet")}
          </Button>
          {item.canRequestChanges ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onRequestChanges}
              disabled={busy !== null}
              className="min-h-9 sm:min-h-8"
              data-approval-request-changes
            >
              {t("traSua")}
            </Button>
          ) : (
            <span className="text-[12px] text-slate-500">{t("khongCoTraSua")}</span>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1.5 rounded-md bg-red-50 px-2 py-1 text-[12px] text-red-700">
          {error}
        </p>
      )}
    </li>
  );
}

// ---------- Nút + danh sách ----------

/**
 * Phần thân danh sách chờ duyệt (nhóm + dòng + Duyệt / Trả sửa) — dùng trong bảng của nút và ở chip "Chờ tôi duyệt" của Việc của tôi trên
 * điện thoại (OGS-278). `approvals` = kết quả useMyApprovals của màn cha (số trên chip / nút dùng chung).
 */
export function MyApprovalsBody({ approvals }: { approvals: MyApprovalsState }) {
  const t = useTranslations("components.approvals.myApprovals");
  const fallbackError = t("loiChung");
  const { state, load, remove } = approvals;
  const [busy, setBusy] = useState<{ id: string; action: "approve" | "changes" } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [returning, setReturning] = useState<ApprovalItem | null>(null);

  const fail = (item: ApprovalItem, err: unknown) => {
    const message = err instanceof Error && err.message ? err.message : fallbackError;
    setErrors((e) => ({ ...e, [item.id]: message }));
    toast.error(message);
    // Mục có thể đã được người khác xử lý / đổi trạng thái → tải lại (mục còn chờ thì vẫn ở đó, kèm câu lỗi).
    load(true);
  };

  const done = (item: ApprovalItem, message: string) => {
    setErrors((e) => {
      const rest = { ...e };
      delete rest[item.id];
      return rest;
    });
    remove(item.id);
    toast.success(message);
    load(true);
  };

  const approve = async (item: ApprovalItem) => {
    setBusy({ id: item.id, action: "approve" });
    try {
      await callApi(`${itemPath(item.id)}/approve`, { method: "POST", body: "{}" }, fallbackError);
      done(item, t("daDuyet", { title: item.title }));
    } catch (err) {
      fail(item, err);
    } finally {
      setBusy(null);
    }
  };

  const requestChanges = async (item: ApprovalItem, reason: string) => {
    setBusy({ id: item.id, action: "changes" });
    try {
      await callApi(`${itemPath(item.id)}/request-changes`, { method: "POST", body: JSON.stringify({ reason }) }, fallbackError);
      setReturning(null);
      done(item, t("daTraSua", { title: item.title }));
    } catch (err) {
      setReturning(null);
      fail(item, err);
    } finally {
      setBusy(null);
    }
  };

  const groups = state.status === "ready" ? groupApprovalItems(state.items) : [];

  let body;
  if (state.status === "loading") body = <ScreenLoading variant="list" rows={3} label={t("dangTai")} />;
  else if (state.status === "error") body = <ScreenError title={t("khongTaiDuoc")} message={state.message} onRetry={() => load()} />;
  else if (groups.length === 0) body = <ScreenEmpty title={t("trong")} icon={<ClipboardCheck size={22} />} className="py-8" />;
  else
    body = (
      <div className="space-y-3">
        {groups.map((g) => (
          <section key={g.kind} aria-label={t(`nhom.${g.kind}`)} data-approval-group={g.kind}>
            <h4 className="mb-1 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {t(`nhom.${g.kind}`)}
              <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">{g.items.length}</span>
            </h4>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {g.items.map((item) => (
                <ApprovalRow
                  key={item.id}
                  item={item}
                  busy={busy?.id === item.id ? busy.action : null}
                  error={errors[item.id] ?? null}
                  onApprove={() => approve(item)}
                  onRequestChanges={() => setReturning(item)}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    );

  return (
    <div data-approval-body>
      {body}
      {returning && (
        <RequestChangesDialog
          item={returning}
          busy={busy?.id === returning.id && busy.action === "changes"}
          onSubmit={(reason) => requestChanges(returning, reason)}
          onCancel={() => setReturning(null)}
        />
      )}
    </div>
  );
}

/**
 * `alwaysShow` (mặc định): CEO / Quản trị / Manager — nút luôn hiện (0 vẫn hiện). false: người khác — nút chỉ hiện khi có ít nhất 1 dòng
 * (Duyệt mã của mình) hoặc đang mở bảng (approvalsEntryVisible, OGS-323).
 */
export function MyApprovalsButton({ variant = "desktop", alwaysShow = true }: { variant?: "desktop" | "mobile"; alwaysShow?: boolean }) {
  const t = useTranslations("components.approvals.myApprovals");
  const approvals = useMyApprovals(t("khongTaiDuoc"));
  const { state, load } = approvals;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const mobile = variant === "mobile";

  // Máy tính: bấm ra ngoài / Esc → đóng bảng nổi (hộp Trả sửa đang mở thì để hộp xử lý Esc — hộp là dialog portal ngoài nút).
  useEffect(() => {
    if (!open || mobile) return;
    const inDialog = (target: EventTarget | null) => target instanceof Element && target.closest("[data-approval-return-dialog]") !== null;
    const dialogOpen = () => document.querySelector("[data-approval-return-dialog]") !== null;
    const onDown = (e: MouseEvent) => {
      if (dialogOpen() || inDialog(e.target)) return;
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !dialogOpen() && !e.defaultPrevented) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, mobile]);

  // Mở lại → tải lại lặng lẽ (số + danh sách mới nhất), giữ danh sách đang có trong lúc tải.
  const toggle = () => {
    if (!open && state.status !== "loading") load(true);
    setOpen(!open);
  };

  const count = state.status === "ready" ? state.count : null;
  const visible = approvalsEntryVisible({ canApprove: alwaysShow, count, active: open });

  const badge = (
    <span
      data-approval-count
      className={`inline-flex min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold tabular-nums ${
        count && count > 0 ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-400"
      }`}
    >
      {count ?? "…"}
    </span>
  );

  if (!visible) return null;

  return (
    <div ref={wrapRef} className={mobile ? "w-full" : "relative"} data-my-approvals>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={count === null ? t("nut") : t("nutAria", { count })}
        className={`inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-semibold text-slate-800 shadow-none transition-colors hover:bg-slate-50 ${FOCUS_RING} ${
          mobile ? "h-11 w-full justify-between" : ""
        }`}
      >
        <span className="inline-flex items-center gap-2">
          <ClipboardCheck size={16} aria-hidden className="text-blue-700" />
          {t("nut")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          {badge}
          <ChevronDown size={15} aria-hidden className={`text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <div
          id={panelId}
          className={
            mobile
              ? "mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2"
              : "absolute right-0 top-full z-40 mt-2 max-h-[70vh] w-[min(92vw,460px)] overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 shadow-xl"
          }
          data-approval-panel
        >
          {!mobile && (
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <p className="text-[13px] font-semibold text-slate-900">{t("tieuDe")}</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={t("dong")}
                className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/60 ${FOCUS_RING}`}
              >
                <X size={15} aria-hidden />
              </button>
            </div>
          )}
          <MyApprovalsBody approvals={approvals} />
        </div>
      )}
    </div>
  );
}
