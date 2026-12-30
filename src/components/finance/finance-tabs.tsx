"use client";

import { useId, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OS_INPUT_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinBankTransaction } from "@/actions/finance-bank";
import { deleteFinVendor } from "@/actions/finance-vendors";
import { lockFinPeriod, unlockFinPeriod } from "@/actions/finance-periods";
import { monthLabel, normalizeUnlockReason, UNLOCK_REASON_MAX } from "@/lib/finance/period-lock";
import { finMessages, fmt, type FinLocale } from "@/lib/finance/pnl-i18n";
import { formatSheet05, SHEET05_COLUMNS, SHEET05_MOBILE_META, sheet05Kind, type Sheet05Column } from "@/lib/finance/bank-sheet05-model";
import { MATCH_STATUS } from "@/lib/finance/bank-sheet06-model";
import { cn } from "@/lib/utils";
import type { BankRow, PeriodLogRow, PeriodRow, VendorRow } from "@/lib/finance/finance-model";
import { BankFormDialog, VendorFormDialog } from "@/components/finance/finance-forms";
import {
  BTN_DANGER,
  BTN_GHOST,
  FinModal,
  ListToolbar,
  matchSearch,
  useFinanceAction,
  useFinFmt,
  type ExtraFilter,
  type FinFmt,
} from "@/components/finance/finance-ui";
import { useTranslations } from "next-intl";

// 6 tab của /finance (OGS-69): bảng OsTable + tìm theo mã / tên + lọc theo trạng thái chính + nút Thêm (chỉ finance.manage).
// Bảng trống → "Chưa có …" + nút Thêm; đang lọc mà rỗng → "Không có kết quả" + Xóa bộ lọc. Lỗi tải: trang (page.tsx) hiện Thử lại.
// OGS-201: các màn này là tab / mục con của khung 9 tab V6.3 — `inFrame`: máy chủ đã lọc theo bộ lọc chung (Client, Brand, Status,
// From–To) → ô Status riêng của màn ẩn (ô Status chung thay), bảng rỗng → "Chưa có dữ liệu" theo bộ lọc.

const money = (f: FinFmt, n: number) => <span className="tabular-nums">{f.vnd(n)}</span>;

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

const EMPTY = "—";

// OGS-403: Khoản chi của tab Chi phí & Thanh toán chuyển sang expense-v4-tabs.tsx (FIN Studio V4: 4 KPI + Budget + bảng 12 cột + drawer).

// ---------- Giao dịch NH ----------

/** 1 cột của bảng Giao dịch NH theo sheet 05: tiền căn phải (có ₫, 0 → "0 ₫"), ngày dd/mm/yyyy. */
function sheet05Column(col: Sheet05Column): OsColumn<BankRow> {
  const kind = sheet05Kind(col);
  const shown = (r: BankRow) => formatSheet05(col, r.sheet[col]) || EMPTY;
  const base = {
    key: col,
    header: col,
    className: kind === "money" ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
    mobile: SHEET05_MOBILE_META.has(col) ? ("meta" as const) : ("hide" as const),
    cell: (r: BankRow): ReactNode => shown(r),
  };
  switch (col) {
    case "Bank_Txn_ID":
      return { ...base, mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span>, mobileCell: (r) => r.code };
    case "Tên đối ứng":
    case "Description":
    case "Ghi chú":
    case "Chứng từ khớp (auto)":
      return { ...base, className: "min-w-[180px]", cell: (r) => <span className="line-clamp-2">{shown(r)}</span> };
    case "Lệch số dư (auto)":
      // Lệch khác 0 → tô đỏ (thiếu / trùng giao dịch so với sao kê).
      return { ...base, cell: (r) => <span className={cn(typeof r.sheet[col] === "number" && r.sheet[col] !== 0 && "font-semibold text-red-600")}>{shown(r)}</span> };
    case "Matching Status (auto)":
      return { ...base, mobile: "status", cell: (r) => <StatusChip label={shown(r)} tone={r.sheet[col] === MATCH_STATUS.MATCHED ? "green" : "red"} /> };
    default:
      return base;
  }
}

/**
 * OGS-250: bảng 25 cột ĐÚNG tên + thứ tự sheet "05 Bank Transactions" (bank-sheet05-model.ts — cùng hàm với Xuất / Nhập Excel), cuộn ngang.
 * Cột OS có mà sheet không có ("Đã nối chặng thu") để cuối, trước Thao tác. Giữ ô tìm, lọc Chiều, nút Thêm / Sửa / Xóa (finance.manage).
 */
