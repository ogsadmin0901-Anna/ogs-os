"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { Field, FORM_INPUT } from "@/components/clients/clients-form-ui";
import { OPTION_COLOR_CLASS } from "@/components/working-links/working-link-cells";
import { actionErrorMessage } from "@/lib/action-error";
import {
  COLUMN_NAME_MAX,
  OPTION_NAME_MAX,
  WORKING_LINK_COLUMN_TYPES,
  WORKING_LINK_OPTION_COLORS,
  canHideColumn,
  hasOptions,
  isLockedColumn,
  isWorkingLinkColumnType,
  moveColumn,
  type WorkingLinkColumn,
  type WorkingLinkColumnDraft,
  type WorkingLinkColumnType,
  type WorkingLinkOptionColor,
} from "@/lib/crm/customer-working-link-column-model";
import { cn } from "@/lib/utils";

// Sửa cột của bảng Working link như Notion (OGS-271, Anna bổ sung 26/12) — DÙNG CHUNG (OGS-302): Working link của Khách hàng và Working
// File của Tài chính / Nhân sự. Bảng nào truyền action của bảng đó (`api`) + chữ riêng (`copy`); máy chủ kiểm quyền lại mỗi lượt.
//  - ColumnsManagerDialog: danh sách cột — đổi thứ tự (lên / xuống), ẩn / hiện, sửa, xoá, Thêm cột.
//  - ColumnEditorDialog: tên, kiểu (Text, Number, Select, Multi-select, Date, URL, Checkbox, Person, Created time), lựa chọn của Select /
//    Multi-select (thêm, đổi tên, đổi màu, xoá), ẩn cột, xoá cột. Mở từ danh sách hoặc bấm tiêu đề cột trên bảng.

/** Action sửa cột của 1 bảng (đã gắn sẵn space / khu — bảng gọi truyền vào). */
export interface WorkingLinkColumnApi {
  create: (draft: WorkingLinkColumnDraft) => Promise<{ id: string }>;
  update: (columnId: string, draft: WorkingLinkColumnDraft) => Promise<void>;
  setHidden: (columnId: string, hidden: boolean) => Promise<void>;
  reorder: (ids: string[]) => Promise<void>;
  remove: (columnId: string) => Promise<void>;
}

/** Chữ riêng của từng bảng ở hộp Sửa cột (đã dịch). */
export interface WorkingLinkColumnCopy {
  /** Tiêu đề hộp danh sách cột, vd "Cột của bảng Working link". */
  title: string;
  /** Mô tả dưới tiêu đề (cột áp dụng cho đâu). */
  description: string;
  /** Câu cảnh báo khi xoá cột. */
  deleteDescription: string;
  /** Ghi chú cuối hộp Thêm / Sửa cột. */
  appliesTo: string;
}

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";
const ICON_BUTTON =
  "inline-flex size-9 items-center justify-center rounded-lg border border-os-line bg-os-surface text-os-ink-soft hover:bg-os-page hover:text-os-ink disabled:cursor-not-allowed disabled:opacity-40 md:size-8";

