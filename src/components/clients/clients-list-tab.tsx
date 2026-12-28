"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Download, Plus, Search, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { CustomSelect } from "@/components/custom-select";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { ClientTag, ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { ClientsExportDialog } from "@/components/clients/clients-export-dialog";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { BulkCustomerDeleteFlow, ClientDeleteFlow, type ClientDeleteTarget } from "@/components/clients/client-delete-flow";
import { CLIENT_STATUSES } from "@/lib/crm/client-status-model";
import {
  DEFAULT_CLIENT_LIST_STATUS,
  TRACKING_STATUS_FILTER,
  clientRowHref,
  clientStatusTone,
  CLIENTS_CREATE_PARAM,
  clientsCreateHref,
  filterClientRows,
  isClientListFiltered,
  isClientSortKey,
  nextClientSort,
  parseClientListStatus,
  sortClientRows,
  type ClientListFilter,
  type ClientListRow,
  type ClientListSort,
  type ClientsViewerKind,
} from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";
import { ClientCreateStudio } from "@/components/create-studio/client-create-studio";
import { ProjectCreateStudio } from "@/components/create-studio/project-create-studio";

// Tab Danh sách (OGS-247, Mockup Phần 1 + Anna chốt 24/12): nút "+ Tạo khách hàng" (CEO, Commercial Manager), ô Tìm, nút Xuất Excel, bảng
// 4 cột Khách · Mã · Trạng thái · PIC; bấm dòng mở trang Nhãn hàng của khách. Dưới thẻ: dòng "Đang xem: …" theo vai.
// OGS-264: ô chọn Trạng thái cạnh ô Tìm (lọc chung với ô Tìm). Đang tìm / lọc → dòng đếm thêm "· đang hiện n", Xuất Excel chỉ xuất các
// khách đang hiện (chưa lọc → toàn bộ khách trong phạm vi như cũ). Điện thoại (OGS-261): ô Tìm 1 hàng, ô Trạng thái hàng dưới, Xuất Excel /
// Tạo khách hàng ở hàng cuối bên phải.
// OGS-299: bảng cột gọn — Khách (tên đậm, mã CUS nhỏ xám ngay dưới) · Trạng thái · PIC; máy tính thêm Ngành · Số nhãn · Dự án đang chạy.
// Tiêu đề cột dính khi cuộn, bấm tiêu đề để sắp xếp (lần 1 tăng, lần 2 giảm). Ô Trạng thái mặc định "Đang theo dõi" (ẩn Ngưng hoạt động / Đã
// hủy); chưa bấm cột nào thì Ngưng hoạt động / Đã hủy xếp cuối.
// OGS-299 (Anna chốt 26/12 18:56): Xuất Excel mở hộp chọn cột + trạng thái khách (clients-export-dialog.tsx), không còn xuất thẳng theo
// ô Trạng thái của bảng.
// OGS-322: CEO V6.3 (canDelete — máy chủ kiểm lại) có thêm ô chọn đầu dòng (chọn nhiều → thanh "Xoá n khách") và nút ⋯ cuối dòng (Xoá khách
// hàng). Người khác không thấy ô chọn / nút.
// OGS-367: cờ createStudio.client bật (createStudio) → nút "+ Tạo khách hàng" mở drawer Create Studio (ClientCreateStudio) thay vì sang trang
// /customers/new; autoCreate (?create=1 — từ /customers/new) mở sẵn drawer rồi bỏ tham số khỏi URL. Tắt cờ → link trang cũ như trước.
// OGS-368: canCreateProject (CEO / Finance + cờ createStudio.project) → nút "+ Tạo dự án" mở drawer Tạo dự án (ProjectCreateStudio, crumb
// «Client Studio / Tạo dự án») — dự án khách cấp PRJ theo báo giá CEO đã duyệt + email khách đồng ý.

const GHOST =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink transition-colors hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";

