"use client";

import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinVendor } from "@/actions/finance-vendors";
import type { VendorRow } from "@/lib/finance/finance-model";
import { VendorFormDialog } from "@/components/finance/finance-forms";
import {
  BTN_DANGER,
  BTN_GHOST,
  ListToolbar,
  matchSearch,
  useFinanceAction,
  type ExtraFilter,
} from "@/components/finance/finance-ui";
import { useTranslations } from "next-intl";

// 6 tab của /finance (OGS-69): bảng OsTable + tìm theo mã / tên + lọc theo trạng thái chính + nút Thêm (chỉ finance.manage).
// Bảng trống → "Chưa có …" + nút Thêm; đang lọc mà rỗng → "Không có kết quả" + Xóa bộ lọc. Lỗi tải: trang (page.tsx) hiện Thử lại.
// OGS-201: các màn này là tab / mục con của khung 9 tab V6.3 — `inFrame`: máy chủ đã lọc theo bộ lọc chung (Client, Brand, Status,
// From–To) → ô Status riêng của màn ẩn (ô Status chung thay), bảng rỗng → "Chưa có dữ liệu" theo bộ lọc.

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {label}
    </button>
  );
}

/** Khung chung: thẻ + thanh tìm/lọc + bảng / trạng thái trống. */
function ListFrame<T>({
  title,
  emptyTitle,
  emptyHint,
  addLabel,
  onAdd,
  rows,
  filtered,
  columns,
  rowKey,
  openHref,
  search,
  setSearch,
  searchPlaceholder,
  filterLabel,
  filter,
  setFilter,
  filterOptions,
  extraFilter,
  inFrame,
  footer,
  noResultsTitle,
}: {
  title: string;
  emptyTitle: string;
  emptyHint?: string;
  addLabel: string;
  /** null = không có quyền thêm. */
  onAdd: (() => void) | null;
  rows: readonly T[];
  filtered: readonly T[];
  columns: readonly OsColumn<T>[];
  rowKey: (row: T) => string;
  openHref?: (row: T) => string | null;
  search: string;
  setSearch: (v: string) => void;
  searchPlaceholder: string;
  filterLabel?: string;
  filter?: string;
  setFilter?: (v: string) => void;
  filterOptions?: readonly { value: string; label: string }[];
  extraFilter?: ExtraFilter;
  /** OGS-201: nằm trong khung 9 tab — rỗng là "Chưa có dữ liệu" theo bộ lọc chung. */
  inFrame?: boolean;
  /** OGS-249: ghi chú dưới bảng. */
  footer?: ReactNode;
  /** Câu khi lọc không ra dòng (mặc định "Không có kết quả"). */
  noResultsTitle?: string;
}) {
  const tr = useTranslations("components.finance.financeTabs");
  const add = onAdd ? <AddButton label={addLabel} onClick={onAdd} /> : null;
  if (rows.length === 0 && inFrame) return <ScreenEmpty title={tr("chuaCoDuLieu")} hint={tr("khongCoBanGhiTheoBoLoc")} action={add ?? undefined} />;
  if (rows.length === 0) return <ScreenEmpty title={emptyTitle} hint={emptyHint} action={add ?? undefined} />;
  return (
    <SectionCard title={title} subtitle={tr("dong", { length: filtered.length, length2: rows.length })}>
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder={searchPlaceholder}
        filterLabel={filterLabel}
        filter={filter}
        onFilter={setFilter}
        filterOptions={filterOptions}
        extraFilter={extraFilter}
        action={add}
      />
      {filtered.length === 0 ? (
        <ScreenNoResults
          title={noResultsTitle}
          onClear={() => {
            setSearch("");
            setFilter?.("");
            extraFilter?.onChange("");
          }}
        />
      ) : (
        <OsTable columns={columns} rows={filtered} rowKey={rowKey} openHref={openHref} mobileOpenLabel={tr("mo")} />
      )}
      {footer}
    </SectionCard>
  );
}

/** Nút Sửa / Xóa trên dòng + hộp xác nhận xóa. */
function RowActions({ onEdit, onDelete, label }: { onEdit: () => void; onDelete: () => Promise<unknown>; label: string }) {
  const tr = useTranslations("components.finance.financeTabs");
  const [confirming, setConfirming] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onEdit} className={BTN_GHOST}>
        {tr("sua")}
      </button>
      <button type="button" onClick={() => setConfirming(true)} className={BTN_DANGER}>
        {tr("xoa")}
      </button>
      <ConfirmDialog
        open={confirming}
        title={tr("xoa2", { label })}
        description={tr("khongHoanTacDuoc")}
        confirmLabel={tr("xoa")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={busy}
        busyLabel={tr("dangXoa")}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await run(onDelete, tr("daXoa", { label }));
          setConfirming(false);
        }}
      />
    </div>
  );
}

type Editing<T> = { row: T | null } | null;

// OGS-402: Hợp đồng / Hóa đơn của tab Doanh thu & Hóa đơn chuyển sang revenue-v4-tabs.tsx (FIN Studio V4: bảng 12 cột + drawer).

// OGS-403: Khoản chi của tab Chi phí & Thanh toán chuyển sang expense-v4-tabs.tsx (FIN Studio V4: 4 KPI + Budget + bảng 12 cột + drawer).

// ---------- Giao dịch NH ----------
// OGS-404: bảng Giao dịch NH (25 cột) chuyển sang tab Ngân hàng & Đối soát — bank-v4-tabs.tsx (bảng 6 cột + drawer đủ 25 cột sheet 05).

// ---------- Nhà cung cấp ----------

export function VendorsTab({ rows, canManage }: { rows: VendorRow[]; canManage: boolean }) {
  const tr = useTranslations("components.finance.financeTabs");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<VendorRow>>(null);
  const filtered = rows.filter((r) => (!filter || (filter === "1") === r.active) && matchSearch(search, r.code, r.name, r.taxCode, r.contactName));
  const columns: OsColumn<VendorRow>[] = [
    { key: "code", header: tr("ma"), cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span> },
    { key: "name", header: tr("ten"), mobile: "title", cell: (r) => r.name },
    { key: "tax", header: tr("maSoThue"), cell: (r) => r.taxCode ?? "—" },
    { key: "contact", header: tr("lienHe"), cell: (r) => [r.contactName, r.phone, r.email].filter(Boolean).join(" · ") || "—" },
    { key: "count", header: tr("khoanChi"), className: "text-right", cell: (r) => r.expenseCount },
    { key: "active", header: tr("trangThai"), mobile: "status", cell: (r) => <StatusChip label={r.active ? tr("dangDung") : tr("ngungDung")} tone={r.active ? "green" : "gray"} /> },
    ...(canManage
      ? [{ key: "act", header: tr("thaoTac"), mobile: "meta" as const, cell: (r: VendorRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinVendor(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title={tr("nhaCungCap")}
        emptyTitle={tr("chuaCoNhaCungCap")}
        emptyHint={tr("nhaCungCapDungCho")}
        addLabel={tr("them")}
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaVENTenMa")}
        filterLabel={tr("trangThai")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "1", label: tr("dangDung") },
          { value: "0", label: tr("ngungDung") },
        ]}
      />
      {editing && <VendorFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

// OGS-406: tab Khóa kỳ chuyển sang period-locks-tab.tsx (FIN Studio V4 — checklist, xin mở lại có CEO duyệt; bỏ nút tự mở khóa).
