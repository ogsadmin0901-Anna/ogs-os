"use client";

// Tab "File dự án" (EXC-2061): link Google Sheet của dự án (tên tự đặt) — xem + sửa Sheet ngay trong trang.
//  - Máy tính (md+, EXC-2090): trên cùng là hàng file kiểu thanh tab, cuộn ngang (mới tạo đứng đầu, "⋯" Đổi tên / Xoá cho người
//    sửa được dự án) + cuối hàng "Mở trong Google Sheets" (tab mới) và "Thêm file"; dưới là khung nhúng Sheet rộng hết chiều ngang
//    + câu nhắc khi Google chặn sửa. Vào tab tự chọn file đầu.
//  - Điện thoại: chỉ danh sách, bấm file → mở Google Sheets ở tab mới.
// Quyền sửa Sheet do Google quyết (chia sẻ + đăng nhập); hệ thống chỉ lưu link. Tải mỗi lần mở tab.

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, FileSpreadsheet, LoaderCircle, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createProjectFile, deleteProjectFile, listProjectFiles, renameProjectFile } from "@/actions/project-files";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import {
  FILE_LINK_INVALID,
  PROJECT_FILE_NAME_MAX,
  checkProjectFileInput,
  fileNameError,
  sheetEmbedUrl,
  sheetOpenUrl,
  type ProjectFileItem,
  type ProjectFilesInfo,
} from "@/lib/projects/project-file-model";
import { PLAN_LINK_MAX_LENGTH } from "@/lib/projects/plan-link";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { cn } from "@/lib/utils";
import { MenuItem, Separator, useMenuDismiss } from "./plan/group-menu";
import { CARD, FOCUS, INPUT, SECONDARY_BUTTON, SUBMIT_BUTTON } from "./project-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

const DESKTOP_QUERY = "(min-width: 768px)";
const EMPTY_TEXT = (t: Translate) => (t("chuaCoFileNaoGan"));
const HINT_TEXT = (t: Translate) => (t("khongSuaDuocHayDang"));

function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
/** Màn máy tính (md+) — điện thoại không nạp khung nhúng (chỉ danh sách). */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; info: ProjectFilesInfo };
type DialogState = { kind: "add" } | { kind: "rename"; file: ProjectFileItem } | null;

