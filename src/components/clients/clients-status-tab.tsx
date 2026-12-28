"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { StatusDot } from "@/components/crm/status-chip";
import { useProfileStatusText } from "@/components/crm/use-profile-status-text";
import { useFormat } from "@/components/i18n/use-format";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import { pickStatusColumn, type StatusBoard, type StatusBoardColumn, type StatusBoardCustomer } from "@/lib/crm/clients-status-board-model";
import { cn } from "@/lib/utils";

// Tab "Tình trạng" của màn Khách hàng (OGS-292): bảng KHÁCH theo Trạng thái hồ sơ, thay bảng thương vụ cũ (trang /pipeline vẫn là bảng
// thương vụ). Chỉ xem: không nút Tạo, không kéo thả. Hàng số chỉ còn ô "Khách hàng" (= tổng số ở đầu các cột). Bấm thẻ khách → hồ sơ khách
// (OGS-356: Client 360 với khách đó đang chọn). Nay là chế độ Kanban của tab Danh sách (?tab=list&view=kanban). Điện thoại: hàng chip trạng thái cuộn ngang như OGS-256.

function CustomerCard({ spaceId, customer, compact }: { spaceId: string; customer: StatusBoardCustomer; compact?: boolean }) {
  const t = useTranslations("components.clients.statusBoard");
  return (
    <Link
      href={clientsTabHref(spaceId, "client", customer.id)}
      data-status-customer={customer.id}
      title={t("moHoSo", { name: customer.name })}
      className={cn(
        "block rounded-lg border border-slate-200/60 bg-white text-left transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
        compact ? "space-y-1 p-2.5" : "space-y-1 p-3 active:bg-slate-50",
      )}
    >
      <span className={cn("block break-words font-semibold leading-snug text-slate-800", compact ? "text-[12px]" : "text-[15px]")}>{customer.name}</span>
      <span className="flex items-center gap-2">
        {customer.code && (
          <span className="rounded border border-blue-200 bg-blue-50 px-1 py-0.5 font-mono text-[10px] font-semibold text-blue-600">{customer.code}</span>
        )}
        {customer.picName && <span className={cn("min-w-0 truncate text-slate-500", compact ? "text-[11px]" : "text-[13px]")}>{customer.picName}</span>}
      </span>
    </Link>
  );
}

export function ClientsStatusTab({ spaceId, board }: { spaceId: string; board: StatusBoard }) {
  const t = useTranslations("components.clients.statusBoard");
  const statusText = useProfileStatusText();
  const fmt = useFormat();
  const columnName = (c: StatusBoardColumn) => (c.name === null ? t("chuaCoTrangThai") : statusText(c.name));
  const [picked, setPicked] = useState<string | null>(null);
  const mobileKey = pickStatusColumn(board.columns, picked);
  const mobileColumn = board.columns.find((c) => c.key === mobileKey) ?? null;
  const chipRowRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const row = chipRowRef.current;
    const chip = row?.querySelector<HTMLElement>(`[aria-pressed="true"]`);
    if (!row || !chip) return;
    const left = chip.offsetLeft;
    if (left < row.scrollLeft || left + chip.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - 16);
  }, [mobileKey]);

  const empty = (
    <div className="flex h-20 items-center justify-center rounded-lg border-2 border-dashed border-slate-200/50 bg-white/40">
      <span className="text-[12px] font-medium text-slate-400">{t("chuaCoKhach")}</span>
    </div>
  );

  return (
    <div data-clients-status-board>
      {/* Hàng số: chỉ ô Khách hàng (OGS-292 — bỏ Đang mở / Thắng / Thua / Giá trị dự kiến của thương vụ). */}
      <div className="mb-3 flex items-center gap-4 rounded-lg border border-slate-200/60 bg-white px-4 py-3">
        <div>
          <span className="text-[11px] text-slate-400">{t("khachHang")}</span>
          <p data-status-total className="text-[16px] font-bold tabular-nums text-slate-800">
            {fmt.number(board.total, 0)}
          </p>
        </div>
        <div className="flex-1" />
        <span className="text-[12px] text-slate-400">{t("nhomTheo")}</span>
      </div>

      {/* Điện thoại: chip trạng thái cuộn ngang (tên + số khách); bấm chip → thẻ khách của trạng thái đó. */}
      <div className="md:hidden">
        <div
          ref={chipRowRef}
          role="group"
          aria-label={t("trangThaiHoSo")}
          className="relative mb-3 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {board.columns.map((c) => {
            const on = c.key === mobileKey;
            return (
              <button
                key={c.key}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(c.key)}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[14px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                  on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700",
                )}
              >
                <StatusDot color={c.color} />
                {t("chip", { name: columnName(c), count: c.customers.length })}
              </button>
            );
          })}
        </div>
        {mobileColumn && (
          <div className="space-y-2">
            {mobileColumn.customers.length === 0 ? (
              <p className="py-4 text-center text-[14px] text-slate-500">{t("chuaCoKhach")}</p>
            ) : (
              mobileColumn.customers.map((c) => <CustomerCard key={c.id} spaceId={spaceId} customer={c} />)
            )}
          </div>
        )}
      </div>

      {/* Máy tính / tablet: mỗi cột 1 Trạng thái hồ sơ, đầu cột ghi số khách. */}
      <div className="hidden gap-3 overflow-x-auto pb-4 md:flex [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ minHeight: 400 }}>
        {board.columns.map((c) => (
          <section key={c.key} data-status-column={c.key} aria-label={columnName(c)} className="flex w-[260px] min-w-[260px] flex-col rounded-xl border border-slate-200/60 bg-slate-50/60">
            <header className="flex items-center gap-2 border-b border-slate-200/60 px-3 py-3">
              <StatusDot color={c.color} />
              <h3 className="truncate text-[13px] font-bold text-slate-800">{columnName(c)}</h3>
              <span
                data-status-count
                className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-slate-200/70 px-1.5 text-[10px] font-bold text-slate-500"
                title={t("soKhach", { count: c.customers.length })}
              >
                {c.customers.length}
              </span>
            </header>
            <div className="flex-1 space-y-2 px-2 py-2" style={{ minHeight: 80 }}>
              {c.customers.length === 0 ? empty : c.customers.map((cu) => <CustomerCard key={cu.id} spaceId={spaceId} customer={cu} compact />)}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
