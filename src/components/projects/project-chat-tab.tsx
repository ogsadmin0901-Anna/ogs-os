"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { Hash, Link2, LoaderCircle, Lock, MessageCircle, Plus, Search, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  createProjectChat,
  getProjectChat,
  linkProjectChat,
  listLinkableChannels,
  unlinkProjectChat,
} from "@/actions/project-chat";
import { actionErrorMessage } from "@/lib/action-error";
import { filterChannels, type LinkableChannel, type ProjectChatInfo } from "@/lib/projects/project-chat-model";
import { cn } from "@/lib/utils";
import { CARD, DANGER_GHOST_BUTTON, SECONDARY_BUTTON, SUBMIT_BUTTON } from "./project-ui";

// Tab "Chat" của trang dự án (EXC-1561): nhóm chat của dự án (tối đa 1, ChatChannel.projectId).
//  - Có nhóm: tên nhóm + số thành viên, "Mở chat" (sang /chat/<kênh>) và "Gỡ" (người sửa được dự án; hỏi xác nhận — chỉ bỏ liên kết,
//    nhóm + tin nhắn giữ nguyên). Không phải thành viên nhóm riêng tư → không mở được: "Bạn chưa ở trong nhóm này".
//  - Chưa có: "Tạo nhóm chat" (nhóm riêng tư tên = tên dự án, thành viên = mình + PIC) và "Gắn nhóm có sẵn" (kênh nhóm chưa thuộc
//    dự án nào mà mình là thành viên — ADMIN: mọi kênh nhóm; có ô tìm). Người không sửa được dự án chỉ thấy chữ.
// Tải mỗi lần mở tab (dữ liệu bên Chat đổi độc lập với trang dự án).

const chatHref = (channelId: string) => `/chat/${channelId}`;

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; info: ProjectChatInfo };

function ChannelIcon({ type, className }: { type: "PUBLIC" | "PRIVATE"; className?: string }) {
  return type === "PUBLIC" ? <Hash className={className} aria-hidden /> : <Lock className={className} aria-hidden />;
}

