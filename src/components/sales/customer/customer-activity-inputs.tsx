"use client";

// Ô nhập riêng của form tương tác (OGS-65): Người tham gia (nhân viên OS · đầu mối của khách · tên gõ tự do) · Link tài liệu (loại, tên,
// link, cờ "Hạn chế" — link sai báo ngay ở ô) · Follow up (Tạo task chuẩn mới / Gắn task có sẵn bằng mã).

import { useCallback, useEffect, useId, useMemo, useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from "react";
import { LoaderCircle, Search, X } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { FIELD_INPUT, SELECT_WRAP } from "@/components/sales/customer/customer-inputs";
import { FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { CustomerTaskFields, type CustomerTaskDraft, type CustomerTaskProject } from "@/components/sales/customer/customer-task-fields";
import { taskStatusLabel, taskStatusTone } from "@/components/projects/project-ui";
import { searchCustomerLinkableTasks, type LinkableTask } from "@/actions/crm-customer-work";
import { actionErrorMessage } from "@/lib/action-error";
import {
  DOCUMENT_KIND_LABEL,
  DOCUMENT_KINDS,
  DOCUMENT_NAME_MAX,
  DOCUMENT_URL_MAX,
  DOCUMENTS_MAX,
  documentUrlError,
  PARTICIPANT_NAME_MAX,
  PARTICIPANTS_MAX,
  type DocumentKind,
  type ParticipantKind,
} from "@/lib/crm/customer-activity-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// ---------- Người tham gia ----------

export interface ParticipantDraft {
  kind: ParticipantKind;
  id?: string;
  name: string;
}

const participantKey = (p: ParticipantDraft) => (p.kind === "text" ? `text:${p.name.toLocaleLowerCase("vi")}` : `${p.kind}:${p.id}`);

interface Suggestion extends ParticipantDraft {
  hint: string;
  avatarUrl?: string | null;
}

export function ParticipantPicker({
  value,
  onChange,
  members,
  contacts,
  disabled,
}: {
  value: ParticipantDraft[];
  onChange: (next: ParticipantDraft[]) => void;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  /** null = đang tải đầu mối. */
  contacts: { id: string; name: string; title?: string | null }[] | null;
  disabled?: boolean;
}) {
  const tr = useTranslations("components.sales.customer.customerActivityInputs");
  const inputId = useId();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const taken = useMemo(() => new Set(value.map(participantKey)), [value]);
  const full = value.length >= PARTICIPANTS_MAX;

  const suggestions = useMemo<Suggestion[]>(() => {
    const q = query.trim().toLocaleLowerCase("vi");
    const all: Suggestion[] = [
      ...members.map((m) => ({ kind: "user" as const, id: m.id, name: m.name, hint: tr("nhanVien"), avatarUrl: m.avatarUrl })),
      ...(contacts ?? []).map((c) => ({ kind: "contact" as const, id: c.id, name: c.name, hint: c.title ? tr("dauMoi", { title: c.title }) : tr("dauMoiCuaKhach") })),
    ];
    return all.filter((s) => !taken.has(participantKey(s)) && (!q || s.name.toLocaleLowerCase("vi").includes(q))).slice(0, 8);
  }, [query, members, contacts, tr, taken]);
  const freeText = query.trim().replace(/\s+/g, " ").slice(0, PARTICIPANT_NAME_MAX);
  const canAddText = !!freeText && !taken.has(`text:${freeText.toLocaleLowerCase("vi")}`);
  const options: Suggestion[] = [...suggestions, ...(canAddText ? [{ kind: "text" as const, name: freeText, hint: tr("tenNgoaiDanhSach") }] : [])];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const add = (p: ParticipantDraft) => {
    if (full) return;
    onChange([...value, p.kind === "text" ? { kind: "text", name: p.name } : { kind: p.kind, id: p.id, name: p.name }]);
    setQuery("");
    setActive(0);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (options.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if (e.key === "Enter") {
      if (!open || options.length === 0) return;
      e.preventDefault();
      add(options[Math.min(active, options.length - 1)]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Backspace" && !query && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <div className={cn("flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/15", disabled && "bg-slate-50")}>
        {value.map((p) => (
          <span key={participantKey(p)} className="inline-flex max-w-full items-center gap-1 rounded-full border border-slate-200 bg-slate-50 py-0.5 pl-2 pr-1 text-[12px] text-slate-700">
            <span className="truncate">{p.name}</span>
            {p.kind !== "user" && <span className="text-slate-500">· {p.kind === "contact" ? tr("dauMoi2") : tr("ngoai")}</span>}
            <button
              type="button"
              onClick={() => onChange(value.filter((x) => participantKey(x) !== participantKey(p)))}
              disabled={disabled}
              aria-label={tr("bo", { name: p.name })}
              className={`flex h-4 w-4 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800 ${FOCUS_RING}`}
            >
              <X size={11} aria-hidden />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          disabled={disabled || full}
          placeholder={full ? tr("toiDaNguoi", { PARTICIPANTS_MAX }) : value.length ? tr("themNguoi") : tr("goTenNhanVienDau")}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={tr("themNguoiThamGia")}
          autoComplete="off"
          className="h-7 min-w-[140px] flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-500"
        />
      </div>
      {open && !full && (
        <ul id={listId} role="listbox" aria-label={tr("goiYNguoiThamGia")} className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg shadow-slate-900/10">
          {contacts === null && <li className="px-2 py-1.5 text-[12px] text-slate-500">{tr("dangTaiDauMoi")}</li>}
          {options.length === 0 ? (
            <li className="px-2 py-2 text-[12px] text-slate-500">{query.trim() ? tr("khongCoAiKhop") : tr("goDeTimHoacNhap")}</li>
          ) : (
            options.map((o, i) => (
              <li key={participantKey(o)} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => add(o)}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-slate-700", i === active && "bg-slate-100")}
                >
                  {o.kind === "text" ? (
                    <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-slate-100 text-[13px] text-slate-500">+</span>
                  ) : (
                    <Avatar name={o.name} avatarUrl={o.avatarUrl} size={22} />
                  )}
                  <span className="min-w-0 flex-1 truncate">{o.kind === "text" ? tr("them", { name: o.name }) : o.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-500">{o.hint}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

// ---------- Link tài liệu ----------

export interface DocumentDraft {
  key: string;
  kind: DocumentKind;
  name: string;
  url: string;
  restricted: boolean;
}

let docSeq = 0;
export const newDocumentDraft = (partial: Partial<Omit<DocumentDraft, "key">> = {}): DocumentDraft => ({
  key: `doc-${++docSeq}`,
  kind: "OTHER",
  name: "",
  url: "",
  restricted: false,
  ...partial,
});

/** Dòng bỏ trống cả tên lẫn link = bỏ qua khi lưu. */
export const isBlankDocument = (d: DocumentDraft) => !d.name.trim() && !d.url.trim();

/** Lỗi của ô link: link đã gõ mà sai → báo ngay; trống → chỉ báo sau khi bấm Lưu (`submitted`). */
export function documentFieldError(d: DocumentDraft, submitted: boolean): string | null {
  if (isBlankDocument(d)) return null;
  const err = documentUrlError(d.url);
  if (!err) return null;
  return d.url.trim() || submitted ? err : null;
}

const KIND_OPTIONS = DOCUMENT_KINDS.map((k) => ({ value: k, label: DOCUMENT_KIND_LABEL[k] }));

export function DocumentsEditor({
  value,
  onChange,
  submitted,
  disabled,
}: {
  value: DocumentDraft[];
  onChange: Dispatch<SetStateAction<DocumentDraft[]>>;
  submitted: boolean;
  disabled?: boolean;
}) {
  const tlDocumentKind = useTranslations("common.documentKind");
  const tr = useTranslations("components.sales.customer.customerActivityInputs");
  const baseId = useId();
  const patch = (key: string, p: Partial<DocumentDraft>) => onChange((list) => list.map((d) => (d.key === key ? { ...d, ...p } : d)));
  return (
    <div className="space-y-2">
      {value.map((d, i) => {
        const err = documentFieldError(d, submitted);
        const urlId = `${baseId}-url-${d.key}`;
        const errId = `${urlId}-err`;
        return (
          <div key={d.key} className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5">
            <div className="grid gap-2 @lg:grid-cols-[130px_minmax(0,1fr)_minmax(0,1.4fr)]">
              <div className={SELECT_WRAP}>
                <CustomSelect value={d.kind} onChange={(v) => patch(d.key, { kind: v as DocumentKind })} options={KIND_OPTIONS.map((o) => ({ ...o, label: tlDocumentKind(o.value) }))} aria-label={tr("loaiTaiLieu", { value: i + 1 })} disabled={disabled} />
              </div>
              <input
                value={d.name}
                onChange={(e) => patch(d.key, { name: e.target.value })}
                maxLength={DOCUMENT_NAME_MAX}
                placeholder={tr("tenVdBaoGiaV2")}
                aria-label={tr("tenTaiLieu", { value: i + 1 })}
                className={FIELD_INPUT}
                disabled={disabled}
              />
              <div className="min-w-0">
                <input
                  id={urlId}
                  value={d.url}
                  onChange={(e) => patch(d.key, { url: e.target.value })}
                  maxLength={DOCUMENT_URL_MAX + 10}
                  inputMode="url"
                  placeholder={tr("https")}
                  aria-label={tr("linkTaiLieu", { value: i + 1 })}
                  aria-invalid={!!err}
                  aria-describedby={err ? errId : undefined}
                  className={cn(FIELD_INPUT, err && "border-red-400 focus:border-red-500 focus:ring-red-500/15")}
                  disabled={disabled}
                />
              </div>
            </div>
            {err && (
              <p id={errId} role="alert" className="mt-1 text-[12px] text-red-700">
                {err}
              </p>
            )}
            <div className="mt-2 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-700">
                <input
                  type="checkbox"
                  checked={d.restricted}
                  onChange={(e) => patch(d.key, { restricted: e.target.checked })}
                  disabled={disabled}
                  className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
                />
                {tr("hanChe")}
                <span className="text-slate-500">{tr("chiNguoiNhapNguoiTham")}</span>
              </label>
              <button
                type="button"
                onClick={() => onChange((list) => list.filter((x) => x.key !== d.key))}
                disabled={disabled}
                className={`rounded px-1.5 text-[12px] font-medium text-slate-500 hover:text-red-600 ${FOCUS_RING}`}
              >
                {tr("bo2")}
              </button>
            </div>
          </div>
        );
      })}
      {value.length < DOCUMENTS_MAX && (
        <button
          type="button"
          onClick={() => onChange((list) => [...list, newDocumentDraft()])}
          disabled={disabled}
          className="inline-flex items-center gap-1.5 rounded-md px-1 text-[12px] font-semibold text-blue-700 hover:text-blue-800 hover:underline"
        >
          <span aria-hidden>+</span> {tr("themLinkTaiLieu")}
        </button>
      )}
    </div>
  );
}

// ---------- Follow up ----------

export type FollowUpMode = "none" | "create" | "link";

export interface PickedTask {
  id: string;
  code: string;
  title: string;
}

const FOLLOW_UP_MODES = (tr: Translate): { key: FollowUpMode; label: string }[] => ([
  { key: "none", label: tr("khong") },
  { key: "create", label: tr("taoTaskMoi") },
  { key: "link", label: tr("ganTaskCoSan") },
]);

const SEARCH_DEBOUNCE_MS = 300;

export function FollowUpTaskSection({
  spaceId,
  customerId,
  mode,
  onMode,
  task,
  setTask,
  picked,
  onPick,
  projects,
  disabled,
}: {
  spaceId: string;
  customerId: string;
  mode: FollowUpMode;
  onMode: (mode: FollowUpMode) => void;
  task: CustomerTaskDraft;
  setTask: Dispatch<SetStateAction<CustomerTaskDraft>>;
  picked: PickedTask | null;
  onPick: (task: PickedTask | null) => void;
  /** Dự án đã gắn khách — null = đang tải. */
  projects: readonly CustomerTaskProject[] | null;
  disabled?: boolean;
}) {
  const tr = useTranslations("components.sales.customer.customerActivityInputs");
  const labelId = useId();
  return (
    <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
      <legend id={labelId} className="px-1 text-[12px] font-medium text-slate-600">
        {tr("followUpViecCanLam")}
      </legend>
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
        {FOLLOW_UP_MODES(tr).map((m) => (
          <button
            key={m.key}
            type="button"
            role="radio"
            aria-checked={mode === m.key}
            onClick={() => onMode(m.key)}
            disabled={disabled}
            className={cn(
              "h-8 rounded-full border px-3 text-[12px] font-medium transition-colors",
              FOCUS_RING,
              mode === m.key ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "create" && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <CustomerTaskFields spaceId={spaceId} customerId={customerId} projects={projects} draft={task} setDraft={setTask} disabled={disabled} required={{ assignee: true, deadline: true }} />
          <p className="mt-3 text-[12px] text-slate-500">{tr("taskHienOTabDu")}</p>
        </div>
      )}
      {mode === "link" && (
        <div className="mt-3">
          {picked ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-semibold text-blue-700">{picked.code}</span> {picked.title}
              </span>
              <button type="button" onClick={() => onPick(null)} disabled={disabled} className={`shrink-0 rounded px-1.5 text-[12px] font-medium text-slate-600 hover:text-blue-700 ${FOCUS_RING}`}>
                {tr("doi")}
              </button>
            </div>
          ) : (
            <TaskSearch spaceId={spaceId} customerId={customerId} onPick={onPick} disabled={disabled} />
          )}
        </div>
      )}
    </fieldset>
  );
}

type SearchState = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; items: LinkableTask[] };

function TaskSearch({ spaceId, customerId, onPick, disabled }: { spaceId: string; customerId: string; onPick: (task: PickedTask) => void; disabled?: boolean }) {
  const tlLibText = useTranslations("common.libText");
  const tWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.sales.customer.customerActivityInputs");
  const [query, setQuery] = useState("");
  const [state, setState] = useState<SearchState>({ status: "idle" });
  const search = useCallback((q: string) => searchCustomerLinkableTasks(spaceId, customerId, q), [spaceId, customerId]);
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setState({ status: "idle" });
      return;
    }
    let alive = true;
    setState({ status: "loading" });
    const timer = setTimeout(() => {
      search(q)
        .then((items) => alive && setState({ status: "ready", items }))
        .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, tr("khongTimDuocThuLai")) }));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, search, tr]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="relative border-b border-slate-100 p-2">
        <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("nhapMaVdOGS55")}
          aria-label={tr("timTaskTheoMaHoac")}
          autoComplete="off"
          disabled={disabled}
          className={cn(FIELD_INPUT, "pl-8")}
        />
      </div>
      {state.status === "idle" ? (
        <p className="px-3 py-3 text-[12px] text-slate-500">{tr("timTrongMoiSpaceBan")}</p>
      ) : state.status === "loading" ? (
        <p className="flex items-center gap-2 px-3 py-3 text-[12px] text-slate-500" role="status">
          <LoaderCircle size={13} className="animate-spin" aria-hidden /> {tr("dangTim")}
        </p>
      ) : state.status === "error" ? (
        <p role="alert" className="px-3 py-3 text-[12px] text-red-700">
          {state.message}
        </p>
      ) : state.items.length === 0 ? (
        <p className="px-3 py-3 text-[12px] font-medium text-slate-600">{tlLibText("LINK_NOT_FOUND")}</p>
      ) : (
        <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto" aria-label={tr("ketQuaTimTask")}>
          {state.items.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-3 py-2 hover:bg-slate-50">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] text-slate-800">
                  <span className="font-semibold text-blue-700">{t.code}</span> {t.title}
                </p>
                <p className="mt-0.5 flex items-center gap-2 text-[12px] text-slate-500">
                  <span className="truncate">{t.spaceName}</span>
                  <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", taskStatusTone(t.status))}>{taskStatusLabel(tWorkStatus, t.status)}</span>
                  {t.linked && <span className="text-emerald-700">{tr("daGanKhach")}</span>}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onPick({ id: t.id, code: t.code, title: t.title })}
                disabled={disabled}
                className={`h-8 shrink-0 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:border-slate-300 ${FOCUS_RING}`}
              >
                {tr("chon")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
