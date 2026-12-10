"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { addComment } from "@/actions/comments";
import { createCustomerActivity } from "@/actions/crm-customer-activities";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { RichTextEditor } from "@/components/rich-text-editor";
import { ActivityForm, draftFrom, draftToInput, type ActivityDraft } from "@/components/sales/customer/customer-activity-form";
import { Field } from "@/components/sales/customer/customer-inputs";
import { FIELD_INPUT, SELECT_WRAP } from "@/components/sales/customer/customer-inputs";
import { addDaysYmd } from "@/components/sales/customer/customer-format";
import { Icon, type IconName } from "@/components/sales/customer/customer-icons";
import { Avatar, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { registerComposer } from "@/components/sales/customer/composer-bus";
import type { ComposerMode } from "@/components/sales/customer/customer-tabs";
import { TODO_TITLE } from "@/components/sales/customer/timeline-meta";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Khung soạn đầu Dòng thời gian (kiểu Bitrix24): Bình luận (soạn rich text, @Tên để nhắc) · Tương tác (OGS-65: họp, gọi,
// email, ghi chú + người tham gia, cam kết, tài liệu, follow up = task chuẩn) · Việc cần làm (hạn, người làm, nội dung).

const MODES = (t: Translate): { key: ComposerMode; label: string; icon: IconName; placeholder: string }[] => ([
  { key: "comment", label: t("binhLuan"), icon: "comment", placeholder: t("vietBinhLuanVeKhach") },
  { key: "activity", label: t("tuongTac"), icon: "phone", placeholder: t("ghiLaiBuoiHopCuoc") },
  { key: "todo", label: t("viecCanLam"), icon: "todo", placeholder: t("henViecCanLamTiep") },
]);

interface TimelineComposerProps {
  /** Loại ghi nhận người xem được dùng (theo quyền: bình luận "comment.create", hoạt động / việc quyền sửa khách này — của mình / của người khác). */
  modes: readonly ComposerMode[];
  spaceId: string;
  customerId: string;
  meId: string;
  today: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  deals: { id: string; label: string }[];
  initialMode?: ComposerMode | null;
  /** `type`: loại tương tác vừa ghi (để giữ bộ lọc đang chọn nếu khớp). */
  onPosted: (kind: ComposerMode, type?: string) => void;
}

const isEmptyHtml = (html: string) => !html || html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim() === "";

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch);

/** Chèn "@Tên " vào cuối đoạn cuối của bình luận. */
function appendMention(html: string, name: string): string {
  const token = `@${escapeHtml(name)}&nbsp;`;
  if (isEmptyHtml(html)) return `<p>${token}</p>`;
  const idx = html.lastIndexOf("</p>");
  return idx >= 0 ? `${html.slice(0, idx)} ${token}${html.slice(idx)}` : `${html} ${token}`;
}

export function TimelineComposer({ modes: allowed, spaceId, customerId, meId, today, members, deals, initialMode, onPosted }: TimelineComposerProps) {
  const t = useTranslations("components.sales.customer.timelineComposer");
  const modes = MODES(t).filter((m) => allowed.includes(m.key));
  const startMode = initialMode && allowed.includes(initialMode) ? initialMode : null;
  const [mode, setMode] = useState<ComposerMode>(startMode ?? modes[0]?.key ?? "comment");
  const [expanded, setExpanded] = useState(!!startMode);
  const [formKey, setFormKey] = useState(0);
  const rootRef = useRef<HTMLElement>(null);

  const allowedKey = allowed.join(",");
  useEffect(
    () =>
      registerComposer((m) => {
        if (!allowedKey.split(",").includes(m)) return;
        setMode(m);
        setExpanded(true);
        rootRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }),
    [allowedKey],
  );
  useEffect(() => {
    if (startMode) rootRef.current?.scrollIntoView({ block: "center" });
  }, [startMode]);

  const current = modes.find((m) => m.key === mode) ?? modes[0];
  const done = (kind: ComposerMode, type?: string) => {
    setExpanded(false);
    setFormKey((k) => k + 1);
    onPosted(kind, type);
  };

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const idx = modes.findIndex((m) => m.key === mode);
    const next = modes[(idx + (e.key === "ArrowRight" ? 1 : modes.length - 1)) % modes.length];
    setMode(next.key);
    document.getElementById(`composer-tab-${next.key}`)?.focus();
  }

  if (!current) return null;
  return (
    <section ref={rootRef} className={`${CARD} scroll-mt-4`} aria-label={t("ghiNhanTuongTacVoi")}>
      <div role="tablist" aria-label={t("loaiGhiNhan")} onKeyDown={onTabKey} className="flex gap-1 overflow-x-auto border-b border-slate-100 px-2 [scrollbar-width:none]">
        {modes.map((m) => {
          const active = m.key === mode;
          return (
            <button
              key={m.key}
              id={`composer-tab-${m.key}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls="composer-panel"
              tabIndex={active ? 0 : -1}
              onClick={() => {
                setMode(m.key);
                setExpanded(true);
              }}
              className={`relative flex h-10 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50 ${
                active ? "text-blue-700" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon name={m.icon} size={14} />
              {m.label}
              <span aria-hidden className={`absolute inset-x-2 bottom-0 h-[2px] rounded-full ${active ? "bg-blue-600" : "bg-transparent"}`} />
            </button>
          );
        })}
      </div>
      <div id="composer-panel" role="tabpanel" aria-labelledby={`composer-tab-${mode}`} className="p-3 sm:p-4">
        {!expanded ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className={`flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-left text-[13px] text-slate-500 transition-colors hover:border-slate-300 hover:bg-white ${FOCUS_RING}`}
          >
            <Icon name={current.icon} size={15} className="shrink-0 text-slate-500" />
            <span className="min-w-0 truncate">{current.placeholder}</span>
          </button>
        ) : mode === "comment" ? (
          <CommentForm key={`c-${formKey}`} customerId={customerId} members={members} onCancel={() => setExpanded(false)} onDone={() => done("comment")} />
        ) : mode === "activity" ? (
          <ActivityComposer key={`a-${formKey}`} spaceId={spaceId} customerId={customerId} meId={meId} members={members} deals={deals} onCancel={() => setExpanded(false)} onDone={(type) => done("activity", type)} />
        ) : (
          <TodoForm key={`t-${formKey}`} customerId={customerId} meId={meId} today={today} members={members} onCancel={() => setExpanded(false)} onDone={() => done("todo")} />
        )}
      </div>
    </section>
  );
}

function CommentForm({ customerId, members, onCancel, onDone }: { customerId: string; members: { id: string; name: string; avatarUrl?: string | null }[]; onCancel: () => void; onDone: () => void }) {
  const t = useTranslations("components.sales.customer.timelineComposer");
  const [content, setContent] = useState("");
  const [sending, setSending] = useState(false);
  const empty = isEmptyHtml(content);

  async function send() {
    if (empty || sending) return;
    setSending(true);
    try {
      await addComment({ content, customerId });
      toast.success(t("daDangBinhLuan"));
      onDone();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDangDuocBinhLuan")));
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className="space-y-2"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          void send();
        }
      }}
    >
      <div aria-label={t("noiDungBinhLuan")} className="[&_.ProseMirror]:min-h-[96px]">
        <RichTextEditor value={content} onChange={setContent} placeholder={t("vietBinhLuanVeKhach")} autoFocus />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BTN_SOLID} disabled={empty || sending} onClick={() => void send()}>
          {sending ? t("dangGui") : t("guiBinhLuan")}
        </button>
        <button type="button" className="inline-flex h-9 items-center rounded-md px-3 text-[13px] font-medium text-slate-600 hover:bg-slate-100" onClick={onCancel}>
          {t("huy")}
        </button>
        <span className="hidden text-[12px] text-slate-500 md:inline">{t("ctrlEnterDeGui")}</span>
        <MentionPicker members={members} onPick={(name) => setContent((html) => appendMention(html, name))} />
      </div>
    </div>
  );
}

