"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  createMemoryFolder,
  deleteMemoryFile,
  deleteMemoryFolder,
  getMemoryFile,
  getMemoryTree,
  listMemoryFolderFiles,
  renameMemoryFolder,
  resyncProjectFolder,
  searchMemoryFiles,
  updateMemoryFile,
} from "@/actions/corp-memory";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { flattenTree, MEMORY_LIMITS, type MemoryTreeNode } from "@/lib/corp-memory/model";
import type { MemoryFileDetail, MemoryFileListItem, MemorySearchHit } from "@/lib/corp-memory/types";
import { MemoryEditorDialog, type EditorTarget } from "./memory-editor-dialog";
import { MemoryFileView } from "./memory-file-view";
import { MemoryFolderView, MemorySearchResults } from "./memory-folder-view";
import { MemoryHistoryDialog } from "./memory-history-dialog";
import { MemoryNameDialog } from "./memory-name-dialog";
import { MemoryFolderSelect, MemoryTree } from "./memory-tree";
import { FIELD } from "./memory-ui";
import { useTranslations } from "next-intl";

// Tab "Bộ nhớ" (Users → Agent AI): trái = ô tìm + cây thư mục (điện thoại: ô chọn thư mục), phải = thư mục đang chọn / file đang mở /
// kết quả tìm. Thư mục + file đang mở ghi lên URL (?folder=&file=) để gửi link. Dữ liệu qua server action (actions/corp-memory.ts).
// Tab "Bộ nhớ" của trang dự án dùng lại bảng này với `scope` (chỉ cây của dự án — components/projects/project-memory-tab.tsx).

const SEARCH_DELAY_MS = 300;

type Dialog =
  | { kind: "editor"; target: EditorTarget }
  | { kind: "history"; file: MemoryFileDetail }
  | { kind: "new-folder" }
  | { kind: "rename-folder" }
  | { kind: "rename-file"; file: MemoryFileDetail }
  | { kind: "delete-folder" }
  | { kind: "delete-file"; file: MemoryFileDetail };

/** Chỉ 1 phần cây (tab Bộ nhớ của trang dự án): tải lại cây bằng `loadTree`, tìm trong thư mục gốc của cây, không ghi URL. */
export interface MemoryBoardScope {
  loadTree: () => Promise<MemoryTreeNode[]>;
  /** Cây vừa tải lại (sau thêm / sửa / xoá) — vd. cập nhật số file trên tab. */
  onTreeChange?: (tree: MemoryTreeNode[]) => void;
}

interface MemoryBoardProps {
  initialTree: MemoryTreeNode[];
  initialFolderId: string | null;
  initialFileId: string | null;
  scope?: MemoryBoardScope;
}

function ancestors(nodes: readonly MemoryTreeNode[], id: string | null): MemoryTreeNode[] {
  if (!id) return [];
  const byId = new Map(flattenTree(nodes).map((n) => [n.id, n]));
  const path: MemoryTreeNode[] = [];
  for (let cur = byId.get(id); cur; cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
    path.unshift(cur);
    if (path.length > 50) break;
  }
  return path;
}

