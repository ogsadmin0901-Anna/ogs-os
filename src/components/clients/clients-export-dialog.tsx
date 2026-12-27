"use client";

import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { exportCustomers, getCustomerExportColumns } from "@/actions/crm-customer-excel";
import { downloadXlsx, exportFileName } from "@/components/crm/customer-excel-client";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { actionErrorMessage } from "@/lib/action-error";
import { CLIENT_STATUSES, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { filterClientRows, type ClientListRow } from "@/lib/crm/clients-screen-model";
import { DEFAULT_EXPORT_STATUSES, defaultExportColumnKeys, toggleIn, type ExportColumnOption } from "@/lib/crm/customer-export-model";
import { cn } from "@/lib/utils";

// OGS-299 (Anna chốt 26/12 18:56): bấm "Xuất Excel" ở tab Khách hàng > Danh sách mở hộp này. Tick trạng thái khách (mặc định khách còn theo
// dõi — bỏ Ngưng hoạt động / Đã hủy) và cột muốn xuất (mặc định các cột bảng đang hiện), rồi xuất đúng theo lựa chọn. Ô Tìm đang có chữ →
// chỉ xuất khách khớp ô Tìm (ô Trạng thái của bảng không áp vào file — hộp có ô trạng thái riêng).

const GHOST =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink transition-colors hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-60";
const LINK = "text-[12px] font-medium text-os-accent hover:underline disabled:cursor-not-allowed disabled:opacity-60";
const CHECK = "flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] text-os-ink hover:bg-os-page";

export function ClientsExportDialog({
  spaceId,
  spaceKey,
  rows,
  query,
  onClose,
}: {
  spaceId: string;
  spaceKey: string;
  rows: readonly ClientListRow[];
  query: string;
  onClose: () => void;
}) {
  const t = useTranslations("components.clients.list");
  const tStatus = useTranslations("common.clientStatus");
  const [catalog, setCatalog] = useState<ExportColumnOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [columns, setColumns] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<ClientStatusValue[]>([...DEFAULT_EXPORT_STATUSES]);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let alive = true;
    getCustomerExportColumns(spaceId)
      .then((list) => {
        if (!alive) return;
        // Tick sẵn các cột bảng đang hiện ở bề rộng màn lúc mở hộp.
        const visible = new Set(defaultExportColumnKeys(window.innerWidth));
        setCatalog(list);
        setColumns(list.filter((c) => visible.has(c.key)).map((c) => c.key));
        setLoadError(null);
      })
      .catch((err) => alive && setLoadError(actionErrorMessage(err, t("khongTaiDuocCot"))));
    return () => {
      alive = false;
    };
  }, [spaceId, reload, t]);

  const searching = query.trim() !== "";
  // Khách khớp ô Tìm (mọi trạng thái) — máy chủ lọc tiếp theo trạng thái đã tick.
  const matched = useMemo(() => (searching ? filterClientRows(rows, { query, status: "" }) : rows), [rows, query, searching]);
  const count = useMemo(() => matched.filter((r) => statuses.includes(r.status)).length, [matched, statuses]);
  const allKeys = catalog?.map((c) => c.key) ?? [];
  const ready = catalog !== null && columns.length > 0 && statuses.length > 0 && count > 0;

  async function handleExport() {
    if (!ready) return;
    setExporting(true);
    try {
      const data = await exportCustomers(spaceId, searching ? matched.map((r) => r.id) : null, { columns, statuses });
      await downloadXlsx(exportFileName(spaceKey), [
        { name: t("sheetName"), rows: [data.headers, ...data.rows], widths: data.headers.map((h) => Math.max(12, h.length + 4)) },
      ]);
      toast.success(t("daXuat", { n: data.rows.length }));
      if (data.truncated) toast.warning(t("chiXuatMotPhan"));
      onClose();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("xuatKhongDuoc")));
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !exporting && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[560px]" data-clients-export-dialog>
        <DialogHeader>
          <DialogTitle>{t("hopXuatTieuDe")}</DialogTitle>
        </DialogHeader>

        <section className="space-y-1.5" aria-labelledby="clients-export-status">
          <div className="flex items-center justify-between gap-2">
            <h3 id="clients-export-status" className="text-[13px] font-semibold text-os-ink">
              {t("trangThaiXuat")}
            </h3>
            <button type="button" className={LINK} disabled={exporting} onClick={() => setStatuses([...CLIENT_STATUSES])}>
              {t("chonTatCa")}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-x-2 sm:grid-cols-2">
            {CLIENT_STATUSES.map((s) => (
              <label key={s} className={CHECK}>
                <input
                  type="checkbox"
                  checked={statuses.includes(s)}
                  disabled={exporting}
                  onChange={(e) => setStatuses((cur) => toggleIn(CLIENT_STATUSES, cur, s, e.target.checked))}
                  className="size-4 accent-[var(--os-accent)]"
                />
                {tStatus(s)}
              </label>
            ))}
          </div>
          {statuses.length === 0 && <p className="text-[12px] text-os-danger">{t("canChonTrangThai")}</p>}
        </section>

        <section className="space-y-1.5" aria-labelledby="clients-export-columns">
          <div className="flex items-center justify-between gap-2">
            <h3 id="clients-export-columns" className="text-[13px] font-semibold text-os-ink">
              {t("cotXuat")}
            </h3>
            {catalog && (
              <span className="flex items-center gap-3">
                <button type="button" className={LINK} disabled={exporting} onClick={() => setColumns(allKeys)}>
                  {t("chonTatCa")}
                </button>
                <button type="button" className={LINK} disabled={exporting} onClick={() => setColumns([])}>
                  {t("boChonHet")}
                </button>
              </span>
            )}
          </div>
          {loadError ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-ink-soft">
              <span>{loadError}</span>
              <button type="button" className={LINK} onClick={() => setReload((n) => n + 1)}>
                {t("thuLai")}
              </button>
            </div>
          ) : catalog === null ? (
            <p className="px-2 py-2 text-[13px] text-os-muted">{t("dangTaiCot")}</p>
          ) : (
            <div className="grid grid-cols-1 gap-x-2 sm:grid-cols-2">
              {catalog.map((c) => (
                <label key={c.key} className={CHECK}>
                  <input
                    type="checkbox"
                    checked={columns.includes(c.key)}
                    disabled={exporting}
                    onChange={(e) => setColumns((cur) => toggleIn(allKeys, cur, c.key, e.target.checked))}
                    className="size-4 shrink-0 accent-[var(--os-accent)]"
                  />
                  <span className="min-w-0 truncate" title={c.header}>
                    {c.header}
                  </span>
                </label>
              ))}
            </div>
          )}
          {catalog && columns.length === 0 && <p className="text-[12px] text-os-danger">{t("canChonCot")}</p>}
        </section>

        <div className="space-y-0.5 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-ink-soft" aria-live="polite">
          <p className="font-medium text-os-ink">{t("seXuat", { n: count, c: columns.length })}</p>
          {searching && <p>{t("chiKhopTim", { q: query.trim() })}</p>}
          {count === 0 && statuses.length > 0 && <p>{t("khongCoKhachXuat")}</p>}
        </div>

        <DialogFooter>
          <button type="button" onClick={onClose} disabled={exporting} className={GHOST}>
            {t("huy")}
          </button>
          <button type="button" onClick={handleExport} disabled={!ready || exporting} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
            <Download size={14} aria-hidden />
            {exporting ? t("dangXuat") : t("xuatFile")}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