function MentionPicker({ members, onPick }: { members: { id: string; name: string; avatarUrl?: string | null }[]; onPick: (name: string) => void }) {
  const t = useTranslations("components.sales.customer.timelineComposer");
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? members.filter((m) => m.name.toLowerCase().includes(needle)) : members;
  }, [members, q]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div ref={wrapRef} className="relative ml-auto">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-600 hover:border-slate-300 hover:text-blue-700 ${FOCUS_RING}`}
      >
        <Icon name="at" size={13} /> {t("nhacTen")}
      </button>
      {open && (
        <div
          className="absolute bottom-full right-0 z-40 mb-1.5 w-64 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg shadow-slate-900/10"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
        >
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("timDongNghiep")}
            aria-label={t("timDongNghiepDeNhac")}
            className="mb-1 h-8 w-full rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
          />
          <ul role="listbox" aria-label={t("dongNghiep")} className="max-h-56 overflow-y-auto">
            {list.length === 0 ? (
              <li className="px-2 py-2 text-[12px] text-slate-500">{t("khongTimThay")}</li>
            ) : (
              list.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => {
                      onPick(m.name);
                      setOpen(false);
                      setQ("");
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-slate-700 outline-none hover:bg-slate-100 focus:bg-slate-100"
                  >
                    <Avatar name={m.name} avatarUrl={m.avatarUrl} size={22} />
                    <span className="truncate">{m.name}</span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

function ActivityComposer({
  spaceId,
  customerId,
  meId,
  members,
  deals,
  onCancel,
  onDone,
}: {
  spaceId: string;
  customerId: string;
  meId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  deals: { id: string; label: string }[];
  onCancel: () => void;
  onDone: (type: string) => void;
}) {
  const t = useTranslations("components.sales.customer.timelineComposer");
  const [saving, setSaving] = useState(false);
  const [initial] = useState(() => draftFrom(null, meId, spaceId));
  async function create(d: ActivityDraft) {
    setSaving(true);
    try {
      const item = await createCustomerActivity({ customerId, ...draftToInput(d) });
      toast.success(t("daLuuTuongTac"), { description: item.task?.state === "ok" ? t("taskFollowUp", { value: item.task.code || item.task.title }) : undefined });
      onDone(item.type);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("chuaLuuDuocTuongTac")));
    } finally {
      setSaving(false);
    }
  }
  return <ActivityForm spaceId={spaceId} customerId={customerId} initial={initial} deals={deals} members={members} submitLabel={t("luuTuongTac")} saving={saving} onSubmit={create} onCancel={onCancel} autoFocus />;
}

function TodoForm({
  customerId,
  meId,
  today,
  members,
  onCancel,
  onDone,
}: {
  customerId: string;
  meId: string;
  today: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  onCancel: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("components.sales.customer.timelineComposer");
  const [note, setNote] = useState("");
  const [due, setDue] = useState(addDaysYmd(today, 1));
  const [assignee, setAssignee] = useState(meId);
  const [saving, setSaving] = useState(false);
  const canSave = !!note.trim() && !!due;
  const quick = [
    { label: t("homNay"), value: today },
    { label: t("ngayMai"), value: addDaysYmd(today, 1) },
    { label: t("k3Ngay"), value: addDaysYmd(today, 3) },
    { label: t("k1Tuan"), value: addDaysYmd(today, 7) },
  ];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      await createCustomerActivity({
        customerId,
        type: "NOTE",
        title: TODO_TITLE,
        followUpAt: due,
        followUpNote: note.trim(),
        followUpById: assignee || meId,
      });
      toast.success(t("daThemViecCanLam"));
      onDone();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongThemDuocViecCan")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="@container space-y-3" aria-label={t("themViecCanLam")}>
      <Field label={t("viecCanLam")} htmlFor="todo-note" required>
        <input id="todo-note" autoFocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={FIELD_INPUT} placeholder={t("vDGuiBaoGiaGoi")} />
      </Field>
      <div className="grid gap-3 @lg:grid-cols-[minmax(0,1fr)_200px]">
        <Field label={t("han")} htmlFor="todo-due" required>
          <div className="flex flex-wrap items-center gap-1.5">
            <input id="todo-due" type="date" value={due} min={today} onChange={(e) => setDue(e.target.value)} className={`${FIELD_INPUT} w-auto min-w-[150px] flex-1`} />
            {quick.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => setDue(q.value)}
                aria-pressed={due === q.value}
                className={`h-7 rounded-full border px-2.5 text-[12px] font-medium transition-colors ${FOCUS_RING} ${
                  due === q.value ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label={t("nguoiLam")} htmlFor="todo-by">
          <div className={SELECT_WRAP}>
            <CustomSelect id="todo-by" value={assignee} onChange={setAssignee} options={members.map((m) => personOption(m, m.id === meId ? t("toi", { name: m.name }) : m.name))} aria-label={t("nguoiLamViecCanLam")} />
          </div>
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        <button type="submit" className={BTN_SOLID} disabled={saving || !canSave}>{saving ? t("dangLuu") : t("themViec")}</button>
        <button type="button" className="inline-flex h-9 items-center rounded-md px-3 text-[13px] font-medium text-slate-600 hover:bg-slate-100" onClick={onCancel}>{t("huy")}</button>
      </div>
    </form>
  );
}
