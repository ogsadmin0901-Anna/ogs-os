"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DealTabData, DealTabRow } from "@/actions/crm-deals";
import { Avatar, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { formatYmd } from "@/components/sales/customer/customer-format";
import { DealStatusBadge, formatDealMoneyCompact } from "@/components/crm/deals/deal-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { StatusDot } from "@/components/crm/status-chip";
import { useProfileStatusText } from "@/components/crm/use-profile-status-text";

// Kanban tab Deal (OGS-60): 1 cột / Pipeline Stage theo thứ tự danh mục; thẻ hiện mã, tên, giá trị dự kiến, người phụ trách,
// follow up. Kéo thẻ (chuột / cảm ứng, như pipeline-board.tsx) sang cột khác → onDrop; bấm thẻ (hoặc Enter) → mở form.
// Deal không sửa được: chỉ bấm mở xem. Deal chưa có stage (dữ liệu cũ) nằm cột "Chưa có stage", không kéo vào cột đó được.

type Stage = DealTabData["stages"][number];

const DRAG_THRESHOLD_PX = 6;
const NO_STAGE = "__none";

export function DealKanban({
  stages,
  deals,
  today,
  onOpen,
  onDrop,
}: {
  stages: Stage[];
  deals: DealTabRow[];
  /** "YYYY-MM-DD" giờ VN — tô đỏ follow up đã qua. */
  today: string;
  onOpen: (deal: DealTabRow) => void;
  onDrop: (deal: DealTabRow, stage: Stage) => void;
}) {
  const locale = useAppLocale();
  const t = useTranslations("components.crm.deals.dealKanban");
  const statusText = useProfileStatusText(); // OGS-288: tên cột chuẩn chưa đổi → tiếng Việt
  const [drag, setDrag] = useState<{ deal: DealTabRow; x: number; y: number; over: string | null } | null>(null);
  const suppressClick = useRef(false);

  const columns: { id: string; name: string; color: string; status: Stage["status"] | null; deals: DealTabRow[] }[] = stages.map((s) => ({
    ...s,
    deals: deals.filter((d) => d.stage?.id === s.id),
  }));
  const known = new Set(stages.map((s) => s.id));
  const orphans = deals.filter((d) => !d.stage || !known.has(d.stage.id));
  if (orphans.length > 0) columns.unshift({ id: NO_STAGE, name: t("chuaCoStage"), color: "#cbd5e1", status: null, deals: orphans });

  function onPointerDown(e: React.PointerEvent, deal: DealTabRow) {
    // Cờ chặn click chỉ dành cho click ngay sau 1 lần kéo — lần bấm mới thì bỏ.
    suppressClick.current = false;
    if (e.button !== 0 || !deal.canEdit) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let moving = false;
    let over: string | null = null;
    const move = (ev: PointerEvent) => {
      if (!moving && Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
      moving = true;
      const col = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("[data-stage-id]");
      over = col?.dataset.stageId ?? null;
      setDrag({ deal, x: ev.clientX, y: ev.clientY, over });
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!moving) return;
      suppressClick.current = true;
      const from = deal.stage?.id ?? NO_STAGE;
      const target = over && over !== from ? stages.find((s) => s.id === over) : undefined;
      if (target) onDrop(deal, target);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
  }

  return (
    <>
      <div className="flex gap-3 overflow-x-auto pb-3 [scrollbar-width:thin]" aria-label={t("kanbanDealTheoPipelineStage")}>
        {columns.map((col) => {
          const isOver = drag?.over === col.id && col.id !== NO_STAGE && (drag.deal.stage?.id ?? NO_STAGE) !== col.id;
          return (
            <section
              key={col.id}
              data-stage-id={col.id === NO_STAGE ? undefined : col.id}
              aria-label={t("deal", { name: statusText(col.name), length: col.deals.length })}
              className={`flex w-[240px] min-w-[240px] flex-col rounded-xl border transition-colors ${isOver ? "border-blue-400 bg-blue-50/60" : "border-slate-200/80 bg-slate-50/70"}`}
            >
              <header className="flex items-center gap-2 border-b border-slate-200/70 px-3 py-2.5">
                <StatusDot color={col.color} />
                <h3 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-slate-800">{statusText(col.name)}</h3>
                {col.status && <DealStatusBadge status={col.status} />}
                <span className="rounded-full bg-slate-200/80 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600">{col.deals.length}</span>
              </header>
              <div className="flex min-h-[96px] flex-1 flex-col gap-2 p-2">
                {col.deals.length === 0 && (
                  <p className="flex h-16 items-center justify-center rounded-lg border border-dashed border-slate-200 text-[12px] text-slate-400">{t("trong")}</p>
                )}
                {col.deals.map((d) => {
                  const overdue = !!d.followUpDate && d.followUpDate < today && d.status === "OPEN";
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onPointerDown={(e) => onPointerDown(e, d)}
                      onClick={() => {
                        if (suppressClick.current) { suppressClick.current = false; return; }
                        onOpen(d);
                      }}
                      style={{ opacity: drag?.deal.id === d.id ? 0.35 : 1 }}
                      className={`w-full space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5 text-left shadow-none transition-shadow hover:shadow-md ${d.canEdit ? "cursor-grab touch-none active:cursor-grabbing" : "cursor-pointer"} ${FOCUS_RING}`}
                      aria-label={t("moDeal", { value: d.code ?? "", title: d.title })}
                    >
                      <span className="block text-[11px] font-semibold tabular-nums text-slate-500">{d.code ?? d.key ?? "—"}</span>
                      <span className="line-clamp-2 block text-[13px] font-semibold leading-snug text-slate-800">{d.title}</span>
                      <span className="block text-[12px] tabular-nums text-slate-600">{t("giaTriDuKien", { value: formatDealMoneyCompact(d.value, d.currency, locale) })}</span>
                      <span className="flex items-center gap-1.5 text-[12px] text-slate-600">
                        {d.owner ? (
                          <>
                            <Avatar name={d.owner.name} avatarUrl={d.owner.avatarUrl} size={18} />
                            <span className="min-w-0 truncate">{d.owner.name}</span>
                          </>
                        ) : (
                          <span className="text-slate-500">{t("chuaGanNguoiPhuTrach")}</span>
                        )}
                      </span>
                      <span className={`block text-[12px] tabular-nums ${overdue ? "font-semibold text-red-600" : "text-slate-500"}`}>
                        {t("followUp", { value: d.followUpDate ? formatYmd(d.followUpDate) : "—", value2: overdue ? t("quaHan") : "" })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
      {drag &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed left-0 top-0 z-[9999] w-[230px] rotate-2 rounded-lg border-2 border-blue-400 bg-white p-2.5 shadow-2xl"
            style={{ transform: `translate(${drag.x - 115}px, ${drag.y - 24}px)` }}
          >
            <p className="text-[11px] font-semibold text-slate-500">{drag.deal.code}</p>
            <p className="text-[13px] font-semibold text-slate-800">{drag.deal.title}</p>
          </div>,
          document.body,
        )}
    </>
  );
}