export function ClientsListTab({
  spaceId,
  spaceKey,
  rows,
  viewerKind,
  meName,
  canCreate,
  createStudio = false,
  autoCreate = false,
  canExport,
  canDelete = false,
  canCreateProject = false,
}: {
  spaceId: string;
  spaceKey: string;
  rows: readonly ClientListRow[];
  viewerKind: ClientsViewerKind;
  meName: string;
  canCreate: boolean;
  /** OGS-367: cờ createStudio.client — nút Tạo mở drawer. */
  createStudio?: boolean;
  /** OGS-367: mở sẵn drawer (đến từ /customers/new). */
  autoCreate?: boolean;
  canExport: boolean;
  /** OGS-322: CEO V6.3 — ô chọn + nút Xoá khách. */
  canDelete?: boolean;
  /** OGS-368: nút Tạo dự án (CEO / Finance, cờ createStudio.project). */
  canCreateProject?: boolean;
}) {
  const t = useTranslations("components.clients.list");
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleting, setDeleting] = useState<ClientDeleteTarget | null>(null);
  const tStatus = useTranslations("common.clientStatus");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<ClientListFilter["status"]>(DEFAULT_CLIENT_LIST_STATUS);
  const [sort, setSort] = useState<ClientListSort>(null);
  const [createOpen, setCreateOpen] = useState(() => createStudio && canCreate && autoCreate);
  // ?create=1 chỉ để mở sẵn 1 lần — bỏ khỏi URL (không tải lại trang) để tải lại / quay lại không mở drawer lần nữa.
  useEffect(() => {
    if (!autoCreate) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CLIENTS_CREATE_PARAM)) return;
    url.searchParams.delete(CLIENTS_CREATE_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [autoCreate]);
  const [exportOpen, setExportOpen] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const filter: ClientListFilter = { query, status };
  const filtered = isClientListFiltered(filter);
  const shown = useMemo(() => sortClientRows(filterClientRows(rows, { query, status }), sort), [rows, query, status, sort]);
  const statusOptions = [
    { value: "", label: t("tatCaTrangThai") },
    { value: TRACKING_STATUS_FILTER, label: t("dangTheoDoi") },
    ...CLIENT_STATUSES.map((s) => ({ value: s, label: tStatus(s) })),
  ];
  // Xoá bộ lọc (khi không khách nào khớp) → hiện tất cả khách.
  const clearFilters = () => {
    setQuery("");
    setStatus("");
  };
  const onSort = (key: string) => {
    if (isClientSortKey(key)) setSort((cur) => nextClientSort(cur, key));
  };

  const dash = <span className="text-os-muted">—</span>;
  const nameColumn = (max?: string): ClientsColumn<ClientListRow> => ({
    key: "name",
    header: t("khach"),
    sortable: true,
    cell: (r) => (
      <span className={cn("block min-w-0 leading-tight", max)}>
        <span className="block truncate text-[14px] font-semibold text-os-ink" title={r.name}>
          {r.name}
        </span>
        <span className="mt-0.5 block truncate text-[12px] text-os-muted">{r.code ?? "—"}</span>
      </span>
    ),
  });
  const statusColumn: ClientsColumn<ClientListRow> = {
    key: "status",
    header: t("trangThai"),
    sortable: true,
    cell: (r) => <ClientTag tone={clientStatusTone(r.status)}>{tStatus(r.status)}</ClientTag>,
  };
  const picCell = (r: ClientListRow, max: string) =>
    r.pic ? (
      <span className={cn("block truncate", max)} title={r.pic.name}>
        {r.pic.name}
      </span>
    ) : (
      dash
    );
  // Máy tính: không cuộn ngang (tiêu đề dính) nên bảng phải tự co: ô Khách chiếm phần còn lại và cắt "…" (w-full max-w-0), các cột khác
  // không xuống dòng và có bề rộng tối đa. 768–1279px (tablet menu icon, laptop menu 248px) chỉ còn ~600–670px → ẩn cột Ngành, PIC hẹp hơn,
  // tiêu đề cột số xuống dòng; từ 1280px hiện đủ 6 cột.
  const columns: ClientsColumn<ClientListRow>[] = [
    { ...nameColumn(), className: "w-full max-w-0" },
    { ...statusColumn, className: "whitespace-nowrap" },
    { key: "pic", header: t("pic"), sortable: true, className: "whitespace-nowrap", cell: (r) => picCell(r, "max-w-[120px] xl:max-w-[180px]") },
    {
      key: "industry",
      header: t("nganh"),
      sortable: true,
      className: "hidden whitespace-nowrap xl:table-cell",
      cell: (r) =>
        r.industries.length > 0 ? (
          <span className="block max-w-[200px] truncate" title={r.industries.join(", ")}>
            {r.industries.join(", ")}
          </span>
        ) : (
          dash
        ),
    },
    { key: "brands", header: t("soNhan"), sortable: true, numeric: true, wrapHeader: true, className: "whitespace-nowrap", cell: (r) => r.brandCount },
    {
      key: "projects",
      header: t("soDuAnDangChay"),
      sortable: true,
      numeric: true,
      wrapHeader: true,
      className: "whitespace-nowrap",
      cell: (r) => r.runningProjectCount,
    },
  ];
  // OGS-322: nút ⋯ cuối dòng (chỉ CEO V6.3). Bọc ngăn bấm lan lên dòng (menu portal vẫn nổi bọt theo cây React).
  const actionsColumn: ClientsColumn<ClientListRow> = {
    key: "actions",
    header: t("thaoTac"),
    className: "w-10 whitespace-nowrap text-right",
    cell: (r) => (
      <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
        <OverflowMenu
          label={t("thaoTacVoi", { name: r.name })}
          triggerClassName="md:h-7 md:w-7 h-9 w-9"
          items={[
            {
              key: "delete",
              label: t("xoaKhachHang"),
              icon: <Trash2 size={15} />,
              danger: true,
              onSelect: () => setDeleting({ kind: "customer", id: r.id, name: r.name, code: r.code }),
            },
          ]}
        />
      </span>
    ),
  };
  if (canDelete) columns.push(actionsColumn);
  // Điện thoại: 3 cột vừa khít 390px — Khách chiếm phần còn lại (cắt "…"), PIC tối đa ~80px.
  const compactColumns: ClientsColumn<ClientListRow>[] = [
    nameColumn(),
    statusColumn,
    { key: "pic", header: t("pic"), sortable: true, cell: (r) => picCell(r, "max-w-[80px]") },
    ...(canDelete ? [actionsColumn] : []),
  ];

  // Chọn nhiều (CEO V6.3): chỉ trong các khách đang hiện; khách không còn trong danh sách tự rơi khỏi lựa chọn.
  const shownIds = shown.map((r) => r.id);
  const picked = rows.filter((r) => selected.has(r.id));
  const allShownPicked = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const leading = canDelete
    ? {
        header: (
          <input
            type="checkbox"
            className="h-4 w-4 cursor-pointer accent-[var(--os-accent)]"
            checked={allShownPicked}
            onChange={() => setSelected(allShownPicked ? new Set() : new Set(shownIds))}
            aria-label={t("chonTatCaDangHien")}
          />
        ),
        cell: (r: ClientListRow) => (
          <input
            type="checkbox"
            className="h-4 w-4 cursor-pointer accent-[var(--os-accent)]"
            checked={selected.has(r.id)}
            onChange={() => toggle(r.id)}
            aria-label={t("chonKhach", { name: r.name })}
          />
        ),
      }
    : undefined;

  const createLink = (className?: string) =>
    createStudio ? (
      <button type="button" onClick={() => setCreateOpen(true)} aria-haspopup="dialog" className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]", className)}>
        <Plus size={14} aria-hidden />
        {t("taoKhachHang")}
      </button>
    ) : (
      <Link href={clientsCreateHref(spaceId)} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]", className)}>
        <Plus size={14} aria-hidden />
        {t("taoKhachHang")}
      </Link>
    );
  const createButton = canCreate ? createLink() : null;
  const showExport = canExport && rows.length > 0;

  const allScope = viewerKind === "ceo" || viewerKind === "finance";
  return (
    <div className="space-y-3">
      <div className={cn("flex flex-wrap items-center gap-2", MOBILE_FILTER.grid)} data-clients-list-filters>
        <label className={cn("relative w-full min-w-0 sm:w-auto sm:flex-1", MOBILE_FILTER.full)}>
          <span className="sr-only">{t("tim")}</span>
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-os-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("timGoiY")}
            className="h-9 w-full rounded-lg border border-os-line bg-os-surface pl-8 pr-3 text-[13px] text-os-ink placeholder:text-os-muted focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20 sm:max-w-[360px]"
          />
        </label>
        <MobileFilterCell>
          <CustomSelect
            variant="filter"
            label={t("trangThai")}
            allValue=""
            value={status}
            onChange={(v) => setStatus(parseClientListStatus(v))}
            options={statusOptions}
            aria-label={t("locTrangThai")}
          />
        </MobileFilterCell>
        {(showExport || canCreate || canCreateProject) && (
          <div className={MOBILE_FILTER.actions}>
            <div className={cn(MOBILE_FILTER.end, "sm:contents")}>
              {showExport && (
                <button type="button" onClick={() => setExportOpen(true)} className={cn(GHOST, "sm:ml-auto")} aria-haspopup="dialog">
                  <Download size={14} aria-hidden />
                  {t("xuatExcel")}
                </button>
              )}
              {canCreateProject && (
                <button type="button" onClick={() => setProjectOpen(true)} className={cn(GHOST, !showExport && "sm:ml-auto")} aria-haspopup="dialog">
                  <Plus size={14} aria-hidden />
                  {t("taoDuAn")}
                </button>
              )}
              {/* Máy tính: nút Tạo vẫn đứng đầu thanh như cũ. */}
              {canCreate && createLink("sm:order-first")}
            </div>
          </div>
        )}
      </div>

      {canDelete && picked.length > 0 && (
        <div
          role="region"
          aria-label={t("thaoTacDaChon")}
          className="sticky top-0 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-os-line bg-os-page px-3 py-2"
          data-clients-bulk-bar
        >
          <span className="text-[13px] font-semibold text-os-ink">{t("daChon", { n: picked.length })}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="text-[13px] font-medium text-os-accent hover:underline">
            {t("boChon")}
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white hover:bg-red-700"
          >
            <Trash2 size={14} aria-hidden />
            {t("xoaDaChon", { n: picked.length })}
          </button>
        </div>
      )}

      {rows.length === 0 ? (
        <ScreenEmpty title={t("chuaCoKhach")} hint={canCreate ? t("chuaCoKhachGoiYTao") : t("chuaCoKhachGoiY")} action={createButton} />
      ) : shown.length === 0 ? (
        <ScreenNoResults title={t("khongKhopBoLoc")} hint={t("khongKhopGoiY")} onClear={clearFilters} />
      ) : (
        <ClientsCard className="p-1.5 md:p-5">
          <ClientsTable
            ariaLabel={t("bangKhachHang")}
            columns={columns}
            compact={{ columns: compactColumns }}
            rows={shown}
            rowKey={(r) => r.id}
            rowHref={(r) => clientRowHref(spaceId, r)}
            rowLabel={(r) => t("moNhanHangCua", { name: r.name })}
            minWidth="min-w-0"
            sort={sort}
            onSort={onSort}
            stickyHeader
            leading={leading}
          />
        </ClientsCard>
      )}

      <div data-clients-scope-note className="space-y-1 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-ink-soft">
        <p>
          {allScope ? t("dangXemTatCa", { n: rows.length }) : t("dangXemCuaToi", { name: meName, n: rows.length })}
          {filtered && t("dangHien", { n: shown.length })}
          {viewerKind === "staff" && t("khongCoNutTaoXoa")}
        </p>
        {viewerKind === "finance" && <p>{t("financeChiXem")}</p>}
      </div>

      {canDelete && (
        <>
          <ClientDeleteFlow
            target={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={(x) => {
              setDeleting(null);
              setSelected((prev) => {
                const next = new Set(prev);
                next.delete(x.id);
                return next;
              });
              router.refresh();
            }}
            onChanged={() => router.refresh()}
          />
          <BulkCustomerDeleteFlow
            open={bulkOpen}
            spaceId={spaceId}
            customers={picked.map((r) => ({ id: r.id, name: r.name, code: r.code }))}
            onClose={() => setBulkOpen(false)}
            onDone={(result) => {
              setSelected(new Set(result.skipped.map((x) => x.id)));
              router.refresh();
            }}
          />
        </>
      )}

      {exportOpen && <ClientsExportDialog spaceId={spaceId} spaceKey={spaceKey} rows={rows} query={query} onClose={() => setExportOpen(false)} />}
      {createStudio && canCreate && <ClientCreateStudio spaceId={spaceId} open={createOpen} onClose={() => setCreateOpen(false)} />}
      {canCreateProject && <ProjectCreateStudioClients spaceId={spaceId} open={projectOpen} onClose={() => setProjectOpen(false)} />}
    </div>
  );
}

/** Drawer Tạo dự án mở từ Client Studio (crumb theo trang mở). */
function ProjectCreateStudioClients({ spaceId, open, onClose }: { spaceId: string; open: boolean; onClose: () => void }) {
  const t = useTranslations("components.createStudio.project");
  return <ProjectCreateStudio spaceId={spaceId} open={open} onClose={onClose} crumb={t("crumbClientStudio")} />;
}