/** Id lựa chọn mới (máy chủ chỉ nhận chữ, số, _ và -). */
function newOptionId(): string {
  const raw = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random()}`;
  return `o_${raw.replace(/[^A-Za-z0-9]/g, "").slice(0, 16)}`;
}

/** Danh sách cột: đổi thứ tự, ẩn / hiện, sửa, xoá, thêm. */
export function ColumnsManagerDialog({
  api,
  copy,
  columns,
  onEdit,
  onCreate,
  onClose,
}: {
  api: WorkingLinkColumnApi;
  copy: WorkingLinkColumnCopy;
  columns: readonly WorkingLinkColumn[];
  onEdit: (column: WorkingLinkColumn) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("components.workingLinks");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();
  const [confirm, setConfirm] = useState<WorkingLinkColumn | null>(null);
  const ids = columns.map((c) => c.id);

  function run(task: () => Promise<void>, done?: string) {
    setBusy(true);
    start(async () => {
      try {
        await task();
        if (done) toast.success(done);
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      } finally {
        setBusy(false);
      }
    });
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[560px]">
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
          </DialogHeader>
          <p className="text-[13px] text-os-muted">{copy.description}</p>
          <ul className="divide-y divide-os-line-soft rounded-lg border border-os-line" aria-label={copy.title}>
            {columns.map((c, i) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className={cn("flex items-center gap-1.5 text-[13px] font-medium text-os-ink", c.hidden && "text-os-muted")}>
                    <span className="min-w-0 truncate">{c.name}</span>
                    {isLockedColumn(c) && <Lock size={12} aria-label={t("cotHeThong")} className="shrink-0 text-os-muted" />}
                  </p>
                  <p className="text-[12px] text-os-muted">
                    {t(`kieu.${c.type}`)}
                    {c.hidden && ` · ${t("dangAn")}`}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" disabled={busy || i === 0} onClick={() => run(() => api.reorder(moveColumn(ids, c.id, -1)))} aria-label={t("dichLen", { name: c.name })} title={t("dichLenNgan")} className={ICON_BUTTON}>
                    <ArrowUp size={14} aria-hidden />
                  </button>
                  <button type="button" disabled={busy || i === columns.length - 1} onClick={() => run(() => api.reorder(moveColumn(ids, c.id, 1)))} aria-label={t("dichXuong", { name: c.name })} title={t("dichXuongNgan")} className={ICON_BUTTON}>
                    <ArrowDown size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={busy || !canHideColumn(c)}
                    onClick={() => run(() => api.setHidden(c.id, !c.hidden))}
                    aria-label={c.hidden ? t("hienCot", { name: c.name }) : t("anCot", { name: c.name })}
                    title={c.hidden ? t("hienCotNgan") : t("anCotNgan")}
                    className={ICON_BUTTON}
                  >
                    {c.hidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                  </button>
                  <button type="button" disabled={busy} onClick={() => onEdit(c)} aria-label={t("suaCot", { name: c.name })} title={t("sua")} className={ICON_BUTTON}>
                    <Pencil size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    disabled={busy || isLockedColumn(c)}
                    onClick={() => setConfirm(c)}
                    aria-label={t("xoaCot", { name: c.name })}
                    title={isLockedColumn(c) ? t("cotHeThongKhongXoa") : t("xoa")}
                    className={cn(ICON_BUTTON, "hover:text-os-danger")}
                  >
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <button type="button" onClick={onCreate} disabled={busy} className={BUTTON_GHOST}>
              <Plus size={14} aria-hidden />
              {t("themCot")}
            </button>
            <button type="button" onClick={onClose} disabled={busy} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              {t("xong")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <DeleteColumnConfirm api={api} copy={copy} column={confirm} onDone={() => setConfirm(null)} />
    </>
  );
}

function DeleteColumnConfirm({
  api,
  copy,
  column,
  onDone,
  onDeleted,
}: {
  api: WorkingLinkColumnApi;
  copy: WorkingLinkColumnCopy;
  column: WorkingLinkColumn | null;
  onDone: () => void;
  onDeleted?: () => void;
}) {
  const t = useTranslations("components.workingLinks");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ConfirmDialog
      open={!!column}
      variant="danger"
      title={t("xoaCotTieuDe", { name: column?.name ?? "" })}
      description={copy.deleteDescription}
      confirmLabel={t("xoa")}
      busy={pending}
      busyLabel={t("dangXoa")}
      onCancel={onDone}
      onConfirm={() =>
        column &&
        start(async () => {
          try {
            await api.remove(column.id);
            toast.success(t("daXoaCot", { name: column.name }));
            onDone();
            onDeleted?.();
            router.refresh();
          } catch (err) {
            toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
          }
        })
      }
    />
  );
}

/**
 * Thêm (column = null) / sửa 1 cột. OGS-396 (Working File Tài chính, tuỳ chọn — bảng khác không truyền): `sharedHide = false` bỏ ô "Ẩn cột
 * trên bảng" (bật / tắt cột lưu theo từng người ở bảng đó); `undeletable` = cột không cho xoá thêm (ngoài cột hệ thống).
 */
export function ColumnEditorDialog({
  api,
  copy,
  column,
  onClose,
  sharedHide = true,
  undeletable,
}: {
  api: WorkingLinkColumnApi;
  copy: WorkingLinkColumnCopy;
  column: WorkingLinkColumn | null;
  onClose: () => void;
  sharedHide?: boolean;
  undeletable?: (column: WorkingLinkColumn) => boolean;
}) {
  const t = useTranslations("components.workingLinks");
  const router = useRouter();
  const locked = column ? isLockedColumn(column) || column.type === "BRAND" || !!undeletable?.(column) : false;
  const [name, setName] = useState(column?.name ?? "");
  const [type, setType] = useState<WorkingLinkColumnType>(column?.type ?? "TEXT");
  const [options, setOptions] = useState(() => (column?.options ?? []).map((o) => ({ ...o })));
  const [hidden, setHidden] = useState(column?.hidden ?? false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, start] = useTransition();
  const typeChanged = !!column && column.type !== type;

  // OGS-431: kiểu Brand không có trong danh sách chọn (chỉ cột Brand hệ thống của FIN) — sửa cột Brand thì hiện đúng kiểu, ô kiểu bị khoá.
  const typeOptions: { value: WorkingLinkColumnType; label: string }[] = WORKING_LINK_COLUMN_TYPES.map((v) => ({ value: v, label: t(`kieu.${v}`) }));
  if (column?.type === "BRAND") typeOptions.push({ value: "BRAND", label: t("kieu.BRAND") });
  const colorOptions = WORKING_LINK_OPTION_COLORS.map((c) => ({
    value: c,
    label: t(`mau.${c}`),
    leading: <span aria-hidden className={cn("inline-block size-3 rounded-sm border border-os-line", OPTION_COLOR_CLASS[c])} />,
  }));

  function addOption() {
    const color = WORKING_LINK_OPTION_COLORS[(options.length + 1) % WORKING_LINK_OPTION_COLORS.length];
    setOptions((list) => [...list, { id: newOptionId(), name: "", color }]);
  }

  function submit() {
    if (!name.trim()) {
      setError(t("loiCot.ten"));
      return;
    }
    if (hasOptions(type) && options.some((o) => !o.name.trim())) {
      setError(t("loiCot.luaChonTrong"));
      return;
    }
    const draft: WorkingLinkColumnDraft = { name, type, options: hasOptions(type) ? options.map((o) => ({ id: o.id, name: o.name, color: o.color })) : [] };
    start(async () => {
      try {
        if (column) {
          await api.update(column.id, draft);
          if (hidden !== column.hidden) await api.setHidden(column.id, hidden);
          toast.success(t("daLuuCot", { name: name.trim() }));
        } else {
          const created = await api.create(draft);
          if (hidden) await api.setHidden(created.id, true);
          toast.success(t("daThemCot", { name: name.trim() }));
        }
        onClose();
        router.refresh();
      } catch (err) {
        // Giữ nguyên hộp thoại + dữ liệu đã nhập.
        setError(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>{column ? t("suaCotTieuDe") : t("themCotTieuDe")}</DialogTitle>
          </DialogHeader>
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            className="space-y-4"
          >
            <Field label={t("tenCot")} required>
              {(id) => (
                <input
                  id={id}
                  value={name}
                  maxLength={COLUMN_NAME_MAX}
                  autoFocus
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  className={FORM_INPUT}
                />
              )}
            </Field>
            <Field label={t("kieuCot")} hint={locked ? t("cotHeThongKhongDoiKieu") : typeChanged ? t("doiKieuCanhBao") : undefined}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={type}
                  disabled={locked}
                  onChange={(v) => {
                    if (!isWorkingLinkColumnType(v)) return;
                    setType(v);
                    setError(null);
                  }}
                  options={typeOptions}
                />
              )}
            </Field>
            {hasOptions(type) && (
              <fieldset className="min-w-0">
                <legend className="mb-1 text-[12px] font-medium text-os-muted">{t("luaChon")}</legend>
                {options.length === 0 && <p className="mb-2 text-[12px] text-os-muted">{t("cotChuaCoLuaChon")}</p>}
                <ul className="space-y-1.5">
                  {options.map((o, i) => (
                    <li key={o.id} className="flex items-center gap-1.5">
                      <div className="w-[132px] shrink-0">
                        <CustomSelect
                          size="sm"
                          value={o.color}
                          onChange={(v) => setOptions((list) => list.map((x, j) => (j === i ? { ...x, color: v as WorkingLinkOptionColor } : x)))}
                          options={colorOptions}
                          aria-label={t("mauLuaChon", { name: o.name || "—" })}
                        />
                      </div>
                      <input
                        value={o.name}
                        maxLength={OPTION_NAME_MAX}
                        aria-label={t("tenLuaChon", { index: i + 1 })}
                        placeholder={t("tenLuaChonGoiY")}
                        onChange={(e) => {
                          const v = e.target.value;
                          setOptions((list) => list.map((x, j) => (j === i ? { ...x, name: v } : x)));
                          setError(null);
                        }}
                        className={cn(FORM_INPUT, "min-w-0 flex-1")}
                      />
                      <button
                        type="button"
                        disabled={!!o.key}
                        onClick={() => setOptions((list) => list.filter((_, j) => j !== i))}
                        aria-label={t("xoaLuaChon", { name: o.name || "—" })}
                        title={o.key ? t("luaChonHeThong") : t("xoa")}
                        className={cn(ICON_BUTTON, "hover:text-os-danger")}
                      >
                        {o.key ? <Lock size={14} aria-hidden /> : <Trash2 size={14} aria-hidden />}
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" onClick={addOption} className={cn(BUTTON_GHOST, "mt-2")}>
                  <Plus size={14} aria-hidden />
                  {t("themLuaChon")}
                </button>
              </fieldset>
            )}
            {sharedHide && (!column || canHideColumn(column)) && (
              <label className="flex items-center gap-2 text-[13px] text-os-ink">
                <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} className="size-4 accent-[var(--os-accent)]" />
                {t("anCotTrenBang")}
              </label>
            )}
            <p className="text-[12px] text-os-muted">{copy.appliesTo}</p>
            {error && (
              <p role="alert" className="text-[13px] text-os-danger">
                {error}
              </p>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              {column && !locked ? (
                <button type="button" onClick={() => setConfirmDelete(true)} disabled={pending} className={cn(BUTTON_GHOST, "text-os-danger")}>
                  <Trash2 size={14} aria-hidden />
                  {t("xoaCotNgan")}
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button type="button" onClick={onClose} disabled={pending} className={BUTTON_GHOST}>
                  {t("huy")}
                </button>
                <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
                  {pending ? t("dangLuu") : t("luu")}
                </button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <DeleteColumnConfirm api={api} copy={copy} column={confirmDelete ? column : null} onDone={() => setConfirmDelete(false)} onDeleted={onClose} />
    </>
  );
}
