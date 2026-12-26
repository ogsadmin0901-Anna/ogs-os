"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, Columns3, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { CellInput, CellView } from "@/components/clients/clients-links-cells";
import { ColumnEditorDialog, ColumnsManagerDialog } from "@/components/clients/clients-links-columns";
import {
  createCustomerWorkingLink,
  deleteCustomerWorkingLink,
  setCustomerWorkingLinkStatus,
  updateCustomerWorkingLink,
} from "@/actions/customer-working-links";
import { actionErrorMessage } from "@/lib/action-error";
import { columnByKey, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import {
  defaultWorkingLinkFilter,
  draftFromRow,
  editableColumns,
  emptyWorkingLinkDraft,
  filterColumns,
  filterWorkingLinks,
  isClosedRow,
  isRequiredWorkingLinkColumn,
  isWorkingLinkFiltered,
  nextWorkingLinkStatus,
  rowCell,
  workingLinkErrors,
  type CustomerWorkingLinks,
  type WorkingLinkCellError,
  type WorkingLinkDraft,
  type WorkingLinkFilter,
  type WorkingLinkRow,
} from "@/lib/crm/customer-working-link-model";
import { cn } from "@/lib/utils";

// Tab "Working link" (OGS-271) của màn Khách hàng: link file làm việc (Drive, Sheet, Slides…) của khách đang chọn, như bảng "Working link"
// ở Notion OGS | Clients. Ô chọn Khách hàng (không có "Tất cả" — chưa chọn khách thì nhắc chọn). Cột linh hoạt như Notion (Anna bổ sung
// 26/12): mặc định Name · URL · Type · Source · Status · Created time; CEO / Manager thêm, đổi tên, đổi kiểu, ẩn, xoá, đổi thứ tự cột và sửa
// lựa chọn (nút "Sửa cột" hoặc bấm tiêu đề cột) — áp dụng mọi khách. Máy tính: bảng; điện thoại (< 768px): mỗi dòng 1 thẻ (ClientsTable).
// Mặc định ẩn dòng Closed. Nút Thêm / Sửa / Đổi trạng thái / Xoá chỉ hiện khi máy chủ cho phép (cờ canAdd / canEdit / canDelete) — máy chủ
// kiểm lại mỗi lượt.

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";
const ROW_ACTION =
  "inline-flex size-9 items-center justify-center rounded-lg border border-os-line bg-os-surface text-os-ink-soft hover:bg-os-page hover:text-os-ink disabled:cursor-not-allowed disabled:opacity-60 md:size-8";

/** Giá trị "tất cả" của các ô lọc. */
const ALL = "all";

export function ClientsLinksTab({
  spaceId,
  customers,
  data,
}: {
  spaceId: string;
  customers: readonly { id: string; name: string; code: string | null }[];
  /** null = chưa chọn khách. */
  data: CustomerWorkingLinks | null;
}) {
  const t = useTranslations("components.clients.links");
  if (customers.length === 0) return <ScreenEmpty title={t("khongCoKhach")} />;
  return (
    <div className="space-y-[var(--os-block-gap)]">
      <CustomerPicker spaceId={spaceId} tab="links" customers={customers} value={data?.customer.id ?? null} allowAll={false} />
      {data ? <LinksBody key={data.customer.id} spaceId={spaceId} data={data} /> : <ScreenEmpty title={t("chonKhach")} hint={t("chonKhachGoiY")} />}
    </div>
  );
}

type DialogState =
  | { kind: "add" }
  | { kind: "edit"; row: WorkingLinkRow }
  | { kind: "delete"; row: WorkingLinkRow }
  | { kind: "columns" }
  | { kind: "column"; columnId: string | null }
  | null;

function LinksBody({ spaceId, data }: { spaceId: string; data: CustomerWorkingLinks }) {
  const t = useTranslations("components.clients.links");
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

  const addButton = data.canAdd ? (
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
        await setCustomerWorkingLinkStatus(spaceId, row.id, next);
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
        await deleteCustomerWorkingLink(spaceId, row.id);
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

  const visibleCols = columns.filter((c) => !c.hidden);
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
    cell: (r) => <CellView column={c} value={rowCell(c, r)} rowName={r.name} people={people} createdByName={r.createdByName} />,
  }));
  const hasActions = data.rows.some((r) => r.canEdit || r.canDelete);
  if (hasActions) {
    tableColumns.push({
      key: "__actions",
      header: t("thaoTac"),
      cell: (r) => (
        <RowActions
          row={r}
          closed={isClosedRow(r, columns)}
          busy={busyId === r.id}
          onEdit={() => setDialog({ kind: "edit", row: r })}
          onToggle={() => toggleStatus(r)}
          onDelete={() => setDialog({ kind: "delete", row: r })}
        />
      ),
    });
  }
  // Lớp Tailwind phải là chữ cố định (không ghép chuỗi) để được sinh CSS.
  const minWidth = tableColumns.length <= 7 ? "min-w-[900px]" : tableColumns.length <= 10 ? "min-w-[1200px]" : "min-w-[1600px]";
  const editingColumn = dialog?.kind === "column" && dialog.columnId ? (columns.find((c) => c.id === dialog.columnId) ?? null) : null;
  const statusFiltered = !!statusCol && filter[statusCol.id] === activeOpt?.id;

  return (
    <>
      <ClientsCard
        title={t("tieuDe")}
        description={t("moTa")}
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
          <ScreenEmpty title={t("chuaCoLink")} hint={data.canAdd ? t("chuaCoLinkGoiYThem") : t("chuaCoLinkGoiY")} action={addButton} className="border-0 py-8" />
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
              <ClientsTable ariaLabel={t("bang")} columns={tableColumns} rows={shown} rowKey={(r) => r.id} minWidth={minWidth} />
            )}
            {data.truncated && <p className="text-[12px] text-os-muted">{t("gioiHan")}</p>}
          </div>
        )}
        <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuInternal")}</p>
      </ClientsCard>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <LinkFormDialog
          spaceId={spaceId}
          customerId={data.customer.id}
          columns={columns}
          people={data.people}
          row={dialog.kind === "edit" ? dialog.row : null}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "columns" && (
        <ColumnsManagerDialog
          spaceId={spaceId}
          columns={columns}
          onEdit={(c) => setDialog({ kind: "column", columnId: c.id })}
          onCreate={() => setDialog({ kind: "column", columnId: null })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "column" && (dialog.columnId === null || editingColumn) && (
        <ColumnEditorDialog key={dialog.columnId ?? "new"} spaceId={spaceId} column={editingColumn} onClose={() => setDialog(null)} />
      )}
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        variant="danger"
        title={t("xoaTieuDe")}
        description={dialog?.kind === "delete" ? t("xoaMoTa", { name: dialog.row.name }) : undefined}
        confirmLabel={t("xoa")}
        busy={dialog?.kind === "delete" && busyId === dialog.row.id}
        busyLabel={t("dangXoa")}
        onConfirm={() => dialog?.kind === "delete" && remove(dialog.row)}
        onCancel={() => setDialog(null)}
      />
    </>
  );
}

