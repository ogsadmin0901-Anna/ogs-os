"use client";

import { useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Archive, Columns3, Copy, ExternalLink, Eye, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CUSTOM_SELECT_MENU_SELECTOR, CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { OverflowMenu, type OverflowMenuItem } from "@/components/os/overflow-menu";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { Field } from "@/components/clients/clients-form-ui";
import { CellInput, CellView, LinkKindIcon, OptionChip, StatusDot, type BrandChoice } from "@/components/working-links/working-link-cells";
import {
  ColumnEditorDialog,
  ColumnsManagerDialog,
  type WorkingLinkColumnApi,
  type WorkingLinkColumnCopy,
} from "@/components/working-links/working-link-columns";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import { columnByKey, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import {
  defaultWorkingLinkFilter,
  draftFromRow,
  editableColumns,
  emptyWorkingLinkDraft,
  filterColumns,
  filterWorkingLinks,
  isClosedRow,
  isHttpUrl,
  isRequiredWorkingLinkColumn,
  isWorkingLinkFiltered,
  mobileChipColumn,
  nextWorkingLinkStatus,
  rowCell,
  workingLinkErrors,
  WORKING_LINK_MSG,
  type WorkingLinkBoardData,
  type WorkingLinkCellError,
  type WorkingLinkDraft,
  type WorkingLinkFilter,
  type WorkingLinkRow,
} from "@/lib/crm/customer-working-link-model";
import { workingLinkKind } from "@/lib/crm/customer-working-link-kind-model";
import { cn } from "@/lib/utils";

// Bảng link file làm việc kiểu Notion — DÙNG CHUNG (OGS-302) cho tab "Working link" của Khách hàng (OGS-271) và tab "Working File" của
// Tài chính / Nhân sự. Bảng gọi truyền dữ liệu (`data` — máy chủ đã lọc theo quyền), action đã gắn sẵn khách / khu (`api`, `columnApi`) và
// chữ riêng (`copy`). Chữ chung: messages components.workingLinks.
// Cột linh hoạt như Notion: người có quyền (cờ canConfigure) thêm, đổi tên, đổi kiểu, ẩn, xoá, đổi thứ tự cột và sửa lựa chọn (nút "Sửa
// cột" hoặc bấm tiêu đề cột). Mặc định ẩn dòng Closed. Lọc theo mọi cột Select / Multi-select đang hiện.
// OGS-285 (chỉ đổi hiển thị, URL lưu giữ nguyên): máy tính vẫn là bảng, ô URL hiện icon + nhãn ngắn (Slides / Sheet / Docs / Drive / PDF /
// tên miền); điện thoại (< 768px): mỗi link 1 dòng gọn (LinkRows: icon loại, Name bấm mở link, chip Type / Nhóm, chấm Status — cột đang ẩn
// thì không hiện). Menu ⋯ mỗi link (LinkMenu): Copy link, Xem chi tiết (tấm chỉ đọc các cột đang hiện), Sửa, Đóng / Mở lại, Xoá.
// Sửa / Đổi trạng thái / Xoá chỉ hiện khi máy chủ cho phép (cờ canEdit / canDelete) — máy chủ kiểm lại mỗi lượt.

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";

/** Giá trị "tất cả" của các ô lọc. */
const ALL = "all";

/** Action thao tác DÒNG của 1 bảng (đã gắn sẵn khách / khu). */
export interface WorkingLinkRowApi {
  /** `customerId`: khách chọn ở ô Khách hàng của hộp Thêm (Client Studio · Tất cả khách — OGS-359); bảng khác bỏ qua. */
  create: (draft: WorkingLinkDraft, customerId?: string) => Promise<unknown>;
  update: (linkId: string, draft: WorkingLinkDraft) => Promise<void>;
  setStatus: (linkId: string, status: "active" | "closed") => Promise<void>;
  remove: (linkId: string) => Promise<void>;
}

/** Chữ riêng của từng bảng (đã dịch). */
export interface WorkingLinkBoardCopy {
  title: string;
  description: string;
  /** Tên bảng cho trình đọc màn hình. */
  tableLabel: string;
  empty: string;
  /** Gợi ý khi bảng trống mà người xem thêm được. */
  emptyHintAdd: string;
  /** Gợi ý khi bảng trống mà người xem không thêm được. */
  emptyHint: string;
  /** Câu báo đã cắt bớt dòng (quá 500). */
  truncated: string;
  /** Ghi chú cuối bảng (vd luật xem dòng Internal) — null = không có. */
  note: string | null;
  addTitle: string;
  editTitle: string;
  deleteDescription: (name: string) => string;
  columns: WorkingLinkColumnCopy;
}

type DialogState =
  | { kind: "add" }
  | { kind: "edit"; row: WorkingLinkRow }
  | { kind: "delete"; row: WorkingLinkRow }
  | { kind: "detail"; row: WorkingLinkRow }
  | { kind: "columns" }
  | { kind: "column"; columnId: string | null }
  | null;

/** Bảng link (máy tính: bảng; điện thoại: dòng gọn) + bộ lọc + các hộp Thêm / Sửa / Xem / Xoá / Sửa cột. */
export function WorkingLinkBoard({
  data,
  api,
  columnApi,
  copy,
  addRequest = 0,
  showAddButton = true,
}: {
  data: WorkingLinkBoardData;
  api: WorkingLinkRowApi;
  columnApi: WorkingLinkColumnApi;
  copy: WorkingLinkBoardCopy;
  /** OGS-356: số lần nút "Thêm" ở ngoài bảng (nút chính Client Studio) được bấm — mỗi lần tăng mở hộp Thêm (khi người xem thêm được). */
  addRequest?: number;
  /** Nút "Thêm" trong bảng (tắt khi đã có nút ở ngoài). */
  showAddButton?: boolean;
}) {
  const t = useTranslations("components.workingLinks");
  const router = useRouter();
  const { columns } = data;
  const [filter, setFilter] = useState<WorkingLinkFilter>(() => defaultWorkingLinkFilter(columns));
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, start] = useTransition();
  const shown = useMemo(() => filterWorkingLinks(data.rows, columns, filter), [data.rows, columns, filter]);
  const filtered = isWorkingLinkFiltered(filter, columns);
  const people = useMemo(() => new Map(data.people.map((p) => [p.id, p.name])), [data.people]);
  const statusCol = columnByKey(columns, "status");
  const activeOpt = optionByKey(statusCol, "active");
  const closedOpt = optionByKey(statusCol, "closed");

  useEffect(() => {
    if (addRequest > 0 && data.canAdd) setDialog({ kind: "add" });
  }, [addRequest, data.canAdd]);

  const addButton = data.canAdd && showAddButton ? (
    <button type="button" onClick={() => setDialog({ kind: "add" })} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
      <Plus size={14} aria-hidden />
      {t("them")}
    </button>
  ) : null;
  const columnsButton = data.canConfigure ? (
    <button type="button" onClick={() => setDialog({ kind: "columns" })} className={BUTTON_GHOST}>
      <Columns3 size={14} aria-hidden />
      {t("suaCotNut")}
    </button>
  ) : null;

  function toggleStatus(row: WorkingLinkRow) {
    const next = nextWorkingLinkStatus(row, columns);
    const label = (next === "closed" ? closedOpt?.name : activeOpt?.name) ?? "";
    setBusyId(row.id);
    start(async () => {
      try {
        await api.setStatus(row.id, next);
        toast.success(t("daDoiTrangThai", { name: row.name, status: label }));
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  function remove(row: WorkingLinkRow) {
    setBusyId(row.id);
    start(async () => {
      try {
        await api.remove(row.id);
        toast.success(t("daXoa", { name: row.name }));
        setDialog(null);
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  async function copyLink(row: WorkingLinkRow) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard");
      await navigator.clipboard.writeText(row.url);
      toast.success(t("daChepLink", { name: row.name }));
    } catch {
      toast.error(t("khongChepDuoc"));
    }
  }

  const visibleCols = columns.filter((c) => !c.hidden);
  // Cột URL đang ẩn → bấm Name để mở link (bảng máy tính; dòng gọn điện thoại luôn bấm Name được).
  const urlVisible = visibleCols.some((c) => c.key === "url");
  const menuFor = (r: WorkingLinkRow) => (
    <LinkMenu
      row={r}
      closed={isClosedRow(r, columns)}
      busy={busyId === r.id}
      onCopy={() => void copyLink(r)}
      onDetail={() => setDialog({ kind: "detail", row: r })}
      onEdit={() => setDialog({ kind: "edit", row: r })}
      onToggle={() => toggleStatus(r)}
      onDelete={() => setDialog({ kind: "delete", row: r })}
    />
  );
  const tableColumns: ClientsColumn<WorkingLinkRow>[] = visibleCols.map((c) => ({
    key: c.id,
    header: c.name,
    headerNode: data.canConfigure ? (
      <button
        type="button"
        onClick={() => setDialog({ kind: "column", columnId: c.id })}
        title={t("suaCot", { name: c.name })}
        className="-mx-1 rounded px-1 text-left font-medium hover:bg-os-page hover:text-os-ink"
      >
        {c.name}
      </button>
    ) : undefined,
    className: c.key === "name" ? "min-w-[160px]" : c.type === "TEXT" ? "min-w-[140px]" : undefined,
    numeric: c.type === "NUMBER",
    cell: (r) =>
      c.key === "name" && !urlVisible ? (
        <NameLink row={r} className="font-medium" />
      ) : (
        <CellView column={c} value={rowCell(c, r)} rowName={r.name} people={people} createdByName={r.createdByName} />
      ),
  }));
  tableColumns.push({
    key: "__actions",
    header: t("thaoTac"),
    headerNode: <span className="sr-only">{t("thaoTac")}</span>,
    className: "w-12",
    cell: menuFor,
  });
  // Lớp Tailwind phải là chữ cố định (không ghép chuỗi) để được sinh CSS.
  const minWidth = tableColumns.length <= 7 ? "min-w-[900px]" : tableColumns.length <= 10 ? "min-w-[1200px]" : "min-w-[1600px]";
  const editingColumn = dialog?.kind === "column" && dialog.columnId ? (columns.find((c) => c.id === dialog.columnId) ?? null) : null;
  const statusFiltered = !!statusCol && filter[statusCol.id] === activeOpt?.id;

  return (
    <>
      <ClientsCard
        title={copy.title}
        description={copy.description}
        action={
          columnsButton || (data.rows.length > 0 && addButton) ? (
            <>
              {columnsButton}
              {data.rows.length > 0 ? addButton : null}
            </>
          ) : null
        }
      >
        {data.rows.length === 0 ? (
          <ScreenEmpty title={copy.empty} hint={data.canAdd ? copy.emptyHintAdd : copy.emptyHint} action={addButton} className="border-0 py-8" />
        ) : (
          <div className="space-y-3">
            <div className={cn("flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)} data-working-link-filters>
              {filterColumns(columns).map((c) => (
                <MobileFilterCell key={c.id}>
                  <CustomSelect
                    variant="filter"
                    label={c.name}
                    allValue={ALL}
                    value={filter[c.id] && c.options.some((o) => o.id === filter[c.id]) ? filter[c.id] : ALL}
                    onChange={(v) => setFilter((f) => ({ ...f, [c.id]: v === ALL ? "" : v }))}
                    options={[{ value: ALL, label: t("tatCa") }, ...c.options.map((o) => ({ value: o.id, label: o.name }))]}
                    aria-label={t("locTheo", { column: c.name })}
                  />
                </MobileFilterCell>
              ))}
              <p className="text-[12px] text-os-muted max-sm:col-span-2 sm:ml-auto">{t("dangHien", { shown: shown.length, total: data.rows.length })}</p>
            </div>
            {shown.length === 0 ? (
              <ScreenNoResults
                title={t("khongKhop")}
                hint={statusFiltered && data.rows.some((r) => isClosedRow(r, columns)) ? t("khongKhopGoiYClosed", { status: statusCol?.name ?? "", closed: closedOpt?.name ?? "" }) : t("khongKhopGoiY")}
                onClear={filtered ? () => setFilter(defaultWorkingLinkFilter(columns)) : undefined}
                className="border-0"
              />
            ) : (
              <ClientsTable
                ariaLabel={copy.tableLabel}
                columns={tableColumns}
                rows={shown}
                rowKey={(r) => r.id}
                minWidth={minWidth}
                mobileList={<LinkRows rows={shown} columns={columns} menuFor={menuFor} label={copy.tableLabel} />}
              />
            )}
            {data.truncated && <p className="text-[12px] text-os-muted">{copy.truncated}</p>}
          </div>
        )}
        {copy.note && <p className="mt-3 text-[12px] text-os-muted">{copy.note}</p>}
      </ClientsCard>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <LinkFormDialog
          api={api}
          copy={copy}
          columns={columns}
          people={data.people}
          row={dialog.kind === "edit" ? dialog.row : null}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "detail" && (
        <LinkDetailDialog row={dialog.row} columns={visibleCols} people={people} onCopy={() => void copyLink(dialog.row)} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "columns" && (
        <ColumnsManagerDialog
          api={columnApi}
          copy={copy.columns}
          columns={columns}
          onEdit={(c) => setDialog({ kind: "column", columnId: c.id })}
          onCreate={() => setDialog({ kind: "column", columnId: null })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "column" && (dialog.columnId === null || editingColumn) && (
        <ColumnEditorDialog key={dialog.columnId ?? "new"} api={columnApi} copy={copy.columns} column={editingColumn} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        variant="danger"
        title={t("xoaTieuDe")}
        description={dialog?.kind === "delete" ? copy.deleteDescription(dialog.row.name) : undefined}
        confirmLabel={t("xoa")}
        busy={dialog?.kind === "delete" && busyId === dialog.row.id}
        busyLabel={t("dangXoa")}
        onConfirm={() => dialog?.kind === "delete" && remove(dialog.row)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}

/** Name bấm mở URL gốc ở tab mới (URL lỗi → chữ thường). */
function NameLink({ row, className }: { row: WorkingLinkRow; className?: string }) {
  const t = useTranslations("components.workingLinks");
  if (!isHttpUrl(row.url)) return <span className={cn("break-words text-os-ink", className)}>{row.name}</span>;
  return (
    <a
      href={row.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("moFile", { name: row.name })}
      title={row.url}
      className={cn("break-words text-os-ink underline-offset-2 hover:text-os-accent-ink hover:underline", className)}
    >
      {row.name}
    </a>
  );
}

/**
 * Dòng gọn trên điện thoại (OGS-285): icon loại link · Name (bấm mở link, tối đa 2 dòng) · chip Type (Working File: Nhóm) · chấm Status · ⋯.
 * Chip / chấm chỉ hiện khi cột đó đang hiện và là cột lựa chọn.
 */
function LinkRows({
  rows,
  columns,
  menuFor,
  label,
}: {
  rows: readonly WorkingLinkRow[];
  columns: readonly WorkingLinkColumn[];
  menuFor: (row: WorkingLinkRow) => ReactNode;
  label: string;
}) {
  const typeCol = mobileChipColumn(columns);
  const statusCol = columns.find((c) => c.key === "status" && !c.hidden && c.type === "SELECT") ?? null;
  return (
    <ul aria-label={label} className="divide-y divide-os-line-soft rounded-lg border border-os-line bg-os-surface" data-working-link-rows>
      {rows.map((r) => {
        const typeValue = typeCol ? rowCell(typeCol, r) : null;
        const typeIds = Array.isArray(typeValue) ? typeValue : typeof typeValue === "string" ? [typeValue] : [];
        const typeOpts = typeCol ? typeCol.options.filter((o) => typeIds.includes(o.id)) : [];
        const statusOpt = statusCol ? statusCol.options.find((o) => o.id === rowCell(statusCol, r)) : undefined;
        return (
          <li key={r.id} className="flex min-h-12 items-center gap-2 py-0.5 pl-3 pr-0.5">
            <LinkKindIcon kind={workingLinkKind(r.url).kind} size={16} />
            <NameLink row={r} className="line-clamp-2 min-w-0 flex-1 py-1 text-[14px] font-medium leading-snug" />
            {typeCol && typeOpts.length > 0 && (
              <span className="flex max-w-[96px] shrink-0 items-center gap-1" title={`${typeCol.name}: ${typeOpts.map((o) => o.name).join(", ")}`}>
                <OptionChip option={typeOpts[0]} className="min-w-0 text-[11px]" />
                {typeOpts.length > 1 && <span className="text-[11px] text-os-muted">+{typeOpts.length - 1}</span>}
              </span>
            )}
            {statusCol && statusOpt && <StatusDot option={statusOpt} column={statusCol.name} />}
            {menuFor(r)}
          </li>
        );
      })}
    </ul>
  );
}

/** Menu ⋯ của 1 link (máy tính + điện thoại): Copy link, Xem chi tiết, Sửa, Đóng / Mở lại, Xoá (theo quyền máy chủ gửi). */
function LinkMenu({
  row,
  closed,
  busy,
  onCopy,
  onDetail,
  onEdit,
  onToggle,
  onDelete,
}: {
  row: WorkingLinkRow;
  closed: boolean;
  busy: boolean;
  onCopy: () => void;
  onDetail: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("components.workingLinks");
  const items: OverflowMenuItem[] = [
    { key: "copy", label: t("copyLink"), icon: <Copy size={15} />, onSelect: onCopy },
    { key: "detail", label: t("xemChiTiet"), icon: <Eye size={15} />, onSelect: onDetail },
    { key: "edit", label: t("sua"), icon: <Pencil size={15} />, onSelect: onEdit, hidden: !row.canEdit, disabled: busy },
    {
      key: "toggle",
      label: closed ? t("moLai") : t("dongLink"),
      icon: closed ? <RotateCcw size={15} /> : <Archive size={15} />,
      onSelect: onToggle,
      hidden: !row.canEdit,
      disabled: busy,
    },
    { key: "delete", label: t("xoa"), icon: <Trash2 size={15} />, onSelect: onDelete, hidden: !row.canDelete, disabled: busy, danger: true },
  ];
  return <OverflowMenu items={items} label={t("thaoTacLink", { name: row.name })} triggerClassName="border-transparent bg-transparent hover:border-os-line" />;
}

/**
 * Tấm "Xem chi tiết" chỉ đọc (OGS-285): các cột đang hiện theo tuỳ chỉnh cột (tên cột mới nhất), URL hiện đủ chuỗi. OGS-359 (Client Studio,
 * tuỳ chọn — Working File không truyền): `extra` = dòng thêm đầu tấm (Khách), `actions` = nút Sửa / Đóng / Xoá ở chân tấm.
 * OGS-431 (FIN, tuỳ chọn): `brands` = id Brand → nhãn cho ô Brand; `label` = tên cột hiện (vd "Created date" thay tên lưu DB).
 */
export function LinkDetailDialog({
  row,
  columns,
  people,
  onCopy,
  onClose,
  extra,
  actions,
  brands,
  label,
}: {
  row: WorkingLinkRow;
  /** Cột đang hiện, đúng thứ tự. */
  columns: readonly WorkingLinkColumn[];
  people: ReadonlyMap<string, string>;
  onCopy: () => void;
  onClose: () => void;
  extra?: readonly { key: string; label: string; value: ReactNode }[];
  actions?: ReactNode;
  brands?: ReadonlyMap<string, string>;
  label?: (column: WorkingLinkColumn) => string;
}) {
  const t = useTranslations("components.workingLinks");
  const fields = columns.filter((c) => c.key !== "name");
  const kind = workingLinkKind(row.url).kind;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pr-6">
            <LinkKindIcon kind={kind} size={18} className="mt-0.5" />
            <span className="min-w-0 break-words">{row.name}</span>
          </DialogTitle>
        </DialogHeader>
        {fields.length === 0 && !extra?.length ? (
          <p className="text-[13px] text-os-muted">{t("chiTietTrong")}</p>
        ) : (
          <dl className="space-y-2.5 text-[13px]" data-working-link-detail>
            {extra?.map((f) => (
              <div key={f.key} className="grid grid-cols-[minmax(88px,32%)_1fr] items-start gap-3">
                <dt className="break-words text-os-muted">{f.label}</dt>
                <dd className="min-w-0 break-words text-os-ink">{f.value}</dd>
              </div>
            ))}
            {fields.map((c) => (
              <div key={c.id} className="grid grid-cols-[minmax(88px,32%)_1fr] items-start gap-3">
                <dt className="break-words text-os-muted">{label ? label(c) : c.name}</dt>
                <dd className="min-w-0 break-words text-os-ink">
                  <CellView column={c} value={rowCell(c, row)} rowName={row.name} people={people} createdByName={row.createdByName} brands={brands} full />
                </dd>
              </div>
            ))}
          </dl>
        )}
        <DialogFooter className={actions ? "flex-wrap gap-2" : undefined}>
          {actions}
          <button type="button" onClick={onCopy} className={BUTTON_GHOST}>
            <Copy size={14} aria-hidden />
            {t("copyLink")}
          </button>
          {isHttpUrl(row.url) && (
            <a href={row.url} target="_blank" rel="noopener noreferrer" className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              <ExternalLink size={14} aria-hidden />
              {t("moLink")}
            </a>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Phím Esc bấm khi danh sách chọn của CustomSelect đang mở (focus ở menu / ô tìm của menu / nút đang mở menu). */
function escapeFromSelectMenu(event: Event): boolean {
  const target = event.target;
  if (target instanceof Element && (target.closest(CUSTOM_SELECT_MENU_SELECTOR) || target.closest('[role="combobox"][aria-expanded="true"]'))) {
    return true;
  }
  return typeof document !== "undefined" && !!document.querySelector(CUSTOM_SELECT_MENU_SELECTOR);
}

/**
 * Hộp Thêm / Sửa link. OGS-359 (Client Studio, tuỳ chọn — Working File không truyền): `customers` = ô "Khách hàng" bắt buộc của hộp Thêm ở
 * chế độ Tất cả khách (chỉ khách được thêm link); `onSaved` = nạp lại bảng thay cho router.refresh.
 * OGS-396 (Working File Tài chính, tuỳ chọn — bảng khác không truyền): `newDefaults` = ô chọn sẵn của hộp Thêm (Type = Other);
 * `duplicateWarning` = câu cảnh báo URL trùng (không chặn lưu) theo URL đang nhập, null = không trùng.
 * OGS-431 (FIN, tuỳ chọn): `brands` = danh sách chọn của ô Brand.
 */
export function LinkFormDialog({
  api,
  copy,
  columns,
  people,
  row,
  onClose,
  customers,
  onSaved,
  newDefaults,
  duplicateWarning,
  brands,
}: {
  api: WorkingLinkRowApi;
  copy: WorkingLinkBoardCopy;
  columns: readonly WorkingLinkColumn[];
  people: readonly { id: string; name: string }[];
  row: WorkingLinkRow | null;
  onClose: () => void;
  customers?: readonly { id: string; name: string; code: string | null }[];
  onSaved?: () => void;
  newDefaults?: WorkingLinkDraft;
  duplicateWarning?: (url: string) => string | null;
  brands?: readonly BrandChoice[];
}) {
  const t = useTranslations("components.workingLinks");
  const router = useRouter();
  const [draft, setDraft] = useState<WorkingLinkDraft>(() =>
    row ? draftFromRow(columns, row) : { ...emptyWorkingLinkDraft(columns), ...(newDefaults ?? {}) },
  );
  const [errors, setErrors] = useState<Record<string, WorkingLinkCellError>>({});
  const [customerId, setCustomerId] = useState("");
  const [customerError, setCustomerError] = useState(false);
  const [pending, start] = useTransition();
  const fields = editableColumns(columns);
  const nameCol = columnByKey(columns, "name");
  const nameOf = () => (nameCol && typeof draft[nameCol.id] === "string" ? String(draft[nameCol.id]).trim() : "");
  const pickCustomer = !row && !!customers;
  const urlColumn = columnByKey(columns, "url");
  const warning = duplicateWarning && urlColumn && typeof draft[urlColumn.id] === "string" ? duplicateWarning(String(draft[urlColumn.id])) : null;

  function submit() {
    const found = workingLinkErrors(columns, draft);
    const noCustomer = pickCustomer && !customers.some((c) => c.id === customerId);
    if (Object.keys(found).length > 0 || noCustomer) {
      setErrors(found);
      setCustomerError(noCustomer);
      return;
    }
    start(async () => {
      try {
        if (row) await api.update(row.id, draft);
        else await api.create(draft, pickCustomer ? customerId : undefined);
        toast.success(row ? t("daLuu", { name: nameOf() }) : t("daThem", { name: nameOf() }));
        onClose();
        if (onSaved) onSaved();
        else router.refresh();
      } catch (err) {
        // Giữ nguyên hộp thoại + dữ liệu đã nhập để sửa rồi lưu lại.
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
        // OGS-359: URL trùng trong khách → báo thêm ngay dưới ô URL (toast tự tắt, dễ lỡ).
        const urlCol = columnByKey(columns, "url");
        if (urlCol && actionErrorSource(err) === WORKING_LINK_MSG.duplicate) setErrors((e) => ({ ...e, [urlCol.id]: "duplicate" }));
      }
    });
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open || pending) return;
        // Esc khi danh sách chọn (CustomSelect) đang mở → chỉ đóng danh sách, giữ hộp + phần đã nhập.
        if (details.reason === "escape-key" && escapeFromSelectMenu(details.event)) {
          details.cancel();
          return;
        }
        onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{row ? copy.editTitle : copy.addTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-4"
        >
          <div className="grid gap-3">
            {pickCustomer && (
              <Field label={t("khachHang")} required error={customerError ? t("loiKhachHang") : null}>
                {(id) => (
                  <CustomSelect
                    id={id}
                    value={customerId}
                    alwaysSearchable
                    onChange={(v) => {
                      setCustomerId(v);
                      setCustomerError(false);
                    }}
                    options={[
                      { value: "", label: t("chonKhachHang") },
                      ...customers.map((c) => ({ value: c.id, label: c.code ? `${c.name} · ${c.code}` : c.name, keywords: c.code ?? undefined })),
                    ]}
                  />
                )}
              </Field>
            )}
            {fields.map((c) => (
              <CellInput
                key={c.id}
                column={c}
                value={draft[c.id]}
                required={isRequiredWorkingLinkColumn(c)}
                error={errors[c.id]}
                people={people}
                brands={brands}
                autoFocus={c.key === "name"}
                onChange={(v) => {
                  setDraft((d) => ({ ...d, [c.id]: v }));
                  setErrors((e) => {
                    const next = { ...e };
                    delete next[c.id];
                    return next;
                  });
                }}
              />
            ))}
            {warning && (
              <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-800" data-working-link-duplicate>
                {warning}
              </p>
            )}
          </div>
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={pending} className={BUTTON_GHOST}>
              {t("huy")}
            </button>
            <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              {pending ? t("dangLuu") : t("luu")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
