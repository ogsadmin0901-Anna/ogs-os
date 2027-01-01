"use client";

import "../clients/clients-links.css";
import "../finance/fin-studio.css";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { Archive, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { LinkDetailDialog, LinkFormDialog, type WorkingLinkBoardCopy, type WorkingLinkRowApi } from "@/components/working-links/working-link-board";
import { CellView, StudioUrlCell, type BrandChoice } from "@/components/working-links/working-link-cells";
import { ColumnEditorDialog, type WorkingLinkColumnApi } from "@/components/working-links/working-link-columns";
import { createWorkingFile, deleteWorkingFile, setWorkingFileStatus, updateWorkingFile } from "@/actions/working-files";
import {
  createWorkingFileColumn,
  deleteWorkingFileColumn,
  reorderWorkingFileColumns,
  setWorkingFileColumnHidden,
  updateWorkingFileColumn,
} from "@/actions/working-file-columns";
import { actionErrorMessage } from "@/lib/action-error";
import { optionByKey, columnByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import { isClosedRow, nextWorkingLinkStatus, rowCell, type WorkingLinkBoardData, type WorkingLinkRow } from "@/lib/crm/customer-working-link-model";
import type { WorkingFileArea } from "@/lib/working-files/working-file-model";
import {
  DEFAULT_FIN_FILE_QUERY,
  FIN_BRAND_NONE,
  FIN_FILE_ALL,
  filterFinFiles,
  finBrandColumnOf,
  finBrandLabel,
  finBrandLabels,
  finBrandSelectOptions,
  finCreatedDay,
  finOrderedColumns,
  finRowBrandId,
  finRowSource,
  finRowStatus,
  finRowTypes,
  finTypeColumnOf,
  finTypeFilterOptions,
  finVisibleColumns,
  isFinAlwaysVisible,
  isFinFileFiltered,
  type FinBrandOption,
  type FinFileQuery,
  type StudioFileLayout,
} from "@/lib/working-files/fin-working-file-model";
import { cn } from "@/lib/utils";

// OGS-424 — bảng Working File kiểu FIN Studio V4 DÙNG CHUNG (tách từ fin-working-files-tab.tsx, OGS-396 / OGS-431) cho:
//  - Tài chính (/finance?tab=files): FinWorkingFilesTab — 7 cột có Brand, Xuất CSV, cảnh báo URL trùng (không chặn). Hành vi giữ nguyên.
//  - Nhân sự (/hr/files): PeopleWorkingFilesTab — 6 cột, không Brand, không Xuất CSV, link trùng máy chủ chặn.
// Phần khác nhau giữa 2 khu nằm trong `config` (khu, bố cục cột, màu Type, chữ, nút Xuất CSV, lưu cột theo người…). Bố cục + style như tab
// Working link của Client Studio V3 (clients-links.css trong khung `.cslinks`; phần riêng: fin-studio.css `.finfiles`).
//  - Đầu panel: "Working File" + mô tả · bên phải: Sửa cột · ＋ Thêm link · (Xuất CSV nếu có).
//  - Thanh lọc: ô tìm, Brand (chỉ khi khu có cột Brand), Type, Source, Status (mặc định Active) · bên phải "Đang hiện X/Y link".
//  - Bảng: cột mặc định theo `config.layout` — Name (1 dòng, tooltip) | Brand | URL (Drive / Sheet / Doc / Slides / Link, mở tab mới) | Type
//    (badge màu) | Source | Status | Created date (chỉ ngày + người thêm). Bấm dòng → tấm chi tiết (Sửa / Đóng – Mở lại / Xoá theo quyền máy
//    chủ gửi). Dòng đã lọc theo quyền ở máy chủ.
//  - Sửa cột: bật / tắt cột lưu THEO NGƯỜI (`config.saveColumns`), Khôi phục mặc định. CEO thêm / sửa / xoá cột (cả khu).
//  - Điện thoại (≤ 600px): thẻ .mobilecard (tên đầy đủ, Type, Brand · Source · ngày, Status).

const DIALOG_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";

type DialogState =
  | { kind: "add" }
  | { kind: "edit"; row: WorkingLinkRow }
  | { kind: "delete"; row: WorkingLinkRow }
  | { kind: "detail"; row: WorkingLinkRow }
  | { kind: "columns" }
  | { kind: "column"; columnId: string | null }
  | null;

/** Dữ liệu bảng (máy chủ đã lọc quyền): dòng + cột + cột đã bật của người xem + quyền sửa cấu trúc cột; Brand chỉ khu Tài chính. */
export interface StudioWorkingFilesData extends WorkingLinkBoardData {
  visible: string[] | null;
  canManageColumns: boolean;
  brands?: FinBrandOption[];
}

/** Phần khác nhau giữa các khu. Chữ đã dịch sẵn ở lớp bọc. */
export interface StudioWorkingFilesConfig {
  area: WorkingFileArea;
  layout: StudioFileLayout;
  /** Lớp màu badge của 1 lựa chọn Type. */
  typeTone: (optionId: string) => string;
  /** Type chọn sẵn ở form Thêm (id lựa chọn). */
  typeDefaultId: string;
  /** Link Xuất CSV theo bộ lọc; null = không có nút. */
  exportHref: ((q: FinFileQuery) => string) | null;
  /** Câu báo URL trùng trong form theo các dòng đang thấy; null = không trùng. */
  duplicateWarning: (url: string, rows: readonly WorkingLinkRow[], editingId: string | null) => string | null;
  /** Lưu cột đang bật của người xem (null = Khôi phục mặc định). */
  saveColumns: (ids: string[] | null) => Promise<void>;
  /** Cột không xoá được (ngoài cột hệ thống). */
  undeletable: (c: WorkingLinkColumn) => boolean;
  text: {
    description: string;
    columnsDescription: string;
    columnsAppliesTo: string;
    columnsDialogCeo: string;
    restored: string;
  };
}

export function StudioWorkingFilesTab({ data, config }: { data: StudioWorkingFilesData; config: StudioWorkingFilesConfig }) {
  const t = useTranslations("components.workingFiles.fin");
  const tf = useTranslations("components.workingFiles");
  const tw = useTranslations("components.workingLinks");
  const [query, setQuery] = useState<FinFileQuery>(DEFAULT_FIN_FILE_QUERY);
  const [visible, setVisible] = useState<string[] | null>(data.visible);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, start] = useTransition();

  const { area, layout } = config;
  const brands = useMemo(() => data.brands ?? [], [data.brands]);
  const columns = useMemo(() => finOrderedColumns(data.columns, layout), [data.columns, layout]);
  const shownCols = useMemo(() => finVisibleColumns(data.columns, visible, layout), [data.columns, visible, layout]);
  const rows = useMemo(() => filterFinFiles(data.rows, query, columns, layout), [data.rows, query, columns, layout]);
  const people = useMemo(() => new Map(data.people.map((p) => [p.id, p.name])), [data.people]);
  const typeCol = finTypeColumnOf(columns);
  const statusCol = columnByKey(columns, "status");
  const typeOptions = finTypeFilterOptions(columns);
  const visibleSet = new Set(shownCols.map((c) => c.id));
  const brandCol = finBrandColumnOf(columns);
  const brandLabels = useMemo(() => finBrandLabels(brands), [brands]);
  const brandFilterOptions = useMemo(() => finBrandSelectOptions(brands, null).concat(brands.filter((b) => b.archived)), [brands]);

  const api = useMemo<WorkingLinkRowApi>(
    () => ({
      create: (draft) => createWorkingFile(area, draft),
      update: (fileId, draft) => updateWorkingFile(area, fileId, draft),
      setStatus: (fileId, status) => setWorkingFileStatus(area, fileId, status),
      remove: (fileId) => deleteWorkingFile(area, fileId),
    }),
    [area],
  );
  const columnApi = useMemo<WorkingLinkColumnApi>(
    () => ({
      create: (draft) => createWorkingFileColumn(area, draft),
      update: (columnId, draft) => updateWorkingFileColumn(area, columnId, draft),
      setHidden: (columnId, hidden) => setWorkingFileColumnHidden(area, columnId, hidden),
      reorder: (ids) => reorderWorkingFileColumns(area, ids),
      remove: (columnId) => deleteWorkingFileColumn(area, columnId),
    }),
    [area],
  );
  const copy: WorkingLinkBoardCopy = {
    title: tf("tieuDe"),
    description: config.text.description,
    tableLabel: tf("bang"),
    empty: tf("chuaCoFile"),
    emptyHintAdd: t("chuaCoGoiYThem"),
    emptyHint: tf("chuaCoFileGoiY"),
    truncated: tf("gioiHan"),
    note: null,
    addTitle: tf("themFile"),
    editTitle: tf("suaFile"),
    deleteDescription: (name) => tf("xoaMoTa", { name }),
    columns: { title: tf("cotTieuDe"), description: config.text.columnsDescription, deleteDescription: tf("xoaCotMoTa"), appliesTo: config.text.columnsAppliesTo },
  };
  const newDefaults = typeCol && typeCol.options.some((o) => o.id === config.typeDefaultId) ? { [typeCol.id]: config.typeDefaultId } : undefined;
  const editingId = dialog?.kind === "edit" ? dialog.row.id : null;
  const brandChoices: BrandChoice[] = finBrandSelectOptions(brands, dialog?.kind === "edit" ? finRowBrandId(dialog.row, columns) : null).map((b) => ({
    id: b.id,
    label: finBrandLabel(b),
    archived: b.archived,
  }));
  const duplicateWarning = (url: string) => config.duplicateWarning(url, data.rows, editingId);

  // ---------- Thao tác dòng ----------

  function toggleStatus(row: WorkingLinkRow) {
    const next = nextWorkingLinkStatus(row, columns);
    const label = optionByKey(statusCol, next)?.name ?? "";
    setBusyId(row.id);
    start(async () => {
      try {
        await api.setStatus(row.id, next);
        toast.success(tw("daDoiTrangThai", { name: row.name, status: label }));
        setDialog(null);
      } catch (err) {
        toast.error(actionErrorMessage(err, tw("khongLuuDuoc")));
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
        toast.success(tw("daXoa", { name: row.name }));
        setDialog(null);
      } catch (err) {
        toast.error(actionErrorMessage(err, tw("khongXoaDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  async function copyLink(row: WorkingLinkRow) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard");
      await navigator.clipboard.writeText(row.url);
      toast.success(tw("daChepLink", { name: row.name }));
    } catch {
      toast.error(tw("khongChepDuoc"));
    }
  }

  // ---------- Ô ----------

  const dash = <span className="meta">—</span>;
  const typeChips = (r: WorkingLinkRow): ReactNode => {
    const types = finRowTypes(r, columns);
    if (types.length === 0) return null;
    return types.map((o) => (
      <span key={o.id} className={cn("chip", config.typeTone(o.id))}>
        {o.name}
      </span>
    ));
  };
  const sourceChip = (r: WorkingLinkRow): ReactNode => {
    const s = finRowSource(r, columns, layout);
    return s ? <span className={cn("chip", s.kind)}>{s.name}</span> : null;
  };
  const statusChip = (r: WorkingLinkRow): ReactNode => {
    const s = finRowStatus(r, columns);
    if (!s) return null;
    return <span className={cn("chip", s.kind === "active" ? "activechip" : s.kind === "closed" ? "closedchip" : "")}>{s.name}</span>;
  };
  const brandName = (r: WorkingLinkRow): string | null => {
    const id = finRowBrandId(r, columns);
    return id ? (brandLabels.get(id) ?? null) : null;
  };
  const createdCell = (r: WorkingLinkRow): ReactNode => (
    <div className="created">
      <b>{finCreatedDay(r.createdAt)}</b>
      <span className="meta">{r.createdByName ?? t("khongRoNguoiThem")}</span>
    </div>
  );
  const header = (c: WorkingLinkColumn): string => (c.type === "CREATED_TIME" ? t("cotCreated") : c.name);
  const cell = (c: WorkingLinkColumn, r: WorkingLinkRow): ReactNode => {
    if (c.key === "name") {
      return (
        <div className="namecell">
          <span className="initial" aria-hidden>
            ▣
          </span>
          <b title={r.name}>{r.name}</b>
        </div>
      );
    }
    if (c.key === "url") return <StudioUrlCell url={r.url} rowName={r.name} />;
    if (c.id === brandCol?.id) {
      const name = brandName(r);
      return name ? (
        <span className="brandcell" title={name}>
          {name}
        </span>
      ) : (
        dash
      );
    }
    if (c.id === typeCol?.id) return <div className="chips">{typeChips(r) ?? dash}</div>;
    if (c.id === layout.sourceColumnId && c.type === "SELECT") return sourceChip(r) ?? dash;
    if (c.key === "status" && c.type === "SELECT") return statusChip(r) ?? dash;
    if (c.type === "CREATED_TIME") return createdCell(r);
    return <CellView column={c} value={rowCell(c, r)} rowName={r.name} people={people} createdByName={r.createdByName} brands={brandLabels} />;
  };

  // ---------- Bố cục ----------

  const filtered = isFinFileFiltered(query);
  const activeName = optionByKey(statusCol, "active")?.name ?? t("statusActive");
  const closedName = optionByKey(statusCol, "closed")?.name ?? t("statusClosed");
  const clearFilters = () => setQuery(DEFAULT_FIN_FILE_QUERY);

  let body: ReactNode;
  if (data.rows.length === 0) {
    body = <ScreenEmpty title={tf("chuaCoFile")} hint={t("chuaCoGoiYThem")} className="border-0 py-8" />;
  } else if (rows.length === 0) {
    body = (
      <ScreenNoResults
        title={t("khongKhop")}
        hint={query.status === "active" ? t("khongKhopGoiYClosed", { closed: closedName }) : t("khongKhopGoiY")}
        onClear={filtered ? clearFilters : undefined}
        className="border-0"
      />
    );
  } else {
    body = (
      <>
        <div className="tablewrap">
          <table aria-label={tf("bang")} data-fin-files-table>
            <thead>
              <tr>
                {shownCols.map((c) => (
                  <th key={c.id}>{header(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-detail onClick={() => setDialog({ kind: "detail", row: r })}>
                  {shownCols.map((c, i) => (
                    <td key={c.id}>
                      {i === 0 ? (
                        <button
                          type="button"
                          className="sr-only"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDialog({ kind: "detail", row: r });
                          }}
                        >
                          {t("chiTietTen", { name: r.name })}
                        </button>
                      ) : null}
                      {cell(c, r)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mobilecards" role="group" aria-label={tf("bang")} data-fin-files-cards>
          {rows.map((r) => {
            const source = visibleSet.has(layout.sourceColumnId) ? finRowSource(r, columns, layout)?.name : null;
            const brand = brandCol && visibleSet.has(brandCol.id) ? brandName(r) : null;
            return (
              <button key={r.id} type="button" className="mobilecard" onClick={() => setDialog({ kind: "detail", row: r })} aria-haspopup="dialog">
                <span className="initial" aria-hidden>
                  ▣
                </span>
                <span className="grow">
                  <b>{r.name}</b>
                  <span className="line">
                    {typeCol && visibleSet.has(typeCol.id) && typeChips(r)}
                    <span className="meta">{[brand, source, finCreatedDay(r.createdAt)].filter(Boolean).join(" · ")}</span>
                  </span>
                </span>
                {statusCol && visibleSet.has(statusCol.id) && <span className="end">{statusChip(r)}</span>}
              </button>
            );
          })}
        </div>
      </>
    );
  }

  const detailRow = dialog?.kind === "detail" ? dialog.row : null;
  const editingColumn = dialog?.kind === "column" && dialog.columnId ? (columns.find((c) => c.id === dialog.columnId) ?? null) : null;

  return (
    <div className="cslinks finfiles" data-fin-files data-files-area={area}>
      <section className="panel" aria-labelledby="fin-files-title">
        <div className="panelhead">
          <div>
            <h2 id="fin-files-title">{tf("tieuDe")}</h2>
            <p className="sub">{config.text.description}</p>
          </div>
          <div className="acts">
            <button type="button" className="mini" onClick={() => setDialog({ kind: "columns" })} aria-haspopup="dialog" data-fin-files-columns>
              {tw("suaCotNut")}
            </button>
            {data.canAdd && (
              <button type="button" className="mini primary" onClick={() => setDialog({ kind: "add" })} aria-haspopup="dialog" data-working-link-add>
                {t("themLinkNut")}
              </button>
            )}
            {config.exportHref && (
              <a className="mini" href={config.exportHref(query)} download data-fin-files-export>
                {t("xuatCsv")}
              </a>
            )}
          </div>
        </div>

        <div className="filters" data-fin-files-filters>
          <input
            type="search"
            className="search"
            value={query.q}
            onChange={(e) => setQuery((q) => ({ ...q, q: e.target.value }))}
            placeholder={t("timGoiY")}
            aria-label={t("tim")}
          />
          {brandCol && (
            <div className="fsel" data-fin-files-brand-filter>
              <CustomSelect
                value={query.brand === FIN_FILE_ALL || query.brand === FIN_BRAND_NONE || brandLabels.has(query.brand) ? query.brand : FIN_FILE_ALL}
                onChange={(v) => setQuery((q) => ({ ...q, brand: v || FIN_FILE_ALL }))}
                options={[
                  { value: FIN_FILE_ALL, label: t("moiBrand") },
                  { value: FIN_BRAND_NONE, label: t("chuaGanBrand") },
                  ...brandFilterOptions.map((b) => ({ value: b.id, label: finBrandLabel(b) })),
                ]}
                aria-label={t("locBrand")}
                alwaysSearchable
              />
            </div>
          )}
          {typeCol && (
            <div className="fsel">
              <CustomSelect
                value={query.type === FIN_FILE_ALL || typeOptions.some((o) => o.id === query.type) ? query.type : FIN_FILE_ALL}
                onChange={(v) => setQuery((q) => ({ ...q, type: v || FIN_FILE_ALL }))}
                options={[{ value: FIN_FILE_ALL, label: t("moiType") }, ...typeOptions.map((o) => ({ value: o.id, label: o.name }))]}
                aria-label={t("locType")}
              />
            </div>
          )}
          <div className="fsel">
            <CustomSelect
              value={query.source}
              onChange={(v) => setQuery((q) => ({ ...q, source: v === "internal" || v === "external" ? v : FIN_FILE_ALL }))}
              options={[
                { value: FIN_FILE_ALL, label: t("moiSource") },
                { value: "internal", label: t("sourceInternal") },
                { value: "external", label: t("sourceExternal") },
              ]}
              aria-label={t("locSource")}
            />
          </div>
          <div className="fsel">
            <CustomSelect
              value={query.status}
              onChange={(v) => setQuery((q) => ({ ...q, status: v === "active" || v === "closed" ? v : FIN_FILE_ALL }))}
              options={[
                { value: FIN_FILE_ALL, label: t("moiStatus") },
                { value: "active", label: activeName },
                { value: "closed", label: closedName },
              ]}
              aria-label={t("locStatus")}
            />
          </div>
          <span className="count" role="status" data-fin-files-count>
            {t("dangHien", { x: rows.length, y: data.rows.length })}
          </span>
        </div>

        <div className="panelbody">{body}</div>
      </section>
      {data.truncated && <div className="viewnote">{tf("gioiHan")}</div>}

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <LinkFormDialog
          api={api}
          copy={copy}
          columns={columns}
          people={data.people}
          row={dialog.kind === "edit" ? dialog.row : null}
          onClose={() => setDialog(null)}
          newDefaults={newDefaults}
          duplicateWarning={duplicateWarning}
          brands={brandChoices}
        />
      )}
      {detailRow && (
        <LinkDetailDialog
          row={detailRow}
          columns={columns}
          people={people}
          brands={brandLabels}
          label={header}
          onCopy={() => void copyLink(detailRow)}
          onClose={() => setDialog(null)}
          actions={
            detailRow.canEdit || detailRow.canDelete ? (
              <>
                {detailRow.canEdit && (
                  <button type="button" className={DIALOG_BUTTON} disabled={busyId === detailRow.id} onClick={() => setDialog({ kind: "edit", row: detailRow })}>
                    <Pencil size={14} aria-hidden />
                    {tw("sua")}
                  </button>
                )}
                {detailRow.canEdit && (
                  <button type="button" className={DIALOG_BUTTON} disabled={busyId === detailRow.id} onClick={() => toggleStatus(detailRow)}>
                    {isClosedRow(detailRow, columns) ? <RotateCcw size={14} aria-hidden /> : <Archive size={14} aria-hidden />}
                    {isClosedRow(detailRow, columns) ? tw("moLai") : tw("dongLink")}
                  </button>
                )}
                {detailRow.canDelete && (
                  <button
                    type="button"
                    className={cn(DIALOG_BUTTON, "text-os-danger")}
                    disabled={busyId === detailRow.id}
                    onClick={() => setDialog({ kind: "delete", row: detailRow })}
                  >
                    <Trash2 size={14} aria-hidden />
                    {tw("xoa")}
                  </button>
                )}
              </>
            ) : undefined
          }
        />
      )}
      {dialog?.kind === "columns" && (
        <FinColumnsDialog
          columns={columns}
          visible={visible}
          layout={layout}
          save={config.saveColumns}
          text={config.text}
          canManage={data.canManageColumns}
          onChange={setVisible}
          onEdit={(c) => setDialog({ kind: "column", columnId: c.id })}
          onCreate={() => setDialog({ kind: "column", columnId: null })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "column" && data.canManageColumns && (dialog.columnId === null || editingColumn) && (
        <ColumnEditorDialog
          key={dialog.columnId ?? "new"}
          api={columnApi}
          copy={copy.columns}
          column={editingColumn}
          onClose={() => setDialog({ kind: "columns" })}
          sharedHide={false}
          undeletable={config.undeletable}
        />
      )}
      <ConfirmDialog
        open={dialog?.kind === "delete"}
        variant="danger"
        title={tw("xoaTieuDe")}
        description={dialog?.kind === "delete" ? copy.deleteDescription(dialog.row.name) : undefined}
        confirmLabel={tw("xoa")}
        busy={dialog?.kind === "delete" && busyId === dialog.row.id}
        busyLabel={tw("dangXoa")}
        onConfirm={() => dialog?.kind === "delete" && remove(dialog.row)}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}

/** Sửa cột: bật / tắt cột cho RIÊNG người xem (lưu ngay), Khôi phục mặc định; CEO thêm / sửa / xoá cột (cả khu). */
function FinColumnsDialog({
  columns,
  visible,
  layout,
  save: saveColumns,
  text,
  canManage,
  onChange,
  onEdit,
  onCreate,
  onClose,
}: {
  columns: readonly WorkingLinkColumn[];
  visible: string[] | null;
  layout: StudioFileLayout;
  save: (ids: string[] | null) => Promise<void>;
  text: StudioWorkingFilesConfig["text"];
  canManage: boolean;
  onChange: (next: string[] | null) => void;
  onEdit: (column: WorkingLinkColumn) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("components.workingFiles.fin");
  const tw = useTranslations("components.workingLinks");
  const [busy, setBusy] = useState(false);
  const on = new Set(finVisibleColumns(columns, visible, layout).map((c) => c.id));
  const isDefault = visible === null;

  function save(next: string[] | null) {
    const before = visible;
    onChange(next);
    setBusy(true);
    saveColumns(next)
      .then(() => {
        if (next === null) toast.success(text.restored);
      })
      .catch((err: unknown) => {
        onChange(before);
        toast.error(actionErrorMessage(err, tw("khongLuuDuoc")));
      })
      .finally(() => setBusy(false));
  }

  function toggle(c: WorkingLinkColumn) {
    const next = columns.filter((x) => (x.id === c.id ? !on.has(x.id) : on.has(x.id))).map((x) => x.id);
    save(next);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>{t("suaCotTieuDe")}</DialogTitle>
        </DialogHeader>
        <p className="text-[13px] text-os-muted">{canManage ? text.columnsDialogCeo : t("suaCotMoTa")}</p>
        <ul className="divide-y divide-os-line-soft rounded-lg border border-os-line" aria-label={t("suaCotTieuDe")} data-fin-columns-list>
          {columns.map((c) => {
            const locked = isFinAlwaysVisible(c);
            const checked = on.has(c.id);
            return (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2">
                <label className={cn("flex min-w-0 flex-1 items-center gap-2 text-[13px] text-os-ink", locked && "text-os-muted")}>
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--os-accent)]"
                    checked={checked}
                    disabled={busy || locked}
                    onChange={() => toggle(c)}
                    data-fin-column-toggle={c.id}
                  />
                  <span className="min-w-0 truncate">{c.type === "CREATED_TIME" ? t("cotCreated") : c.name}</span>
                  {!layout.defaultColumnIds.includes(c.id) && <span className="text-[11px] text-os-muted">{t("cotTuThem")}</span>}
                </label>
                {canManage && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEdit(c)}
                    aria-label={tw("suaCot", { name: c.name })}
                    title={tw("sua")}
                    className="inline-flex size-8 items-center justify-center rounded-lg border border-os-line bg-os-surface text-os-ink-soft hover:bg-os-page hover:text-os-ink disabled:opacity-40"
                  >
                    <Pencil size={14} aria-hidden />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-2">
            <button type="button" onClick={() => save(null)} disabled={busy || isDefault} className={DIALOG_BUTTON} data-fin-columns-reset>
              <RotateCcw size={14} aria-hidden />
              {t("khoiPhucMacDinh")}
            </button>
            {canManage && (
              <button type="button" onClick={onCreate} disabled={busy} className={DIALOG_BUTTON}>
                <Plus size={14} aria-hidden />
                {tw("themCot")}
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} disabled={busy} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
            {tw("xong")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