export function ProjectFilesTab({ projectId }: { projectId: string }) {
  const t = useTranslations("components.projects.projectFilesTab");
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [confirmDelete, setConfirmDelete] = useState<ProjectFileItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const isDesktop = useIsDesktop();

  const fetchFiles = useCallback(() => listProjectFiles(projectId), [projectId]);

  useEffect(() => {
    let alive = true;
    fetchFiles()
      .then((info) => {
        if (!alive) return;
        setLoad({ status: "ready", info });
        setSelectedId(info.files[0]?.id ?? null);
      })
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocFileCua")) }));
    return () => {
      alive = false;
    };
  }, [fetchFiles, t]);

  const retry = async () => {
    setLoad({ status: "loading" });
    try {
      const info = await fetchFiles();
      setLoad({ status: "ready", info });
      setSelectedId(info.files[0]?.id ?? null);
    } catch (err) {
      setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocFileCua")) });
    }
  };

  const updateFiles = (fn: (files: ProjectFileItem[]) => ProjectFileItem[]) =>
    setLoad((prev) => (prev.status === "ready" ? { status: "ready", info: { ...prev.info, files: fn(prev.info.files) } } : prev));

  const remove = async (file: ProjectFileItem) => {
    setDeleting(true);
    try {
      await deleteProjectFile(file.id);
      const rest = load.status === "ready" ? load.info.files.filter((f) => f.id !== file.id) : [];
      updateFiles(() => rest);
      if (selectedId === file.id) setSelectedId(rest[0]?.id ?? null);
      setConfirmDelete(null);
      toast.success(t("daXoaFileKhoiDu"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocFileThu")));
    } finally {
      setDeleting(false);
    }
  };

  if (load.status === "loading") {
    return (
      <section className={cn(CARD, "space-y-3 p-5")} aria-busy="true" aria-label={t("dangTaiFileDuAn")}>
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
        <button type="button" onClick={() => void retry()} className={SECONDARY_BUTTON}>
          {t("thuLai")}
        </button>
      </section>
    );
  }

  const { canEdit, files } = load.info;
  const selected = files.find((f) => f.id === selectedId) ?? files[0] ?? null;
  const selectedOpenUrl = selected ? sheetOpenUrl(selected.url) : null;
  const addButton = canEdit && (
    <button type="button" onClick={() => setDialog({ kind: "add" })} className={SUBMIT_BUTTON} data-project-file-add>
      <Plus size={14} aria-hidden /> {t("themFile")}
    </button>
  );

  return (
    <div data-project-files="">
      {files.length === 0 ? (
        <section className={cn(CARD, "flex flex-col items-center gap-3 px-5 py-10 text-center")}>
          <FileSpreadsheet size={28} className="text-slate-300" aria-hidden />
          <p className="max-w-sm text-[13px] text-slate-600">{EMPTY_TEXT(t)}</p>
          {addButton}
        </section>
      ) : isDesktop && selected ? (
        // EXC-2090: máy tính — hàng file kiểu thanh tab ở trên (cuộn ngang khi nhiều), khung Sheet rộng hết chiều ngang bên dưới.
        <section className={cn(CARD, "flex min-w-0 flex-col p-3")} aria-label={t("fileDuAn")}>
          <div className="flex min-w-0 items-center gap-2 border-b border-slate-200 pb-2">
            <ul aria-label={t("danhSachFile")} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-1">
              {files.map((file) => (
                <FileTab
                  key={file.id}
                  file={file}
                  active={selected.id === file.id}
                  canEdit={canEdit}
                  onSelect={() => setSelectedId(file.id)}
                  onRename={() => setDialog({ kind: "rename", file })}
                  onDelete={() => setConfirmDelete(file)}
                />
              ))}
            </ul>
            <div className="flex shrink-0 items-center gap-2">
              {selectedOpenUrl && (
                <a href={selectedOpenUrl} target="_blank" rel="noopener noreferrer" className={SECONDARY_BUTTON}>
                  <ExternalLink size={14} aria-hidden /> {t("moTrongGoogleSheets")}
                </a>
              )}
              {addButton}
            </div>
          </div>
          <SheetViewer key={selected.id} file={selected} />
        </section>
      ) : (
        // Điện thoại: giữ danh sách như EXC-2061, bấm file → mở Google Sheets ở tab mới.
        <section className={cn(CARD, "min-w-0 p-3")} aria-label={t("danhSachFile")}>
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <h2 className="text-[15px] font-semibold text-slate-900">
              {t("fileDuAn")} <span className="ml-1 text-[12px] font-medium tabular-nums text-slate-500">{files.length}</span>
            </h2>
            {addButton}
          </div>
          <ul className="space-y-0.5">
            {files.map((file) => (
              <FileRow
                key={file.id}
                file={file}
                canEdit={canEdit}
                onRename={() => setDialog({ kind: "rename", file })}
                onDelete={() => setConfirmDelete(file)}
              />
            ))}
          </ul>
        </section>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "rename" ? t("doiTenFile") : t("themFile")}</DialogTitle>
            <DialogDescription>
              {dialog?.kind === "rename" ? t("chiDoiTenHienThi") : t("ganLinkGoogleSheetKem")}
            </DialogDescription>
          </DialogHeader>
          {dialog?.kind === "add" && (
            <AddFileForm
              projectId={projectId}
              onCancel={() => setDialog(null)}
              onSaved={(file) => {
                updateFiles((list) => [file, ...list.filter((f) => f.id !== file.id)]);
                setSelectedId(file.id);
                setDialog(null);
                toast.success(t("daThemFile"));
              }}
            />
          )}
          {dialog?.kind === "rename" && (
            <RenameFileForm
              file={dialog.file}
              onCancel={() => setDialog(null)}
              onSaved={(file) => {
                updateFiles((list) => list.map((f) => (f.id === file.id ? file : f)));
                setDialog(null);
                toast.success(t("daDoiTenFile"));
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete !== null}
        title={t("xoaFile")}
        description={t("xoaFileKhoiDuAn", { value: confirmDelete?.name ?? "" })}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={deleting}
        busyLabel={t("dangXoa")}
        onConfirm={() => confirmDelete && void remove(confirmDelete)}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}

/** Một file trên hàng tab (máy tính) — file đang mở tô đậm; "⋯" chỉ hiện cho người sửa được dự án. */
function FileTab({
  file,
  active,
  canEdit,
  onSelect,
  onRename,
  onDelete,
}: {
  file: ProjectFileItem;
  active: boolean;
  canEdit: boolean;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const ref = useRef<HTMLLIElement>(null);
  // File vừa chọn / vừa thêm có thể nằm ngoài phần đang thấy của hàng cuộn ngang → kéo vào tầm nhìn.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <li
      ref={ref}
      className={cn(
        "flex shrink-0 items-center rounded-lg border transition-colors",
        active ? "border-blue-200 bg-blue-50" : "border-transparent hover:bg-slate-50",
      )}
      data-project-file={file.id}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex h-8 max-w-[240px] items-center gap-1.5 rounded-lg px-2.5 text-[13px]",
          active ? "font-semibold text-blue-700" : "text-slate-700",
          FOCUS,
        )}
      >
        <FileSpreadsheet size={15} aria-hidden className={cn("shrink-0", active ? "text-blue-600" : "text-green-600")} />
        <span className="min-w-0 truncate" title={file.name}>
          {file.name}
        </span>
      </button>
      {canEdit && <FileMenu name={file.name} onRename={onRename} onDelete={onDelete} />}
    </li>
  );
}

/** Một dòng file trên điện thoại — bấm mở Google Sheets ở tab mới. */
function FileRow({
  file,
  canEdit,
  onRename,
  onDelete,
}: {
  file: ProjectFileItem;
  canEdit: boolean;
  onRename: () => void;
  onDelete: () => void;
}) {
  const openUrl = sheetOpenUrl(file.url);
  const rowClass = cn(
    "flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] text-slate-700 transition-colors hover:bg-slate-50",
    FOCUS,
  );
  const content = (
    <>
      <FileSpreadsheet size={15} aria-hidden className="shrink-0 text-green-600" />
      <span className="min-w-0 flex-1 truncate" title={file.name}>
        {file.name}
      </span>
      {openUrl && <ExternalLink size={13} aria-hidden className="shrink-0 text-slate-400" />}
    </>
  );
  return (
    <li className="flex items-center gap-1" data-project-file={file.id}>
      {openUrl ? (
        // Điện thoại: khung nhúng Google quá chật → mở thẳng Google Sheets ở tab mới.
        <a href={openUrl} target="_blank" rel="noopener noreferrer" className={rowClass}>
          {content}
        </a>
      ) : (
        <span className={rowClass}>{content}</span>
      )}
      {canEdit && <FileMenu name={file.name} onRename={onRename} onDelete={onDelete} />}
    </li>
  );
}

function FileMenu({ name, onRename, onDelete }: { name: string; onRename: () => void; onDelete: () => void }) {
  const t = useTranslations("components.projects.projectFilesTab");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { style } = useDropdownPosition(open, triggerRef, menuRef, { flipX: true });
  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);
  useMenuDismiss(open, menuRef, triggerRef, close);
  const menuLabel = t("thaoTacFile", { name });
  const pick = (action: () => void) => {
    close(false);
    action();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={menuLabel}
        title={t("thaoTac")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 aria-expanded:bg-slate-100 aria-expanded:text-slate-800",
          FOCUS,
        )}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={menuLabel}
            style={style}
            className="w-[180px] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.18),0_2px_6px_-2px_rgba(15,23,42,0.08)]"
          >
            <MenuItem icon={<Pencil size={14} />} onSelect={() => pick(onRename)}>
              {t("doiTen")}
            </MenuItem>
            <Separator />
            <MenuItem danger icon={<Trash2 size={14} />} onSelect={() => pick(onDelete)}>
              {t("xoa")}
            </MenuItem>
          </div>,
          document.body,
        )}
    </>
  );
}

function SheetViewer({ file }: { file: ProjectFileItem }) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.projects.projectFilesTab");
  const embedUrl = sheetEmbedUrl(file.url);
  return (
    <div className="flex min-w-0 flex-col pt-2" aria-label={t("bangTinh", { name: file.name })} role="region">
      <p className="mb-2 px-1 text-[12px] text-slate-500">{HINT_TEXT(t)}</p>
      {embedUrl ? (
        <iframe
          src={embedUrl}
          title={file.name}
          // Không đặt sandbox: Google cần cookie đăng nhập + script để sửa trong khung.
          allow="clipboard-read; clipboard-write; fullscreen"
          className="h-[calc(100vh-180px)] min-h-[480px] w-full rounded-lg border border-slate-200 bg-slate-50"
        />
      ) : (
        <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-[13px] text-slate-500">{tlLibText("FILE_LINK_INVALID")}</p>
      )}
    </div>
  );
}