export function BankTab({ rows, canManage, inFrame }: { rows: BankRow[]; canManage: boolean; inFrame?: boolean }) {
  const tr = useTranslations("components.finance.financeTabs");
  const f = useFinFmt();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<BankRow>>(null);
  const filtered = rows.filter(
    (r) =>
      (!filter || r.direction === filter) &&
      matchSearch(search, r.code, r.counterparty, r.content, r.reference, r.account, r.counterBank, r.counterAccount, r.cashflowCategory, r.note, r.sheet["Chứng từ khớp (auto)"] as string | null),
  );
  const columns: OsColumn<BankRow>[] = [
    ...SHEET05_COLUMNS.map(sheet05Column),
    { key: "linked", header: tr("daNoiChangThu"), className: "whitespace-nowrap text-right", mobile: "hide", cell: (r) => (r.direction === "IN" ? money(f, r.legAmount) : EMPTY) },
    ...(canManage
      ? [{ key: "act", header: tr("thaoTac"), mobile: "meta" as const, cell: (r: BankRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinBankTransaction(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title={tr("giaoDichNganHang")}
        emptyTitle={tr("chuaCoGiaoDichNgan")}
        emptyHint={tr("taoGiaoDichKhiTien")}
        addLabel={tr("them")}
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaBNKDoiTac")}
        filterLabel={tr("chieu")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "IN", label: tr("vao") },
          { value: "OUT", label: tr("ra") },
        ]}
        inFrame={inFrame}
        noResultsTitle={tr("khongCoKetQuaBoLoc")}
      />
      {editing && <BankFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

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

// ---------- Khóa kỳ ----------

/**
 * Tab Khóa kỳ (OGS-69 + OGS-85): chốt = hộp xác nhận; mở khóa = hộp nhập lý do BẮT BUỘC (trống / chỉ khoảng trắng → báo lỗi, không gửi).
 * Nhật ký chốt / mở (tháng, hành động, người, giờ, lý do) chỉ hiện cho finance.manage (`logs` = null khi không có quyền). Song ngữ VI / EN.
 */
export function LocksTab({ rows, canManage, logs, locale }: { rows: PeriodRow[]; canManage: boolean; logs: PeriodLogRow[] | null; locale: FinLocale }) {
  const t = finMessages(locale).locks;
  const [confirm, setConfirm] = useState<PeriodRow | null>(null);
  const [unlocking, setUnlocking] = useState<PeriodRow | null>(null);
  const { run, busy } = useFinanceAction();
  const when = (iso: string) => new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const columns: OsColumn<PeriodRow>[] = [
    { key: "month", header: t.month, mobile: "title", cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    { key: "state", header: t.state, mobile: "status", cell: (r) => <StatusChip label={r.locked ? t.locked : t.open} tone={r.locked ? "red" : "green"} /> },
    { key: "by", header: t.lockedBy, cell: (r) => (r.locked ? `${r.lockedByName ?? "—"} · ${r.lockedAt ? when(r.lockedAt) : ""}` : "—") },
    ...(canManage
      ? [
          {
            key: "act",
            header: t.action,
            mobile: "meta" as const,
            cell: (r: PeriodRow): ReactNode => (
              <div className="flex justify-end">
                <button type="button" onClick={() => (r.locked ? setUnlocking(r) : setConfirm(r))} className={r.locked ? BTN_GHOST : BTN_DANGER}>
                  {r.locked ? t.unlock : t.lock}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];
  const logColumns: OsColumn<PeriodLogRow>[] = [
    { key: "time", header: t.logTime, cell: (r) => when(r.createdAt) },
    { key: "month", header: t.month, mobile: "title", cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    {
      key: "action",
      header: t.logAction,
      mobile: "status",
      cell: (r) => <StatusChip label={r.action === "UNLOCK" ? t.actionUNLOCK : t.actionLOCK} tone={r.action === "UNLOCK" ? "yellow" : "red"} />,
    },
    { key: "actor", header: t.logActor, cell: (r) => r.actorName },
    { key: "reason", header: t.logReason, cell: (r) => <span className="whitespace-pre-wrap break-words">{r.reason ?? "—"}</span> },
  ];
  return (
    <>
      <SectionCard title={t.title} subtitle={t.subtitle}>
        <OsTable columns={columns} rows={rows} rowKey={(r) => r.month} />
        {confirm && (
          <ConfirmDialog
            open
            title={fmt(t.lockTitle, { month: monthLabel(confirm.month) })}
            description={t.lockDesc}
            confirmLabel={t.lockConfirm}
            cancelLabel={t.cancel}
            variant="danger"
            busy={busy}
            busyLabel={t.saving}
            onCancel={() => setConfirm(null)}
            onConfirm={async () => {
              const target = confirm;
              await run(() => lockFinPeriod(target.month), fmt(t.lockedOk, { month: monthLabel(target.month) }));
              setConfirm(null);
            }}
          />
        )}
        {unlocking && <UnlockDialog row={unlocking} locale={locale} onClose={() => setUnlocking(null)} />}
      </SectionCard>
      {logs && (
        <SectionCard title={t.logTitle} subtitle={t.logSubtitle}>
          <OsTable columns={logColumns} rows={logs} rowKey={(r) => r.id} empty={<p className="py-6 text-center text-[13px] text-slate-600">{t.logEmpty}</p>} />
        </SectionCard>
      )}
    </>
  );
}

/** Hộp mở khóa kỳ: ô lý do bắt buộc. Lý do chỉ có khoảng trắng → báo lỗi ngay, không gọi server (server cũng kiểm lại). */
function UnlockDialog({ row, locale, onClose }: { row: PeriodRow; locale: FinLocale; onClose: () => void }) {
  const t = finMessages(locale).locks;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, busy } = useFinanceAction();
  const id = useId();
  async function save() {
    if (!normalizeUnlockReason(reason)) {
      setError(t.reasonRequired);
      return;
    }
    const ok = await run(() => unlockFinPeriod(row.month, reason), fmt(t.unlockedOk, { month: monthLabel(row.month) }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={fmt(t.unlockTitle, { month: monthLabel(row.month) })}
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t.cancel}
          </button>
          <button type="button" onClick={save} disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t.saving : t.unlock}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] text-slate-600">{t.unlockDesc}</p>
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-slate-500">
        {t.reason}
      </label>
      <textarea
        id={id}
        rows={3}
        value={reason}
        maxLength={UNLOCK_REASON_MAX}
        placeholder={t.reasonPlaceholder}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => {
          setReason(e.target.value);
          if (error) setError(null);
        }}
        className={cn(OS_INPUT_CLASS, "h-auto min-h-20 py-1.5", error && "border-red-400")}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      )}
    </FinModal>
  );
}
