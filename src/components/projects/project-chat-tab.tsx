"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, Hash, Link2, LoaderCircle, Lock, MessageCircle, Pencil, Plus, Search, Trash2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  addProjectExternalChannel,
  createProjectChat,
  getProjectChat,
  getProjectChatSuggestions,
  linkProjectChat,
  listLinkableChannels,
  removeProjectExternalChannel,
  unlinkProjectChat,
  updateProjectExternalChannel,
} from "@/actions/project-chat";
import { actionErrorMessage } from "@/lib/action-error";
import {
  CHANNEL_NAME_MAX,
  filterChannels,
  projectChatName,
  type LinkableChannel,
  type ProjectChatInfo,
  type ProjectChatSuggestion,
} from "@/lib/projects/project-chat-model";
import { channelNoteError } from "@/lib/chat/chat-channel-model";
import {
  EXTERNAL_LABEL_MAX,
  EXTERNAL_PLATFORMS,
  EXTERNAL_URL_MAX,
  detectPlatform,
  validateExternalLink,
  type ExternalPlatform,
  type ProjectExternalLink,
} from "@/lib/chat/external-channel-model";
import type { ChatTranslator } from "@/lib/chat/chat-i18n";
import { useChatT } from "@/components/chat/chat-locale";
import { ChannelNoteFields } from "@/components/chat/channel-note-fields";
import { cn } from "@/lib/utils";
import { CARD, DANGER_GHOST_BUTTON, GHOST_BUTTON, INPUT, SECONDARY_BUTTON, SUBMIT_BUTTON } from "./project-ui";

// Tab "Chat" của trang dự án (EXC-1561 → OGS-37):
//  - Nhóm chat của dự án (tối đa 1, ChatChannel.projectId) — kênh dự án, luôn Riêng tư; ai xem được dự án mở được kênh.
//    Có nhóm: tên + số thành viên + mục đích / quy tắc lưu, "Mở kênh" và "Gỡ" (người sửa được dự án; chỉ bỏ liên kết).
//    Chưa có: "Tạo kênh" (hộp tạo kênh dự án: tên mặc định = tên dự án, mục đích, quy tắc lưu, tick sẵn người tham gia + PIC — bỏ
//    bớt được) và "Gắn nhóm có sẵn".
//  - Kênh ngoài: link Zalo / Slack / Telegram… (biểu tượng nền tảng, tên, nút Mở tab mới). Người sửa được dự án thêm / sửa / xoá.
// Chữ song ngữ VI / EN (lib/chat/messages — cây chatChannels.project / .external). Tải mỗi lần mở tab.

const chatHref = (channelId: string) => `/chat/${channelId}`;

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; info: ProjectChatInfo };

function ChannelIcon({ type, className }: { type: "PUBLIC" | "PRIVATE"; className?: string }) {
  return type === "PUBLIC" ? <Hash className={className} aria-hidden /> : <Lock className={className} aria-hidden />;
}