export function MemoryBoard({ initialTree, initialFolderId, initialFileId, scope }: MemoryBoardProps) {
  const t = useTranslations("components.corpMemory.memoryBoard");
  const [tree, setTree] = useState(initialTree);
  const [folderId, setFolderId] = useState<string | null>(initialFolderId ?? initialTree[0]?.id ?? null);
  const [fileId, setFileId] = useState<string | null>(initialFileId);
  const [files, setFiles] = useState<MemoryFileListItem[] | null>(null);
  const [file, setFile] = useState<MemoryFileDetail | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initialTree.map((n) => n.id)));
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MemorySearchHit[] | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [reload, setReload] = useState(0);
  const uploadRef = useRef<HTMLInputElement>(null);

  const path = useMemo(() => ancestors(tree, folderId), [tree, folderId]);
  const folder = path[path.length - 1] ?? null;
  const searching = query.trim().length >= 2;
  const scoped = scope !== undefined;
  const searchWithinId = scoped ? tree[0]?.id : undefined;
  // Đọc qua ref: trang cha truyền object mới mỗi lần vẽ — không làm refresh đổi theo.
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  });

  // URL: ?folder=&file= (không thêm lịch sử trình duyệt mỗi lần bấm). Trong trang dự án (scope) thì không ghi.
  useEffect(() => {
    if (scoped) return;
    const params = new URLSearchParams(window.location.search);
    if (folderId) params.set("folder", folderId);
    else params.delete("folder");
    if (fileId) params.set("file", fileId);
    else params.delete("file");
    const q = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
  }, [folderId, fileId, scoped]);

  useEffect(() => {
    if (!folderId) return;
    let alive = true;
    setFiles(null);
    listMemoryFolderFiles(folderId)
      .then((rows) => alive && setFiles(rows))
      .catch((err) => {
        toast.error(actionErrorMessage(err, t("khongTaiDuocDanhSach")));
        if (alive) setFiles([]);
      });
    return () => {
      alive = false;
    };
  }, [folderId, reload, t]);

  useEffect(() => {
    if (!fileId) {
      setFile(null);
      return;
    }
    let alive = true;
    getMemoryFile(fileId)
      .then((row) => {
        if (!alive) return;
        setFile(row);
        // Mở từ kết quả tìm / link → thư mục bên trái theo file.
        setFolderId(row.folderId);
      })
      .catch((err) => {
        toast.error(actionErrorMessage(err, t("khongMoDuocFile")));
        if (alive) setFileId(null);
      });
    return () => {
      alive = false;
    };
  }, [fileId, reload, t]);

  useEffect(() => {
    if (!searching) {
      setHits(null);
      return;
    }
    let alive = true;
    setHits(null);
    const timer = setTimeout(() => {
      searchMemoryFiles(query, searchWithinId)
        .then((rows) => alive && setHits(rows))
        .catch((err) => {
          toast.error(actionErrorMessage(err, t("khongTimDuoc")));
          if (alive) setHits([]);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, searching, searchWithinId, t]);

  const refresh = useCallback(async () => {
    try {
      const current = scopeRef.current;
      const next = await (current ? current.loadTree() : getMemoryTree());
      setTree(next);
      current?.onTreeChange?.(next);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaiLaiDuocCay")));
    }
    setReload((n) => n + 1);
  }, [t]);

  const openFolder = useCallback((id: string) => {
    setFolderId(id);
    setFileId(null);
    setQuery("");
  }, []);

  // Thư mục đang chọn luôn hiện trên cây: mở các thư mục cha.
  useEffect(() => {
    const ids = ancestors(tree, folderId).slice(0, -1).map((n) => n.id);
    setExpanded((prev) => (ids.every((id) => prev.has(id)) ? prev : new Set([...prev, ...ids])));
  }, [tree, folderId]);

  const openFile = useCallback((id: string) => setFileId(id), []);

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  async function pickUpload(picked: File | undefined) {
    if (uploadRef.current) uploadRef.current.value = "";
    if (!picked || !folder) return;
    if (picked.size > MEMORY_LIMITS.uploadBytes) {
      toast.error(t("fileQuaLonToiDa"));
      return;
    }
    const text = await picked.text();
    setDialog({ kind: "editor", target: { mode: "create", folderId: folder.id, folderName: folder.name, source: "upload", name: picked.name, contentMd: text } });
  }

  async function run(action: () => Promise<unknown>, done: string, fallback: string, after?: () => void) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      setDialog(null);
      after?.();
      await refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, fallback));
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function sync() {
    if (!folder) return;
    setSyncing(true);
    try {
      await resyncProjectFolder({ folderId: folder.id });
      toast.success(t("daDongBoLaiThu"));
      await refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDongBoDuoc")));
    } finally {
      setSyncing(false);
    }
  }

  const right = searching ? (
    <MemorySearchResults
      query={query.trim()}
      hits={hits}
      onOpenFile={(id) => {
        setQuery("");
        openFile(id);
      }}
    />
  ) : fileId && file ? (
    <MemoryFileView
      file={file}
      backLabel={folder?.name ?? t("quayLai")}
      onBack={() => setFileId(null)}
      onEdit={() => setDialog({ kind: "editor", target: { mode: "edit", fileId: file.id, name: file.name, summary: file.summary, contentMd: file.contentMd, updatedAt: file.updatedAt } })}
      onRename={() => setDialog({ kind: "rename-file", file })}
      onHistory={() => setDialog({ kind: "history", file })}
      onDelete={() => setDialog({ kind: "delete-file", file })}
    />
  ) : fileId ? (
    <p className="py-6 text-[13px] text-slate-500">{t("dangMoFile")}</p>
  ) : folder ? (
    <MemoryFolderView
      folder={folder}
      path={path}
      files={files}
      syncing={syncing}
      onOpenFolder={openFolder}
      onOpenFile={openFile}
      onAddFile={() => setDialog({ kind: "editor", target: { mode: "create", folderId: folder.id, folderName: folder.name, source: "manual", name: "", contentMd: "" } })}
      onUpload={() => uploadRef.current?.click()}
      onAddFolder={() => setDialog({ kind: "new-folder" })}
      onRename={() => setDialog({ kind: "rename-folder" })}
      onDelete={() => setDialog({ kind: "delete-folder" })}
      onSync={sync}
    />
  ) : (
    <p className="py-6 text-[13px] text-slate-500">{t("chon1ThuMuc")}</p>
  );

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
      <aside className="min-w-0 space-y-2 md:border-r md:border-slate-200/70 md:pr-3">
        <input
          type="search"
          className={FIELD}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("timTheoTenHoacNoi")}
          aria-label={t("timFileTrongBoNho")}
        />
        <div className="md:hidden">
          <MemoryFolderSelect tree={tree} selectedId={folderId} onSelect={openFolder} />
        </div>
        <div className="hidden md:block">
          <MemoryTree tree={tree} selectedId={folderId} expanded={expanded} onToggle={toggle} onSelect={openFolder} />
        </div>
      </aside>
      <section className="min-w-0" aria-live="polite">
        {right}
      </section>

      <input ref={uploadRef} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden" onChange={(e) => pickUpload(e.target.files?.[0])} />

      {dialog?.kind === "editor" && (
        <MemoryEditorDialog
          target={dialog.target}
          onClose={() => setDialog(null)}
          onSaved={(id) => {
            setDialog(null);
            setFileId(id);
            void refresh();
          }}
        />
      )}
      {dialog?.kind === "history" && (
        <MemoryHistoryDialog
          fileId={dialog.file.id}
          fileName={dialog.file.name}
          canRestore={!dialog.file.readOnly}
          onClose={() => setDialog(null)}
          onRestored={() => {
            setDialog(null);
            void refresh();
          }}
        />
      )}
      {dialog?.kind === "new-folder" && folder && (
        <MemoryNameDialog
          title={t("thuMucConTrong", { name: folder.name })}
          label={t("tenThuMuc")}
          initial=""
          maxLength={MEMORY_LIMITS.folderName}
          submitLabel={t("tao")}
          onClose={() => setDialog(null)}
          onSubmit={(name) =>
            run(
              async () => {
                const { id } = await createMemoryFolder({ parentId: folder.id, name });
                setExpanded((prev) => new Set([...prev, folder.id]));
                setFolderId(id);
              },
              t("daTaoThuMuc"),
              t("khongTaoDuocThuMuc"),
            )
          }
        />
      )}
      {dialog?.kind === "rename-folder" && folder && (
        <MemoryNameDialog
          title={t("doiTenThuMuc")}
          label={t("tenMoi")}
          initial={folder.name}
          maxLength={MEMORY_LIMITS.folderName}
          submitLabel={t("luu")}
          onClose={() => setDialog(null)}
          onSubmit={(name) => run(() => renameMemoryFolder({ id: folder.id, name }), t("daDoiTen"), t("khongDoiTenDuoc"))}
        />
      )}
      {dialog?.kind === "rename-file" && (
        <MemoryNameDialog
          title={t("doiTenFile")}
          label={t("tenMoi")}
          initial={dialog.file.name}
          maxLength={MEMORY_LIMITS.fileName}
          submitLabel={t("luu")}
          onClose={() => setDialog(null)}
          onSubmit={(name) =>
            run(() => updateMemoryFile({ id: dialog.file.id, name, expectedUpdatedAt: dialog.file.updatedAt }), t("daDoiTen"), t("khongDoiTenDuoc"))
          }
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === "delete-folder" && !!folder}
        title={t("xoaThuMuc", { value: folder?.name ?? "" })}
        description={t("xoaLuonFileVaMoi", { value: folder?.totalCount ?? 0 })}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXoa")}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (!folder) return;
          const parent = folder.parentId;
          void run(() => deleteMemoryFolder({ id: folder.id }), t("daXoaThuMuc"), t("khongXoaDuocThuMuc"), () => setFolderId(parent)).catch(() => undefined);
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === "delete-file"}
        title={dialog?.kind === "delete-file" ? t("xoaFile", { name: dialog.file.name }) : ""}
        description={
          dialog?.kind === "delete-file" && dialog.file.readOnly
            ? t("fileTuNapLanDu")
            : t("lichSuCuaFileCung")
        }
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXoa")}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          if (dialog?.kind !== "delete-file") return;
          const id = dialog.file.id;
          void run(() => deleteMemoryFile({ id }), t("daXoaFile"), t("khongXoaDuocFile"), () => setFileId(null)).catch(() => undefined);
        }}
      />
    </div>
  );
}