export function ProjectChatTab({ projectId }: { projectId: string }) {
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [busy, setBusy] = useState<"create" | "unlink" | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);

  const reload = useCallback(async () => {
    try {
      setLoad({ status: "ready", info: await getProjectChat(projectId) });
    } catch (err) {
      setLoad({ status: "error", message: actionErrorMessage(err, "Không tải được nhóm chat của dự án") });
    }
  }, [projectId]);

  useEffect(() => {
    let alive = true;
    getProjectChat(projectId)
      .then((info) => alive && setLoad({ status: "ready", info }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, "Không tải được nhóm chat của dự án") }));
    return () => {
      alive = false;
    };
  }, [projectId]);

  const create = async () => {
    setBusy("create");
    try {
      await createProjectChat(projectId);
      toast.success("Đã tạo nhóm chat cho dự án");
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tạo được nhóm chat"));
      await reload();
    } finally {
      setBusy(null);
    }
  };

  const unlink = async () => {
    setBusy("unlink");
    try {
      await unlinkProjectChat(projectId);
      toast.success("Đã gỡ nhóm khỏi dự án — nhóm và tin nhắn vẫn còn bên Chat");
      setConfirmUnlink(false);
      await reload();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không gỡ được nhóm"));
    } finally {
      setBusy(null);
    }
  };

  if (load.status === "loading") {
    return (
      <section className={cn(CARD, "space-y-3 p-5")} aria-busy="true" aria-label="Đang tải nhóm chat">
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
          Thử lại
        </button>
      </section>
    );
  }

  const { info } = load;
  const channel = info.channel;

  return (
    <section className={cn(CARD, "p-5")} data-project-chat={channel?.id ?? ""}>
      <h2 className="text-[15px] font-semibold text-slate-900">Nhóm chat của dự án</h2>
      {channel ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500">
              <ChannelIcon type={channel.type} className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-slate-900">{channel.name}</p>
              <p className="text-[12px] text-slate-500">
                {channel.type === "PUBLIC" ? "Nhóm công khai" : "Nhóm riêng tư"} · <span className="tabular-nums">{channel.memberCount}</span> thành viên
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {channel.canOpen ? (
              <Link href={chatHref(channel.id)} className={SUBMIT_BUTTON}>
                <MessageCircle size={14} aria-hidden /> Mở chat
              </Link>
            ) : (
              <span className="text-[13px] text-amber-800">Bạn chưa ở trong nhóm này</span>
            )}
            {info.canEdit && (
              <button type="button" onClick={() => setConfirmUnlink(true)} disabled={busy !== null} className={DANGER_GHOST_BUTTON}>
                <Unlink size={14} aria-hidden /> Gỡ
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-dashed border-slate-200 p-5 text-center">
          <p className="text-[13px] text-slate-600">Dự án chưa có nhóm chat.</p>
          {info.canEdit ? (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => void create()} disabled={busy !== null} className={SUBMIT_BUTTON}>
                {busy === "create" ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Plus size={14} aria-hidden />}
                Tạo nhóm chat
              </button>
              <button type="button" onClick={() => setLinkOpen(true)} disabled={busy !== null} className={SECONDARY_BUTTON}>
                <Link2 size={14} aria-hidden /> Gắn nhóm có sẵn
              </button>
            </div>
          ) : (
            <p className="mt-1 text-[12px] text-slate-500">Người sửa được dự án mới tạo hoặc gắn được nhóm chat.</p>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmUnlink && channel !== null}
        title="Gỡ nhóm chat khỏi dự án?"
        description={`Nhóm “${channel?.name ?? ""}” và toàn bộ tin nhắn vẫn giữ nguyên bên Chat, chỉ bỏ liên kết với dự án này.`}
        confirmLabel="Gỡ"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy === "unlink"}
        busyLabel="Đang gỡ…"
        onConfirm={() => void unlink()}
        onCancel={() => setConfirmUnlink(false)}
      />
      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Gắn nhóm có sẵn</DialogTitle>
            <DialogDescription>Chọn 1 nhóm chat chưa thuộc dự án nào. Mỗi dự án chỉ gắn được 1 nhóm.</DialogDescription>
          </DialogHeader>
          {linkOpen && (
            <LinkChannelChoice
              projectId={projectId}
              onLinked={async () => {
                setLinkOpen(false);
                toast.success("Đã gắn nhóm vào dự án");
                await reload();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

type ListState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; channels: LinkableChannel[] };

function LinkChannelChoice({ projectId, onLinked }: { projectId: string; onLinked: () => Promise<void> }) {
  const searchId = useId();
  const [list, setList] = useState<ListState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listLinkableChannels(projectId)
      .then((channels) => alive && setList({ status: "ready", channels }))
      .catch((err: unknown) => alive && setList({ status: "error", message: actionErrorMessage(err, "Không tải được danh sách nhóm — thử lại") }));
    return () => {
      alive = false;
    };
  }, [projectId]);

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
      setError(actionErrorMessage(err, "Không gắn được nhóm — thử lại"));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          Tìm nhóm chat
        </label>
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm theo tên nhóm…"
          autoComplete="off"
          className="h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white pl-8 pr-2.5 text-[13px] text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200">
        {list.status === "loading" ? (
          <p className="flex items-center gap-1.5 px-3 py-3 text-[13px] text-slate-500">
            <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tải danh sách nhóm…
          </p>
        ) : list.status === "error" ? (
          <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
            {list.message}
          </p>
        ) : channels.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">Không có nhóm nào để gắn</p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">Không có nhóm nào khớp “{query.trim()}”.</p>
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
              <span className="shrink-0 text-[12px] tabular-nums text-slate-400">{c.memberCount} người</span>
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