export function ProjectChatTab({ projectId, projectName = "" }: { projectId: string; projectName?: string }) {
  const t = useChatT();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [busy, setBusy] = useState<"unlink" | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const loadFailed = t("project.loadFailed");
  const reload = useCallback(async () => {
    try {
      setLoad({ status: "ready", info: await getProjectChat(projectId) });
    } catch (err) {
      setLoad({ status: "error", message: actionErrorMessage(err, loadFailed) });
    }
  }, [projectId, loadFailed]);

  useEffect(() => {
    let alive = true;
    getProjectChat(projectId)
      .then((info) => alive && setLoad({ status: "ready", info }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, loadFailed) }));
    return () => {
      alive = false;
    };
  }, [projectId, loadFailed]);

  const unlink = async () => {
    setBusy("unlink");
    try {
      await unlinkProjectChat(projectId);
      toast.success(t("project.unlinked"));
      setConfirmUnlink(false);
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("project.unlinkFailed")));
    } finally {
      setBusy(null);
    }
  };

  if (load.status === "loading") {
    return (
      <section className={cn(CARD, "space-y-3 p-5")} aria-busy="true" aria-label={t("project.loading")}>
        <div className="h-5 w-40 animate-pulse rounded bg-slate-100" />
        <div className="h-14 animate-pulse rounded-lg bg-slate-50" />
      </section>
    );
  }
  if (load.status === "error") {
    return (
      <section className={cn(CARD, "flex flex-col items-center gap-3 p-6 text-center")}>
        <p role="alert" className="text-[13px] text-red-700">
          {load.message}
        </p>
        <button type="button" onClick={() => void reload()} className={SECONDARY_BUTTON}>
          {t("project.retry")}
        </button>
      </section>
    );
  }

  const { info } = load;
  const channel = info.channel;

  return (
    <div className="space-y-4">
      <section className={cn(CARD, "p-5")} data-project-chat={channel?.id ?? ""}>
        <h2 className="text-[15px] font-semibold text-slate-900">{t("project.title")}</h2>
        {channel ? (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500">
                  <ChannelIcon type={channel.type} className="size-[18px]" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-slate-900">{channel.name}</p>
                  <p className="text-[12px] text-slate-500">
                    {t(channel.type === "PUBLIC" ? "project.publicChannel" : "project.privateChannel")} ·{" "}
                    <span className="tabular-nums">{t("project.members", { n: channel.memberCount })}</span>
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {channel.canOpen && (
                  <Link href={chatHref(channel.id)} className={SUBMIT_BUTTON}>
                    <MessageCircle size={14} aria-hidden /> {t("project.open")}
                  </Link>
                )}
                {info.canEdit && (
                  <button type="button" onClick={() => setConfirmUnlink(true)} disabled={busy !== null} className={DANGER_GHOST_BUTTON}>
                    <Unlink size={14} aria-hidden /> {t("project.unlink")}
                  </button>
                )}
              </div>
            </div>
            {(channel.purpose || channel.retentionNote) && (
              <dl className="mt-2 space-y-0.5 border-t border-slate-200 pt-2 text-[12px] text-slate-600">
                {channel.purpose && (
                  <div className="flex gap-1">
                    <dt className="shrink-0 font-semibold text-slate-700">{t("header.purpose")}:</dt>
                    <dd className="min-w-0 break-words">{channel.purpose}</dd>
                  </div>
                )}
                {channel.retentionNote && (
                  <div className="flex gap-1">
                    <dt className="shrink-0 font-semibold text-slate-700">{t("header.retention")}:</dt>
                    <dd className="min-w-0 break-words">{channel.retentionNote}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-slate-200 p-5 text-center">
            <p className="text-[13px] text-slate-600">{t("project.empty")}</p>
            {info.canEdit ? (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => setCreateOpen(true)} disabled={busy !== null} className={SUBMIT_BUTTON}>
                  <Plus size={14} aria-hidden /> {t("project.create")}
                </button>
                <button type="button" onClick={() => setLinkOpen(true)} disabled={busy !== null} className={SECONDARY_BUTTON}>
                  <Link2 size={14} aria-hidden /> {t("project.linkExisting")}
                </button>
              </div>
            ) : (
              <p className="mt-1 text-[12px] text-slate-500">{t("project.editorsOnly")}</p>
            )}
          </div>
        )}

        <ConfirmDialog
          open={confirmUnlink && channel !== null}
          title={t("project.unlinkTitle")}
          description={t("project.unlinkDesc", { name: channel?.name ?? "" })}
          confirmLabel={t("project.unlink")}
          cancelLabel={t("form.cancel")}
          variant="danger"
          busy={busy === "unlink"}
          busyLabel={t("project.unlinkBusy")}
          onConfirm={() => void unlink()}
          onCancel={() => setConfirmUnlink(false)}
        />
        <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("project.linkTitle")}</DialogTitle>
              <DialogDescription>{t("project.linkDesc")}</DialogDescription>
            </DialogHeader>
            {linkOpen && (
              <LinkChannelChoice
                projectId={projectId}
                onLinked={async () => {
                  setLinkOpen(false);
                  toast.success(t("project.linked"));
                  await reload();
                }}
              />
            )}
          </DialogContent>
        </Dialog>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t("project.createTitle")}</DialogTitle>
              <DialogDescription>{t("project.createDesc")}</DialogDescription>
            </DialogHeader>
            {createOpen && (
              <CreateProjectChannelForm
                projectId={projectId}
                projectName={projectName}
                onCancel={() => setCreateOpen(false)}
                onCreated={async () => {
                  setCreateOpen(false);
                  toast.success(t("project.created"));
                  await reload();
                }}
              />
            )}
          </DialogContent>
        </Dialog>
      </section>

      <ExternalChannelsBlock
        projectId={projectId}
        links={info.externalLinks}
        canEdit={info.canEdit}
        onChanged={(links) => setLoad({ status: "ready", info: { ...info, externalLinks: links } })}
      />
    </div>
  );
}

