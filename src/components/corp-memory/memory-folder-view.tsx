"use client";

import { BY_SPACE_FOLDER_ID, isProductBySpaceFolderId, isProductSpaceFolderId, isSpaceFolderId, type MemoryTreeNode } from "@/lib/corp-memory/model";
import type { MemoryFileListItem, MemorySearchHit } from "@/lib/corp-memory/types";
import { cn } from "@/lib/utils";
import { DANGER_GHOST_BUTTON, FileIcon, FOCUS, FolderIcon, formatWhen, GHOST_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, SourceBadge } from "./memory-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Bên phải khi chưa mở file: đường dẫn + nút của thư mục, thư mục con, danh sách file (tên, tóm tắt, nguồn, ngày sửa, người sửa).
// Kết quả tìm kiếm dùng cùng dòng file (kèm đường dẫn + đoạn khớp).

const KIND_NOTE = (t: Translate): Readonly<Record<string, string>> => ({
  corp: t("thongTinChungCuaCong"),
  product: t("thuMucCuaSanPham"),
  project: t("checkInBaiHocFile"),
});

/** Chữ giải thích dưới tên thư mục: thư mục hệ thống theo id, còn lại theo loại. */
function folderNote(t: Translate, folder: MemoryTreeNode): string | undefined {
  if (folder.id === BY_SPACE_FOLDER_ID) return t("moiSpaceMotThuMuc");
  if (isSpaceFolderId(folder.id)) {
    return t("chiThanhVienSpaceNay");
  }
  if (isProductBySpaceFolderId(folder.id)) return t("moiSpaceMotThuMuc");
  if (isProductSpaceFolderId(folder.id)) {
    return t("chiThanhVienSpaceNay2");
  }
  return KIND_NOTE(t)[folder.kind];
}

interface FolderActions {
  onAddFile: () => void;
  onUpload: () => void;
  onAddFolder: () => void;
  onRename: () => void;
  onDelete: () => void;
  onSync: () => void;
}

interface MemoryFolderViewProps extends FolderActions {
  folder: MemoryTreeNode;
  path: readonly MemoryTreeNode[];
  files: MemoryFileListItem[] | null;
  syncing: boolean;
  onOpenFolder: (id: string) => void;
  onOpenFile: (id: string) => void;
}

export function FileRow({ file, path, snippet, onOpen }: { file: MemoryFileListItem; path?: string; snippet?: string | null; onOpen: () => void }) {
  const t = useTranslations("components.corpMemory.memoryFolderView");
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn("flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-slate-50", FOCUS)}>
        <FileIcon className="mt-0.5 shrink-0 text-slate-400" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{file.name}</span>
            <SourceBadge source={file.source} />
          </span>
          {path && <span className="block truncate text-[11px] text-slate-500">{path}</span>}
          {file.summary && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-slate-600">{file.summary}</span>}
          {snippet && <span className="mt-0.5 line-clamp-2 block text-[12px] italic leading-snug text-slate-500">{snippet}</span>}
          <span className="mt-0.5 block text-[11px] text-slate-500">
            {t("sua", { value: formatWhen(file.updatedAt), value2: file.updatedByName ?? (file.readOnly ? t("tuNap") : t("agent")) })}
          </span>
        </span>
      </button>
    </li>
  );
}

export function MemoryFolderView({ folder, path, files, syncing, onOpenFolder, onOpenFile, ...actions }: MemoryFolderViewProps) {
  const t = useTranslations("components.corpMemory.memoryFolderView");
  return (
    <div>
      <nav aria-label={t("duongDan")} className="mb-1 flex flex-wrap items-center gap-1 text-[12px] text-slate-500">
        {path.slice(0, -1).map((p) => (
          <span key={p.id} className="flex items-center gap-1">
            <button type="button" onClick={() => onOpenFolder(p.id)} className={cn("rounded hover:text-slate-800 hover:underline", FOCUS)}>
              {p.name}
            </button>
            <span aria-hidden="true">/</span>
          </span>
        ))}
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[18px] font-semibold text-slate-900">
            <FolderIcon className="shrink-0 text-slate-400" />
            <span className="min-w-0 break-words">{folder.name}</span>
          </h2>
          {folderNote(t, folder) && <p className="mt-1 max-w-prose text-[12px] text-slate-500">{folderNote(t, folder)}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY_BUTTON} onClick={actions.onAddFile}>
            {t("themFile")}
          </button>
          <button type="button" className={SECONDARY_BUTTON} onClick={actions.onUpload}>
            {t("taiMdLen")}
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1 border-b border-slate-200/70 pb-2">
        <button type="button" className={GHOST_BUTTON} onClick={actions.onAddFolder}>
          {t("thuMucCon")}
        </button>
        {folder.canSync && (
          <button type="button" className={GHOST_BUTTON} onClick={actions.onSync} disabled={syncing} aria-busy={syncing || undefined}>
            {syncing ? t("dangDongBo") : t("dongBoLai")}
          </button>
        )}
        {folder.canRename && (
          <button type="button" className={GHOST_BUTTON} onClick={actions.onRename}>
            {t("doiTen")}
          </button>
        )}
        {folder.canDelete && (
          <button type="button" className={DANGER_GHOST_BUTTON} onClick={actions.onDelete}>
            {t("xoaThuMuc")}
          </button>
        )}
      </div>

      {folder.children.length > 0 && (
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {folder.children.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => onOpenFolder(c.id)} className={cn("flex w-full items-center gap-2 rounded-lg border border-slate-200/80 px-2.5 py-2 text-left transition-colors hover:border-slate-300 hover:bg-slate-50", FOCUS)}>
                <FolderIcon className={cn("shrink-0", c.kind === "product" ? "text-amber-500" : c.kind === "project" ? "text-emerald-600" : "text-slate-400")} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">{c.name}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{t("file", { totalCount: c.totalCount })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-3">
        {files === null ? (
          <p className="px-2.5 py-6 text-[13px] text-slate-500">{t("dangTai")}</p>
        ) : files.length === 0 ? (
          <p className="px-2.5 py-6 text-[13px] text-slate-500">{t("thuMucChuaCoFile")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {files.map((f) => (
              <FileRow key={f.id} file={f} onOpen={() => onOpenFile(f.id)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function MemorySearchResults({ query, hits, onOpenFile }: { query: string; hits: MemorySearchHit[] | null; onOpenFile: (id: string) => void }) {
  const t = useTranslations("components.corpMemory.memoryFolderView");
  return (
    <div>
      <h2 className="text-[15px] font-semibold text-slate-900">{t("ketQuaTim", { query })}</h2>
      {hits === null ? (
        <p className="py-6 text-[13px] text-slate-500">{t("dangTim")}</p>
      ) : hits.length === 0 ? (
        <p className="py-6 text-[13px] text-slate-500">{t("khongCoFileNaoKhop")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {hits.map((h) => (
            <FileRow key={h.id} file={h} path={h.path} snippet={h.snippet} onOpen={() => onOpenFile(h.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}
