"use client";

import "./clients-links.css";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { Archive, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { useClientsMainAction } from "@/components/clients/clients-nav";
import { LinkDetailDialog, LinkFormDialog, type WorkingLinkBoardCopy, type WorkingLinkRowApi } from "@/components/working-links/working-link-board";
import { CellView, StudioUrlCell } from "@/components/working-links/working-link-cells";
import { ColumnEditorDialog, ColumnsManagerDialog, type WorkingLinkColumnApi } from "@/components/working-links/working-link-columns";
import {
  createCustomerWorkingLink,
  deleteCustomerWorkingLink,
  listCustomerWorkingLinks,
  setCustomerWorkingLinkStatus,
  updateCustomerWorkingLink,
} from "@/actions/customer-working-links";
import {
  createWorkingLinkColumn,
  deleteWorkingLinkColumn,
  reorderWorkingLinkColumns,
  setWorkingLinkColumnHidden,
  updateWorkingLinkColumn,
} from "@/actions/customer-working-link-columns";
import { actionErrorMessage } from "@/lib/action-error";
import { columnByKey, hasOptions, optionByKey, type WorkingLinkColumn } from "@/lib/crm/customer-working-link-column-model";
import { isClosedRow, isHttpUrl, nextWorkingLinkStatus, rowCell } from "@/lib/crm/customer-working-link-model";
import {
  DEFAULT_STUDIO_QUERY,
  STUDIO_ALL,
  STUDIO_PAGE_SIZE,
  STUDIO_RELOAD_MAX,
  appendStudioRows,
  isStudioFiltered,
  studioVisibleColumns,
  type WorkingLinkStudioData,
  type WorkingLinkStudioPage,
  type WorkingLinkStudioQuery,
  type WorkingLinkStudioRow,
} from "@/lib/crm/customer-working-link-studio-model";
import { cn } from "@/lib/utils";

// Tab "Working link" của Client Studio V3 (OGS-359 · US3 — mockup Tab 3 Anna gửi 28/12, dựng trong thân tab của khung US0 OGS-356, CSS
// chung với Tab 1 OGS-357 — clients-links.css). Khách đang chọn ở ô Phạm vi → bảng link của khách đó; "Tất cả khách hàng" → bảng gộp link
// của mọi khách người xem thấy. Cột Khách hiện ở cả 2 chế độ.
//  - Đầu panel: "Working link" · "Hiển thị X / Y link · bản gốc không sao chép" (X = khớp tìm / lọc, Y = tổng người xem thấy) · ＋ Thêm link
//    (+ Sửa cột cho CEO / Quản lý — cột dùng chung mọi khách, giữ như OGS-271).
//  - Ô tìm không dấu (tên link, Type, tên khách) + lọc Type / Source / Status (mặc định Active) — chạy Ở MÁY CHỦ (listCustomerWorkingLinks),
//    nạp theo trang bằng "Tải thêm" (không âm thầm cắt dòng).
//  - OGS-431 (Anna 31/12): bảng mặc định 8 cột: Tên Working link · Khách · URL · Type · Source · Trạng thái · Created date · Thao tác (nút
//    Chi tiết). URL hiện icon + nhãn Drive / Sheet / Doc / Slides / Link như FIN (StudioUrlCell), bấm mở tab mới; Created date chỉ hiện ngày
//    (giờ VN) + người thêm. Ẩn / hiện cột vẫn qua Sửa cột (cấu hình chung, cột đang hiện chèn theo thứ tự cột). Điện thoại (≤ 600px): thẻ
//    .mobilecard, tên file đầy đủ.
//  - Chi tiết: tấm xem (có URL đầy đủ) + Sửa / Đóng – Mở lại / Xoá theo quyền máy chủ gửi. Thêm link ở Tất cả khách: ô Khách hàng bắt buộc.
// Bảng Working File của Tài chính / Nhân sự (OGS-302) KHÔNG dùng component này — vẫn là WorkingLinkBoard, giữ nguyên.

const DIALOG_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";

type DialogState =
  | { kind: "add" }
  | { kind: "edit"; row: WorkingLinkStudioRow }
  | { kind: "delete"; row: WorkingLinkStudioRow }
  | { kind: "detail"; row: WorkingLinkStudioRow }
  | { kind: "columns" }
  | { kind: "column"; columnId: string | null }
  | null;

export function ClientsLinksTab({ spaceId, hasCustomers, data }: { spaceId: string; hasCustomers: boolean; data: WorkingLinkStudioData }) {
  const t = useTranslations("components.clients.links");
  if (!hasCustomers) return <ScreenEmpty title={t("khongCoKhach")} />;
  return <LinksStudio key={data.scope?.id ?? "all"} spaceId={spaceId} initial={data} />;
}

function LinksStudio({ spaceId, initial }: { spaceId: string; initial: WorkingLinkStudioData }) {
  const t = useTranslations("components.clients.links");
  const tw = useTranslations("components.workingLinks");
  const scope = initial.scope;
  const customerId = scope?.id ?? null;
  const [page, setPage] = useState<WorkingLinkStudioPage>(initial);
  const [query, setQuery] = useState<WorkingLinkStudioQuery>(DEFAULT_STUDIO_QUERY);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, start] = useTransition();
  const req = useRef(0);
  const { columns } = page;

  const load = useCallback(
    async (q: WorkingLinkStudioQuery, opts: { cursor?: string | null; take?: number; append?: boolean } = {}) => {
      const id = ++req.current;
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      try {
        const res = await listCustomerWorkingLinks(spaceId, { customerId, query: q, cursor: opts.cursor ?? null, take: opts.take ?? STUDIO_PAGE_SIZE });
        if (id !== req.current) return;
        setPage((prev) => (opts.append ? { ...res, rows: appendStudioRows(prev.rows, res.rows) } : res));
      } catch (err) {
        if (id === req.current) toast.error(actionErrorMessage(err, t("khongTaiDuoc")));
      } finally {
        if (id === req.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [spaceId, customerId, t],
  );

  /** Nạp lại sau khi sửa: giữ bộ lọc + số dòng đang hiện. */
  const reload = useCallback(
    () => void load(query, { take: Math.min(Math.max(page.rows.length, STUDIO_PAGE_SIZE), STUDIO_RELOAD_MAX) }),
    [load, query, page.rows.length],
  );
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  // Sửa cột (hộp dùng chung gọi router.refresh) → máy chủ dựng lại trang → nạp lại theo bộ lọc đang chọn.
  const firstInitial = useRef(initial);
  useEffect(() => {
    if (initial !== firstInitial.current) reloadRef.current();
  }, [initial]);

  const apply = useCallback(
    (next: WorkingLinkStudioQuery) => {
      setQuery(next);
      void load(next);
    },
    [load],
  );

  // Ô tìm: chờ ngừng gõ 300ms rồi mới hỏi máy chủ.
  useEffect(() => {
    const q = search.trim();
    if (q === query.q) return;
    const timer = setTimeout(() => apply({ ...query, q }), 300);
    return () => clearTimeout(timer);
  }, [search, query, apply]);

  function clearFilters() {
    setSearch("");
    apply(DEFAULT_STUDIO_QUERY);
  }

  const openAdd = useCallback(() => {
    if (page.canAdd) setDialog({ kind: "add" });
  }, [page.canAdd]);
  useClientsMainAction("addLink", openAdd);

  const api = useMemo<WorkingLinkRowApi>(
    () => ({
      create: (draft, picked) => createCustomerWorkingLink(spaceId, customerId ?? picked ?? "", draft),
      update: (linkId, draft) => updateCustomerWorkingLink(spaceId, linkId, draft),
      setStatus: (linkId, status) => setCustomerWorkingLinkStatus(spaceId, linkId, status),
      remove: (linkId) => deleteCustomerWorkingLink(spaceId, linkId),
    }),
    [spaceId, customerId],
  );
  const columnApi = useMemo<WorkingLinkColumnApi>(
    () => ({
      create: (draft) => createWorkingLinkColumn(spaceId, draft),
      update: (columnId, draft) => updateWorkingLinkColumn(spaceId, columnId, draft),
      setHidden: (columnId, hidden) => setWorkingLinkColumnHidden(spaceId, columnId, hidden),
      reorder: (ids) => reorderWorkingLinkColumns(spaceId, ids),
      remove: (columnId) => deleteWorkingLinkColumn(spaceId, columnId),
    }),
    [spaceId],
  );
  const copy: WorkingLinkBoardCopy = {
    title: t("tieuDe"),
    description: t("moTa"),
    tableLabel: t("bang"),
    empty: t("chuaCoLink"),
    emptyHintAdd: t("chuaCoLinkGoiYThem"),
    emptyHint: t("chuaCoLinkGoiY"),
    truncated: t("gioiHan"),
    note: null,
    addTitle: t("themLink"),
    editTitle: t("suaLink"),
    deleteDescription: (name) => t("xoaMoTa", { name }),
    columns: { title: t("cotTieuDe"), description: t("cotMoTa"), deleteDescription: t("xoaCotMoTa"), appliesTo: t("apDungMoiKhach") },
  };

  const people = useMemo(() => new Map(page.people.map((p) => [p.id, p.name])), [page.people]);
  const statusCol = columnByKey(columns, "status");
  const typeCol = columns.find((c) => c.key === "type" && hasOptions(c.type)) ?? null;
  const sourceCol = columnByKey(columns, "source");
  const visible = studioVisibleColumns(columns);
  const typeVisible = !!typeCol && !typeCol.hidden;
  const sourceVisible = !!sourceCol && !sourceCol.hidden;
  const statusVisible = !!statusCol && !statusCol.hidden;

  function toggleStatus(row: WorkingLinkStudioRow) {
    const next = nextWorkingLinkStatus(row, columns);
    const label = optionByKey(statusCol, next)?.name ?? "";
    setBusyId(row.id);
    start(async () => {
      try {
        await api.setStatus(row.id, next);
        toast.success(tw("daDoiTrangThai", { name: row.name, status: label }));
        setDialog(null);
        reload();
      } catch (err) {
        toast.error(actionErrorMessage(err, tw("khongLuuDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  function remove(row: WorkingLinkStudioRow) {
    setBusyId(row.id);
    start(async () => {
      try {
        await api.remove(row.id);
        toast.success(tw("daXoa", { name: row.name }));
        setDialog(null);
        reload();
      } catch (err) {
        toast.error(actionErrorMessage(err, tw("khongXoaDuoc")));
      } finally {
        setBusyId(null);
      }
    });
  }

  async function copyLink(row: WorkingLinkStudioRow) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard");
      await navigator.clipboard.writeText(row.url);
      toast.success(tw("daChepLink", { name: row.name }));
    } catch {
      toast.error(tw("khongChepDuoc"));
    }
  }

  // ---------- Ô của bảng / thẻ ----------

  const typeChips = (r: WorkingLinkStudioRow): ReactNode => {
    if (!typeCol) return null;
    const v = r.cells[typeCol.id];
    const ids = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
    const opts = typeCol.options.filter((o) => ids.includes(o.id));
    if (opts.length === 0) return null;
    return opts.map((o) => (
      <span key={o.id} className="chip">
        {o.name}
      </span>
    ));
  };
  const sourceName = (r: WorkingLinkStudioRow): string | null =>
    sourceCol ? (sourceCol.options.find((o) => o.id === r.cells[sourceCol.id])?.name ?? null) : null;
  const statusChip = (r: WorkingLinkStudioRow): ReactNode => {
    if (!statusCol) return null;
    const opt = statusCol.options.find((o) => o.id === r.cells[statusCol.id]);
    if (!opt) return null;
    return <span className={cn("chip", opt.key === "active" && "activechip")}>{opt.name}</span>;
  };
  const dash = <span className="meta">—</span>;

  const header = (c: WorkingLinkColumn): string => (c.key === "name" ? t("cotTen") : c.key === "status" ? t("cotTrangThai") : c.name);
  const cell = (c: WorkingLinkColumn, r: WorkingLinkStudioRow): ReactNode => {
    if (c.key === "name") {
      return (
        <div className="namecell">
          <span className="initial" aria-hidden>
            ▣
          </span>
          <b>
            {isHttpUrl(r.url) ? (
              <a href={r.url} target="_blank" rel="noopener noreferrer" title={r.url} aria-label={tw("moFile", { name: r.name })}>
                {r.name}
              </a>
            ) : (
              r.name
            )}
          </b>
        </div>
      );
    }
    if (c.key === "url") return <StudioUrlCell url={r.url} rowName={r.name} />;
    if (c.key === "type" && hasOptions(c.type)) return <div className="chips">{typeChips(r) ?? dash}</div>;
    if (c.key === "source" && c.type === "SELECT") return sourceName(r) ?? dash;
    if (c.key === "status" && c.type === "SELECT") return statusChip(r) ?? dash;
    return <CellView column={c} value={rowCell(c, r)} rowName={r.name} people={people} createdByName={r.createdByName} />;
  };

  // ---------- Bố cục ----------

  const addButton = page.canAdd ? (
    <button type="button" className="mini primary" onClick={() => setDialog({ kind: "add" })} aria-haspopup="dialog" data-working-link-add>
      {t("themLinkNut")}
    </button>
  ) : null;
  const filtered = isStudioFiltered(query);
  const typeSelectValue = query.type === STUDIO_ALL || page.typeOptions.some((o) => o.id === query.type) ? query.type : STUDIO_ALL;
  const activeName = optionByKey(statusCol, "active")?.name ?? t("statusActive");
  const closedName = optionByKey(statusCol, "closed")?.name ?? t("statusClosed");

  let body: ReactNode;
  if (page.total === 0) {
    body = (
      <ScreenEmpty
        title={t("chuaCoLink")}
        hint={page.canAdd ? (scope ? t("chuaCoLinkGoiYThem") : t("chuaCoLinkGoiYThemTatCa")) : scope ? t("chuaCoLinkGoiY") : t("chuaCoLinkGoiYTatCa")}
        className="border-0 py-8"
      />
    );
  } else if (page.matched === 0) {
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
          <table aria-label={t("bang")} data-working-link-studio-table>
            <thead>
              <tr>
                {visible.map((c) => (
                  <ColumnHeads key={c.id} column={c} label={header(c)} customerLabel={t("cotKhach")} />
                ))}
                <th>{t("cotThaoTac")}</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((r) => (
                <tr key={r.id}>
                  {visible.map((c) => (
                    <RowCells key={c.id} isName={c.key === "name"} customerName={r.customerName}>
                      {cell(c, r)}
                    </RowCells>
                  ))}
                  <td className="act">
                    <button type="button" className="mini" onClick={() => setDialog({ kind: "detail", row: r })} aria-label={t("chiTietTen", { name: r.name })}>
                      {t("chiTiet")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mobilecards" role="group" aria-label={t("bang")} data-working-link-studio-cards>
          {page.rows.map((r) => {
            const source = sourceVisible ? sourceName(r) : null;
            return (
              <button key={r.id} type="button" className="mobilecard" onClick={() => setDialog({ kind: "detail", row: r })} aria-haspopup="dialog">
                <span className="initial" aria-hidden>
                  ▣
                </span>
                <span className="grow">
                  <b>{r.name}</b>
                  <span className="line">
                    {typeVisible && typeChips(r)}
                    <span className="meta">{source ? `${source} · ${r.customerName}` : r.customerName}</span>
                  </span>
                </span>
                {statusVisible && <span className="end">{statusChip(r)}</span>}
              </button>
            );
          })}
        </div>
        {page.nextCursor && (
          <div className="loadmore">
            <button type="button" className="mini" disabled={loadingMore} onClick={() => void load(query, { cursor: page.nextCursor, append: true })}>
              {loadingMore ? t("dangTaiThem") : t("taiThem")}
            </button>
          </div>
        )}
      </>
    );
  }

  const detailRow = dialog?.kind === "detail" ? dialog.row : null;
  const editingColumn = dialog?.kind === "column" && dialog.columnId ? (columns.find((c) => c.id === dialog.columnId) ?? null) : null;

  return (
    <div className="cslinks" data-working-link-studio>
      <section className="panel" aria-labelledby="clients-links-title">
        <div className="panelhead">
          <div>
            <h2 id="clients-links-title">{t("tieuDe")}</h2>
            <p className="sub" data-working-link-count>
              {t("studioSub", { x: page.matched, y: page.total })}
            </p>
          </div>
          {(addButton || page.canConfigure) && (
            <div className="acts">
              {page.canConfigure && (
                <button type="button" className="mini" onClick={() => setDialog({ kind: "columns" })} aria-haspopup="dialog">
                  {tw("suaCotNut")}
                </button>
              )}
              {addButton}
            </div>
          )}
        </div>

        <div className="filters" data-working-link-filters>
          <input
            type="search"
            className="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("timGoiY")}
            aria-label={t("tim")}
          />
          {typeCol && (
            <div className="fsel">
              <CustomSelect
                value={typeSelectValue}
                onChange={(v) => apply({ ...query, type: v || STUDIO_ALL })}
                options={[{ value: STUDIO_ALL, label: t("moiType") }, ...page.typeOptions.map((o) => ({ value: o.id, label: o.name }))]}
                aria-label={t("locType")}
              />
            </div>
          )}
          <div className="fsel">
            <CustomSelect
              value={query.source}
              onChange={(v) => apply({ ...query, source: v === "internal" || v === "external" ? v : STUDIO_ALL })}
              options={[
                { value: STUDIO_ALL, label: t("moiSource") },
                { value: "internal", label: t("sourceInternal") },
                { value: "external", label: t("sourceExternal") },
              ]}
              aria-label={t("locSource")}
            />
          </div>
          <div className="fsel">
            <CustomSelect
              value={query.status}
              onChange={(v) => apply({ ...query, status: v === "active" || v === "closed" ? v : STUDIO_ALL })}
              options={[
                { value: STUDIO_ALL, label: t("moiStatus") },
                { value: "active", label: activeName },
                { value: "closed", label: closedName },
              ]}
              aria-label={t("locStatus")}
            />
          </div>
        </div>

        {loading && (
          <div className="loadingbar" role="status">
            {t("dangTai")}
          </div>
        )}
        <div className="panelbody" aria-busy={loading}>
          {body}
        </div>
      </section>

      {(dialog?.kind === "add" || dialog?.kind === "edit") && (
        <LinkFormDialog
          api={api}
          copy={copy}
          columns={columns}
          people={page.people}
          row={dialog.kind === "edit" ? dialog.row : null}
          customers={dialog.kind === "add" && !scope ? initial.customers : undefined}
          onClose={() => setDialog(null)}
          onSaved={reload}
        />
      )}
      {detailRow && (
        <LinkDetailDialog
          row={detailRow}
          columns={columns.filter((c) => !c.hidden || c.key === "url" || c.type === "CREATED_TIME")}
          people={people}
          onCopy={() => void copyLink(detailRow)}
          onClose={() => setDialog(null)}
          extra={[{ key: "customer", label: t("cotKhach"), value: detailRow.customerName }]}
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

/** Tiêu đề 1 cột; sau cột Tên chèn cột Khách. */
function ColumnHeads({ column, label, customerLabel }: { column: WorkingLinkColumn; label: string; customerLabel: string }) {
  return (
    <>
      <th>{label}</th>
      {column.key === "name" && <th>{customerLabel}</th>}
    </>
  );
}

/** Ô 1 cột; sau ô Tên chèn ô Khách. */
function RowCells({ isName, customerName, children }: { isName: boolean; customerName: string; children: ReactNode }) {
  return (
    <>
      <td>{children}</td>
      {isName && <td>{customerName}</td>}
    </>
  );
}
