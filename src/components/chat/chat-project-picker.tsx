"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, FolderKanban, LoaderCircle, Search, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { listChannelProjectOptions, setChannelProject } from "@/actions/project-chat";
import { actionErrorMessage } from "@/lib/action-error";
import { filterProjectGroups, type ProjectPickerGroup } from "@/lib/projects/project-picker-model";
import { projectChatHref, type ChannelProjectRef } from "@/lib/projects/project-chat-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Đầu kênh nhóm bên Chat (EXC-1561): "Dự án: <tên>" hoặc "Chưa gắn dự án". Người quản lý được kênh (người tạo kênh, người quản lý
// Chat, ADMIN — getChannel.canManageProject) bấm vào → hộp chọn dự án: chỉ dự án mình sửa được mà chưa có nhóm (lọc ở máy chủ),
// nhóm theo space, có ô tìm, thêm mục "Bỏ gắn dự án". Người khác: tên dự án là link sang tab Chat của dự án (không có thì chữ thường).
// Không dùng cho tin nhắn 1–1 (chat-header không gắn).

const CHIP = "inline-flex min-w-0 max-w-[16rem] items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] leading-tight";

export function ChatProjectPicker({
  channelId,
  project: initialProject,
  canManage,
}: {
  channelId: string;
  project: ChannelProjectRef | null;
  canManage: boolean;
}) {
  const t = useTranslations("components.chat.chatProjectPicker");
  const router = useRouter();
  const [project, setProject] = useState(initialProject);
  const [open, setOpen] = useState(false);

  const label = project ? (
    <>
      <FolderKanban className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0">{t("duAn")}</span>
      <span className="truncate font-medium text-slate-700">{project.name}</span>
    </>
  ) : (
    <>
      <FolderKanban className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{t("chuaGanDuAn")}</span>
    </>
  );

  if (!canManage) {
    return project ? (
      <Link
        href={projectChatHref(project.spaceId, project.id)}
        data-chat-project={project.id}
        title={t("moDuAn", { name: project.name })}
        className={cn(CHIP, "text-slate-500 hover:bg-slate-100 hover:text-slate-800")}
      >
        {label}
      </Link>
    ) : (
      <span data-chat-project="" className={cn(CHIP, "text-slate-400")}>
        {label}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        data-chat-project={project?.id ?? ""}
        onClick={() => setOpen(true)}
        title={project ? t("doiHoacBoDuAn") : t("chonDuAnChoNhom")}
        className={cn(
          CHIP,
          "border border-dashed border-slate-300 text-slate-500 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
          project && "border-solid",
        )}
      >
        {label}
        <ChevronDown className="size-3 shrink-0" aria-hidden />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("duAnCuaNhom")}</DialogTitle>
            <DialogDescription>
              {t("chiHienDuAnBan")}
            </DialogDescription>
          </DialogHeader>
          {open && (
            <ProjectChoice
              channelId={channelId}
              current={project}
              onSaved={(next) => {
                setProject(next);
                setOpen(false);
                toast.success(next ? t("daGanNhomVoiDu", { name: next.name }) : t("daBoGanDuAn"));
                router.refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; groups: ProjectPickerGroup[] };

function ProjectChoice({
  channelId,
  current,
  onSaved,
}: {
  channelId: string;
  current: ChannelProjectRef | null;
  onSaved: (project: ChannelProjectRef | null) => void;
}) {
  const t = useTranslations("components.chat.chatProjectPicker");
  const searchId = useId();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listChannelProjectOptions(channelId)
      .then((groups) => alive && setLoad({ status: "ready", groups }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocDanhSach")) }));
    return () => {
      alive = false;
    };
  }, [channelId, t]);

  const groups = useMemo(() => (load.status === "ready" ? load.groups : []), [load]);
  const shown = useMemo(() => filterProjectGroups(groups, query), [groups, query]);

  const save = async (projectId: string | null) => {
    if (saving) return;
    setError(null);
    setSaving(projectId ?? "none");
    try {
      onSaved(await setChannelProject({ channelId, projectId }));
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuocThuLai")));
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="min-w-0 space-y-3">
      {current && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[13px]">
          <span className="min-w-0 truncate text-slate-600">
            {t("dangGan")}
            <Link href={projectChatHref(current.spaceId, current.id)} className="font-semibold text-slate-900 hover:underline">
              {current.name}
            </Link>
          </span>
          <button
            type="button"
            onClick={() => save(null)}
            disabled={saving !== null}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            {saving === "none" ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Unlink size={13} aria-hidden />}
            {t("boGanDuAn")}
          </button>
        </div>
      )}
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          {t("timDuAn")}
        </label>
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("timTheoTenDuAn")}
          autoComplete="off"
          className="h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white pl-8 pr-2.5 text-[13px] text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200">
        {load.status === "loading" ? (
          <p className="flex items-center gap-1.5 px-3 py-3 text-[13px] text-slate-500">
            <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("dangTaiDanhSachDu")}
          </p>
        ) : load.status === "error" ? (
          <p role="alert" className="px-3 py-3 text-[13px] text-red-700">
            {load.message}
          </p>
        ) : groups.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">{t("khongCoDuAnNao")}</p>
        ) : shown.length === 0 ? (
          <p className="px-3 py-3 text-[13px] text-slate-500">{t("khongCoDuAnNaoB", { query: query.trim() })}</p>
        ) : (
          shown.map((g) => (
            <div key={g.spaceId} role="group" aria-label={t("space", { spaceName: g.spaceName })}>
              <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {g.spaceName}
              </div>
              {g.projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => save(p.id)}
                  disabled={saving !== null}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-slate-800 hover:bg-blue-50 disabled:opacity-60 focus-visible:bg-blue-50 focus-visible:outline-none"
                >
                  {saving === p.id ? (
                    <LoaderCircle size={13} className="shrink-0 animate-spin text-blue-600" aria-hidden />
                  ) : (
                    <FolderKanban size={13} className="shrink-0 text-slate-400" aria-hidden />
                  )}
                  <span className="min-w-0 truncate">{p.name}</span>
                </button>
              ))}
            </div>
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