function RowActions({
  row,
  closed,
  busy,
  onEdit,
  onToggle,
  onDelete,
}: {
  row: WorkingLinkRow;
  closed: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("components.clients.links");
  if (!row.canEdit && !row.canDelete) return <span className="text-os-muted">—</span>;
  const toggleLabel = closed ? t("moLai") : t("dongLink");
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {row.canEdit && (
        <>
          <button type="button" onClick={onEdit} disabled={busy} aria-label={t("suaTen", { name: row.name })} title={t("sua")} className={ROW_ACTION}>
            <Pencil size={14} aria-hidden />
          </button>
          <button type="button" onClick={onToggle} disabled={busy} aria-label={`${toggleLabel}: ${row.name}`} title={toggleLabel} className={ROW_ACTION}>
            {closed ? <RotateCcw size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
          </button>
        </>
      )}
      {row.canDelete && (
        <button type="button" onClick={onDelete} disabled={busy} aria-label={t("xoaTen", { name: row.name })} title={t("xoa")} className={cn(ROW_ACTION, "hover:text-os-danger")}>
          <Trash2 size={14} aria-hidden />
        </button>
      )}
    </span>
  );
}

function LinkFormDialog({
  spaceId,
  customerId,
  columns,
  people,
  row,
  onClose,
}: {
  spaceId: string;
  customerId: string;
  columns: readonly WorkingLinkColumn[];
  people: readonly { id: string; name: string }[];
  row: WorkingLinkRow | null;
  onClose: () => void;
}) {
  const t = useTranslations("components.clients.links");
  const router = useRouter();
  const [draft, setDraft] = useState<WorkingLinkDraft>(() => (row ? draftFromRow(columns, row) : emptyWorkingLinkDraft(columns)));
  const [errors, setErrors] = useState<Record<string, WorkingLinkCellError>>({});
  const [pending, start] = useTransition();
  const fields = editableColumns(columns);
  const nameCol = columnByKey(columns, "name");
  const nameOf = () => (nameCol && typeof draft[nameCol.id] === "string" ? String(draft[nameCol.id]).trim() : "");

  function submit() {
    const found = workingLinkErrors(columns, draft);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    start(async () => {
      try {
        if (row) await updateCustomerWorkingLink(spaceId, row.id, draft);
        else await createCustomerWorkingLink(spaceId, customerId, draft);
        toast.success(row ? t("daLuu", { name: nameOf() }) : t("daThem", { name: nameOf() }));
        onClose();
        router.refresh();
      } catch (err) {
        // Giữ nguyên hộp thoại + dữ liệu đã nhập để sửa rồi lưu lại.
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{row ? t("suaLink") : t("themLink")}</DialogTitle>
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
            {fields.map((c) => (
              <CellInput
                key={c.id}
                column={c}
                value={draft[c.id]}
                required={isRequiredWorkingLinkColumn(c)}
                error={errors[c.id]}
                people={people}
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
