"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { exportCustomers } from "@/actions/crm-customer-excel";
import { downloadXlsx, exportFileName } from "@/components/crm/customer-excel-client";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { ClientTag, ClientsCard, ClientsTable, type ClientsColumn } from "@/components/clients/clients-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { clientRowHref, clientStatusTone, clientsCreateHref, matchesClientSearch, type ClientRow, type ClientsViewerKind } from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";

// Tab Danh sách (OGS-247, Mockup Phần 1 + Anna chốt 24/12): nút "+ Tạo khách hàng" (CEO, Commercial Manager), ô Tìm, nút Xuất Excel, bảng
// 4 cột Khách · Mã · Trạng thái · PIC; bấm dòng mở trang Nhãn hàng của khách. Dưới thẻ: dòng "Đang xem: …" theo vai.

const GHOST =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink transition-colors hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";

export function ClientsListTab({
  spaceId,
  spaceKey,
  rows,
  viewerKind,
  meName,
  canCreate,
  canExport,
}: {
  spaceId: string;
  spaceKey: string;
  rows: readonly ClientRow[];
  viewerKind: ClientsViewerKind;
  meName: string;
  canCreate: boolean;
  canExport: boolean;
}) {
  const t = useTranslations("components.clients.list");
  const tStatus = useTranslations("common.clientStatus");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const shown = useMemo(() => rows.filter((r) => matchesClientSearch({ name: r.name, code: r.code, picName: r.pic?.name ?? null }, query)), [rows, query]);

  const columns: ClientsColumn<ClientRow>[] = [
    { key: "name", header: t("khach"), cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: "code", header: t("ma"), cell: (r) => <span className="text-[12px] text-os-muted">{r.code ?? "—"}</span> },
    { key: "status", header: t("trangThai"), cell: (r) => <ClientTag tone={clientStatusTone(r.status)}>{tStatus(r.status)}</ClientTag> },
    { key: "pic", header: t("pic"), cell: (r) => r.pic?.name ?? <span className="text-os-muted">—</span> },
  ];

  async function handleExport() {
    setExporting(true);
    try {
      const data = await exportCustomers(spaceId, query.trim() ? shown.map((r) => r.id) : null);
      await downloadXlsx(exportFileName(spaceKey), [{ name: t("sheetName"), rows: [data.headers, ...data.rows], widths: data.headers.map((h) => Math.max(12, h.length + 4)) }]);
      toast.success(t("daXuat", { n: data.rows.length }));
      if (data.truncated) toast.warning(t("chiXuatMotPhan"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("xuatKhongDuoc")));
    } finally {
      setExporting(false);
    }
  }

  const createButton = canCreate ? (
    <Link href={clientsCreateHref(spaceId)} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
      <Plus size={14} aria-hidden />
      {t("taoKhachHang")}
    </Link>
  ) : null;

  const allScope = viewerKind === "ceo" || viewerKind === "finance";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {createButton}
        <label className="relative order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">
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
        {canExport && rows.length > 0 && (
          <button type="button" onClick={handleExport} disabled={exporting} className={cn(GHOST, "ml-auto")}>
            <Download size={14} aria-hidden />
            {exporting ? t("dangXuat") : t("xuatExcel")}
          </button>
        )}
      </div>

      {rows.length === 0 ? (
        <ScreenEmpty title={t("chuaCoKhach")} hint={canCreate ? t("chuaCoKhachGoiYTao") : t("chuaCoKhachGoiY")} action={createButton} />
      ) : shown.length === 0 ? (
        <ScreenNoResults hint={t("khongKhopGoiY")} onClear={() => setQuery("")} />
      ) : (
        <ClientsCard>
          <ClientsTable
            ariaLabel={t("bangKhachHang")}
            columns={columns}
            rows={shown}
            rowKey={(r) => r.id}
            rowHref={(r) => clientRowHref(spaceId, r)}
            rowLabel={(r) => t("moNhanHangCua", { name: r.name })}
            minWidth="min-w-[560px]"
          />
        </ClientsCard>
      )}

      <div data-clients-scope-note className="space-y-1 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-ink-soft">
        <p>
          {allScope ? t("dangXemTatCa", { n: rows.length }) : t("dangXemCuaToi", { name: meName, n: rows.length })}
          {viewerKind === "staff" && t("khongCoNutTaoXoa")}
        </p>
        {viewerKind === "finance" && <p>{t("financeChiXem")}</p>}
      </div>
    </div>
  );
}