type FieldErrors = { name?: string; url?: string; form?: string };

function AddFileForm({ projectId, onCancel, onSaved }: { projectId: string; onCancel: () => void; onSaved: (file: ProjectFileItem) => void }) {
  const t = useTranslations("components.projects.projectFilesTab");
  const nameId = useId();
  const urlId = useId();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const checked = checkProjectFileInput({ name, url });
    if (!checked.ok) {
      setErrors({ [checked.field]: checked.message });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      onSaved(await createProjectFile({ projectId, name, url }));
    } catch (err) {
      const source = actionErrorSource(err);
      const message = actionErrorMessage(err, t("khongLuuDuocFileThu"));
      setErrors(source === FILE_LINK_INVALID ? { url: message } : source && fileNameError(name) === source ? { name: message } : { form: message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="min-w-0 space-y-3" noValidate>
      <div className="space-y-1">
        <label htmlFor={nameId} className="text-[13px] font-medium text-slate-700">
          {t("tenFile")}
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={PROJECT_FILE_NAME_MAX}
          placeholder={t("vdKeHoachThang12")}
          autoComplete="off"
          autoFocus
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? `${nameId}-error` : undefined}
          className={INPUT}
        />
        {errors.name && (
          <p id={`${nameId}-error`} role="alert" className="text-[12px] text-red-700">
            {errors.name}
          </p>
        )}
      </div>
      <div className="space-y-1">
        <label htmlFor={urlId} className="text-[13px] font-medium text-slate-700">
          {t("linkGoogleSheet")}
        </label>
        <input
          id={urlId}
          type="url"
          inputMode="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          maxLength={PLAN_LINK_MAX_LENGTH}
          placeholder={t("httpsDocsGoogleComSpreadsheets")}
          autoComplete="off"
          aria-invalid={errors.url ? true : undefined}
          aria-describedby={errors.url ? `${urlId}-error` : undefined}
          className={INPUT}
        />
        {errors.url && (
          <p id={`${urlId}-error`} role="alert" className="text-[12px] text-red-700">
            {errors.url}
          </p>
        )}
      </div>
      {errors.form && (
        <p role="alert" className="text-[12px] text-red-700">
          {errors.form}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} disabled={saving} className={SECONDARY_BUTTON}>
          {t("huy")}
        </button>
        <button type="submit" disabled={saving} className={SUBMIT_BUTTON}>
          {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
          {t("luu")}
        </button>
      </div>
    </form>
  );
}

function RenameFileForm({ file, onCancel, onSaved }: { file: ProjectFileItem; onCancel: () => void; onSaved: (file: ProjectFileItem) => void }) {
  const t = useTranslations("components.projects.projectFilesTab");
  const nameId = useId();
  const [name, setName] = useState(file.name);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const nameError = fileNameError(name);
    if (nameError) {
      setError(nameError);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      onSaved(await renameProjectFile({ id: file.id, name }));
    } catch (err) {
      setError(actionErrorMessage(err, t("khongDoiDuocTenThu")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="min-w-0 space-y-3" noValidate>
      <div className="space-y-1">
        <label htmlFor={nameId} className="text-[13px] font-medium text-slate-700">
          {t("tenFile")}
        </label>
        <input
          id={nameId}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={PROJECT_FILE_NAME_MAX}
          autoComplete="off"
          autoFocus
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${nameId}-error` : undefined}
          className={INPUT}
        />
        {error && (
          <p id={`${nameId}-error`} role="alert" className="text-[12px] text-red-700">
            {error}
          </p>
        )}
      </div>
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancel} disabled={saving} className={SECONDARY_BUTTON}>
          {t("huy")}
        </button>
        <button type="submit" disabled={saving} className={SUBMIT_BUTTON}>
          {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
          {t("luu")}
        </button>
      </div>
    </form>
  );
}