// ---------- Tạo kênh dự án ----------

type SuggestState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; people: ProjectChatSuggestion[] };

function CreateProjectChannelForm({
  projectId,
  projectName,
  onCancel,
  onCreated,
}: {
  projectId: string;
  projectName: string;
  onCancel: () => void;
  onCreated: () => Promise<void>;
}) {
  const t = useChatT();
  const nameId = useId();
  const [name, setName] = useState(() => projectChatName(projectName));
  const [purpose, setPurpose] = useState("");
  const [retentionNote, setRetentionNote] = useState("");
  const [suggest, setSuggest] = useState<SuggestState>({ status: "loading" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const membersFailed = t("project.membersFailed");
  useEffect(() => {
    let alive = true;
    getProjectChatSuggestions(projectId)
      .then((people) => {
        if (!alive) return;
        setSuggest({ status: "ready", people });
        // Tick sẵn toàn bộ người tham gia + PIC (spec mục 4) — người tạo bỏ bớt được.
        setPicked(new Set(people.map((p) => p.id)));
      })
      .catch((err: unknown) => alive && setSuggest({ status: "error", message: actionErrorMessage(err, membersFailed) }));
    return () => {
      alive = false;
    };
  }, [projectId, membersFailed]);

  const noteError = channelNoteError(purpose, retentionNote);
  const nameTrim = name.trim();
  const nameError = nameTrim.length > CHANNEL_NAME_MAX ? t("errors.nameTooLong") : null;
  const people = suggest.status === "ready" ? suggest.people : [];
  const selectable = people.filter((p) => !p.isMe);
  const selectedCount = people.filter((p) => p.isMe || picked.has(p.id)).length;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || noteError || nameError || suggest.status !== "ready") return;
    setError(null);
    setSaving(true);
    try {
      await createProjectChat({
        projectId,
        name: nameTrim || null,
        purpose: purpose.trim() || null,
        retentionNote: retentionNote.trim() || null,
        memberIds: people.filter((p) => p.isMe || picked.has(p.id)).map((p) => p.id),
      });
      await onCreated();
    } catch (err) {
      setError(actionErrorMessage(err, t("project.createFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-4">
      <div>
        <label htmlFor={nameId} className="text-[13px] font-medium text-slate-800">
          {t("form.name")}
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={projectChatName(projectName) || t("form.namePlaceholder")}
          maxLength={CHANNEL_NAME_MAX + 20}
          aria-invalid={nameError ? true : undefined}
          className={cn(INPUT, "mt-1.5")}
        />
        {nameError && <p className="mt-1 text-[12px] text-red-700">{nameError}</p>}
      </div>
      <ChannelNoteFields
        purpose={purpose}
        retentionNote={retentionNote}
        onPurposeChange={setPurpose}
        onRetentionChange={setRetentionNote}
        disabled={saving}
      />
      {noteError && <p className="text-[12px] text-red-700">{t(`errors.${noteError}`)}</p>}

      <fieldset className="min-w-0">
        <legend className="flex w-full items-baseline justify-between gap-2 text-[13px] font-medium text-slate-800">
          <span>{t("project.membersLabel")}</span>
          {suggest.status === "ready" && (
            <span className="text-[12px] font-normal tabular-nums text-slate-500">{t("project.selectedCount", { n: selectedCount })}</span>
          )}
        </legend>
        <p className="mt-0.5 text-[12px] text-slate-500">{t("project.membersHint")}</p>
        <div className="mt-2 max-h-56 overflow-y-auto rounded-md border border-slate-200" data-project-chat-members>
          {suggest.status === "loading" ? (
            <p className="flex items-center gap-1.5 px-3 py-3 text-[13px] text-slate-500">
              <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("project.membersLoading")}
            </p>
          ) : suggest.status === "error" ? (
            <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
              {suggest.message}
            </p>
          ) : (
            <>
              {people
                .filter((p) => p.isMe)
                .map((p) => (
                  <PersonRow key={p.id} person={p} checked disabled note={t("project.youAlwaysIn")} t={t} />
                ))}
              {selectable.length === 0 ? (
                <p className="px-3 py-2.5 text-[12px] text-slate-500">{t("project.noSuggestions")}</p>
              ) : (
                selectable.map((p) => (
                  <PersonRow key={p.id} person={p} checked={picked.has(p.id)} onToggle={() => toggle(p.id)} disabled={saving} t={t} />
                ))
              )}
            </>
          )}
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-[12px] text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className={GHOST_BUTTON}>
          {t("form.cancel")}
        </button>
        <button
          type="submit"
          disabled={saving || suggest.status !== "ready" || noteError !== null || nameError !== null}
          className={SUBMIT_BUTTON}
        >
          {saving ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Plus size={14} aria-hidden />}
          {saving ? t("createCompany.submitting") : t("project.create")}
        </button>
      </div>
    </form>
  );
}

function PersonRow({
  person,
  checked,
  disabled,
  onToggle,
  note,
  t,
}: {
  person: ProjectChatSuggestion;
  checked: boolean;
  disabled?: boolean;
  onToggle?: () => void;
  note?: string;
  t: ChatTranslator;
}) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 text-[13px] last:border-b-0",
        disabled ? "cursor-default" : "cursor-pointer hover:bg-slate-50",
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        className="size-4 shrink-0 rounded border-slate-300 accent-[#1E3A2B]"
      />
      <UserAvatar
        name={person.name}
        avatarUrl={person.avatarUrl}
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-600"
      />
      <span className="min-w-0 flex-1 truncate text-slate-800">{person.name}</span>
      {person.isMe && <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">{t("project.you")}</span>}
      {person.isOwner && (
        <span className="shrink-0 rounded bg-[#E8F0EA] px-1.5 py-0.5 text-[11px] font-medium text-[#1E3A2B]">{t("project.owner")}</span>
      )}
      {note && <span className="hidden shrink-0 text-[11px] text-slate-400 sm:inline">{note}</span>}
    </label>
  );
}

// ---------- Gắn nhóm có sẵn ----------

type ListState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; channels: LinkableChannel[] };

function LinkChannelChoice({ projectId, onLinked }: { projectId: string; onLinked: () => Promise<void> }) {
  const t = useChatT();
  const searchId = useId();
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const listFailed = t("project.listFailed");
  useEffect(() => {
    let alive = true;
    listLinkableChannels(projectId)
      .then((channels) => alive && setList({ status: "ready", channels }))
      .catch((err: unknown) => alive && setList({ status: "error", message: actionErrorMessage(err, listFailed) }));
    return () => {
      alive = false;
    };
  }, [projectId, listFailed]);

  const channels = useMemo(() => (list.status === "ready" ? list.channels : []), [list]);
  const shown = useMemo(() => filterChannels(channels, query), [channels, query]);

  const link = async (channelId: string) => {
    if (saving) return;
    setError(null);
    setSaving(channelId);
    try {
      await linkProjectChat({ projectId, channelId });
      await onLinked();
    } catch (err) {
      setError(actionErrorMessage(err, t("project.linkFailed")));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          {t("project.searchLabel")}
        </label>
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("project.searchPlaceholder")}
          autoComplete="off"
          className="h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white pl-8 pr-2.5 text-[13px] text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200">
        {list.status === "loading" ? (
          <p className="flex items-center gap-1.5 px-3 py-3 text-[13px] text-slate-500">
            <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("project.listLoading")}
          </p>
        ) : list.status === "error" ? (
          <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
            {list.message}
          </p>
        ) : channels.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">{t("project.listEmpty")}</p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">{t("project.listNoMatch", { q: query.trim() })}</p>
        ) : (
          shown.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => void link(c.id)}
              disabled={saving !== null}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-slate-800 hover:bg-blue-50 disabled:opacity-60 focus-visible:bg-blue-50 focus-visible:outline-none"
            >
              {saving === c.id ? (
                <LoaderCircle size={14} className="shrink-0 animate-spin text-blue-600" aria-hidden />
              ) : (
                <ChannelIcon type={c.type} className="size-3.5 shrink-0 text-slate-400" />
              )}
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-slate-400">{t("project.people", { n: c.memberCount })}</span>
            </button>
          ))
        )}
      </div>
      {error && (
        <p role="alert" className="text-[12px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

// ---------- Kênh ngoài (Zalo, Slack, Telegram…) ----------

const PLATFORM_STYLE: Record<ExternalPlatform, { letter: string; className: string }> = {
  zalo: { letter: "Z", className: "bg-[#0068FF] text-white" },
  slack: { letter: "S", className: "bg-[#4A154B] text-white" },
  telegram: { letter: "T", className: "bg-[#229ED9] text-white" },
  other: { letter: "", className: "bg-slate-100 text-slate-500" },
};

function PlatformIcon({ platform, label }: { platform: ExternalPlatform; label: string }) {
  const style = PLATFORM_STYLE[platform];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-[13px] font-bold", style.className)}
    >
      {style.letter || <Link2 className="size-4" aria-hidden />}
    </span>
  );
}

type LinkDialog = { mode: "add" } | { mode: "edit"; link: ProjectExternalLink } | null;

function ExternalChannelsBlock({
  projectId,
  links,
  canEdit,
  onChanged,
}: {
  projectId: string;
  links: ProjectExternalLink[];
  canEdit: boolean;
  onChanged: (links: ProjectExternalLink[]) => void;
}) {
  const t = useChatT();
  const [dialog, setDialog] = useState<LinkDialog>(null);
  const [removing, setRemoving] = useState<ProjectExternalLink | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await removeProjectExternalChannel(removing.id);
      onChanged(links.filter((l) => l.id !== removing.id));
      toast.success(t("external.removed"));
      setRemoving(null);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("external.removeFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={cn(CARD, "p-5")} data-project-external-channels>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-slate-900">{t("external.title")}</h2>
          <p className="mt-0.5 text-[12px] text-slate-500">{t("external.hint")}</p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => setDialog({ mode: "add" })} className={SECONDARY_BUTTON}>
            <Plus size={14} aria-hidden /> {t("external.add")}
          </button>
        )}
      </div>
      {links.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-slate-200 p-5 text-center">
          <p className="text-[13px] text-slate-600">{t("external.empty")}</p>
          {!canEdit && <p className="mt-1 text-[12px] text-slate-500">{t("external.editorsOnly")}</p>}
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
          {links.map((link) => {
            const platformLabel = t(`external.platforms.${link.platform}`);
            return (
              <li key={link.id} className="flex items-center gap-3 px-3 py-2.5" data-external-link={link.platform}>
                <PlatformIcon platform={link.platform} label={platformLabel} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-slate-900">{link.label}</p>
                  <p className="truncate text-[12px] text-slate-500" title={link.url}>
                    {platformLabel} · {link.url}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" className={SECONDARY_BUTTON}>
                    <ExternalLink size={14} aria-hidden /> {t("external.open")}
                  </a>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => setDialog({ mode: "edit", link })}
                        title={t("external.edit")}
                        aria-label={`${t("external.edit")}: ${link.label}`}
                        className={GHOST_BUTTON}
                      >
                        <Pencil size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRemoving(link)}
                        title={t("external.remove")}
                        aria-label={`${t("external.remove")}: ${link.label}`}
                        className={DANGER_GHOST_BUTTON}
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t(dialog?.mode === "edit" ? "external.editTitle" : "external.addTitle")}</DialogTitle>
            <DialogDescription>{t("external.dialogDesc")}</DialogDescription>
          </DialogHeader>
          {dialog && (
            <ExternalLinkForm
              key={dialog.mode === "edit" ? dialog.link.id : "add"}
              initial={dialog.mode === "edit" ? dialog.link : null}
              onCancel={() => setDialog(null)}
              onSubmit={async (value) => {
                if (dialog.mode === "edit") {
                  const saved = await updateProjectExternalChannel({ id: dialog.link.id, ...value });
                  onChanged(links.map((l) => (l.id === saved.id ? saved : l)));
                  toast.success(t("external.updated"));
                } else {
                  const saved = await addProjectExternalChannel({ projectId, ...value });
                  onChanged([...links, saved]);
                  toast.success(t("external.added"));
                }
                setDialog(null);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        title={t("external.removeTitle")}
        description={t("external.removeDesc", { label: removing?.label ?? "" })}
        confirmLabel={t("external.remove")}
        cancelLabel={t("form.cancel")}
        variant="danger"
        busy={busy}
        busyLabel={t("external.removeBusy")}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
    </section>
  );
}

function ExternalLinkForm({
  initial,
  onCancel,
  onSubmit,
}: {
  initial: ProjectExternalLink | null;
  onCancel: () => void;
  onSubmit: (value: { label: string; url: string; platform: ExternalPlatform }) => Promise<void>;
}) {
  const t = useChatT();
  const labelId = useId();
  const urlId = useId();
  const platformId = useId();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [platform, setPlatform] = useState<ExternalPlatform>(initial?.platform ?? "other");
  // Người dùng tự chọn nền tảng → không đoán theo link nữa.
  const [platformTouched, setPlatformTouched] = useState(initial !== null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onUrlChange = (value: string) => {
    setUrl(value);
    if (!platformTouched) setPlatform(detectPlatform(value));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const result = validateExternalLink({ label, url, platform });
    if (!result.ok) {
      setError(t(`errors.${result.error}`));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit(result.value);
    } catch (err) {
      setError(actionErrorMessage(err, t("external.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="min-w-0 space-y-3" noValidate>
      <div>
        <label htmlFor={labelId} className="text-[13px] font-medium text-slate-800">
          {t("external.label")}
        </label>
        <input
          id={labelId}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={t("external.labelPlaceholder")}
          maxLength={EXTERNAL_LABEL_MAX + 20}
          autoFocus
          className={cn(INPUT, "mt-1.5")}
        />
      </div>
      <div>
        <label htmlFor={urlId} className="text-[13px] font-medium text-slate-800">
          {t("external.url")}
        </label>
        <input
          id={urlId}
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          placeholder="https://zalo.me/g/…" // i18n-ignore — link mẫu, không dịch
          maxLength={EXTERNAL_URL_MAX + 20}
          aria-invalid={error === t("errors.urlInvalid") ? true : undefined}
          className={cn(INPUT, "mt-1.5")}
        />
      </div>
      <div>
        <label htmlFor={platformId} className="text-[13px] font-medium text-slate-800">
          {t("external.platform")}
        </label>
        <div className="mt-1.5">
          <CustomSelect
            id={platformId}
            value={platform}
            onChange={(value) => {
              setPlatformTouched(true);
              setPlatform(EXTERNAL_PLATFORMS.find((p) => p === value) ?? "other");
            }}
            options={EXTERNAL_PLATFORMS.map((p) => ({ value: p, label: t(`external.platforms.${p}`) }))}
            size="sm"
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[12px] text-red-700">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} disabled={saving} className={GHOST_BUTTON}>
          {t("form.cancel")}
        </button>
        <button type="submit" disabled={saving} className={SUBMIT_BUTTON}>
          {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
          {saving ? t("form.saving") : t("form.save")}
        </button>
      </div>
    </form>
  );
}
