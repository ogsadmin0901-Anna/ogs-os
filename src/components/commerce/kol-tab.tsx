"use client";

import { useEffect, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Plus } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, SectionCard, StatusChip } from "@/components/os/os-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { StatRow } from "@/components/commerce/booking-ui";
import { KolDrawer, statusLabelKey } from "@/components/commerce/kol-drawer";
import { moveCreatorBooking } from "@/actions/commerce-creator";
import { actionErrorMessage } from "@/lib/action-error";
import { formatVnd } from "@/lib/finance/finance-format";
import { formatNumber } from "@/lib/commerce/commerce-formulas";
import type { CreatorCardRow } from "@/lib/commerce/booking-types";
import { CREATOR_STATUSES, creatorMissingPostUrl, summarizeCreators, type CreatorStatus, type CreatorSummary } from "@/lib/commerce/creator-booking-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Tab Affiliate / KOL / UGC (OGS-82 mục 7): hàng thẻ số (tổng, thiếu link bài, chi phí đã duyệt) + kanban 6 cột.
//  - Máy tính: kéo thả HTML5 (như roadmap-board — không thêm thư viện) tới / lùi / nhảy cột; thả xong cập nhật ngay trên màn rồi lưu.
//  - Điện thoại: các cột xếp dọc, mỗi thẻ có nút "Chuyển sang…".
//  - Bấm thẻ → ngăn kéo: form sửa + lịch sử chuyển trạng thái + "Áp checklist UGC Booking v1".
// Phí / hoa hồng hiện "—" khi người xem không có quyền (server đã bỏ số). Số đếm theo bộ lọc đang chọn.

const DRAG_TYPE = "application/x-ogs-kol-card";

export function KolTab({
  cards,
  summary,
  canManage,
  filtered,
  clearFiltersHref,
}: {
  cards: CreatorCardRow[];
  summary: CreatorSummary;
  canManage: boolean;
  /** Đang lọc mà có thẻ ở tab (rỗng → "Không có kết quả"). */
  filtered: boolean;
  clearFiltersHref: string;
}) {
  const tr = useTranslations("components.commerce.kolTab");
  const { t, locale } = useCommerceT();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // Chuyển cột lạc quan: hiện ngay, máy chủ trả về thì bỏ (dữ liệu mới đã đúng).
  const [moved, setMoved] = useState<Record<string, CreatorStatus>>({});
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<CreatorStatus | null>(null);

  useEffect(() => setMoved({}), [cards]);

  const view = cards.map((c) => {
    const status = moved[c.id] ?? c.status;
    return status === c.status ? c : { ...c, status, missingPostUrl: creatorMissingPostUrl({ status, postUrl: c.postUrl }) };
  });
  const stats = Object.keys(moved).length ? summarizeCreators(view) : summary;
  const open = openId ? (cards.find((c) => c.id === openId) ?? null) : null;

  async function move(card: CreatorCardRow, to: CreatorStatus) {
    if (card.status === to && !moved[card.id]) return;
    const prev = moved[card.id];
    setMoved((m) => ({ ...m, [card.id]: to }));
    try {
      await moveCreatorBooking(card.id, to);
      toast.success(t("kol.moved", { status: t(statusLabelKey(to)) }));
      router.refresh();
    } catch (e) {
      setMoved((m) => {
        const next = { ...m };
        if (prev) next[card.id] = prev;
        else delete next[card.id];
        return next;
      });
      toast.error(actionErrorMessage(e, t("form.saveError")));
    }
  }

  const addButton = canManage ? (
    <button type="button" data-commerce-create onClick={() => setCreating(true)} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {t("kol.add")}
    </button>
  ) : null;

  const statRow = (
    <StatRow
      items={[
        { key: "total", label: t("kol.kpi.total"), value: formatNumber(stats.total, locale) },
        { key: "missing", label: t("kol.kpi.missing"), value: formatNumber(stats.missingPostUrl, locale), danger: stats.missingPostUrl > 0, hint: t("kol.kpi.missingHint") },
        {
          key: "cost",
          label: t("kol.kpi.cost"),
          value: stats.approvedCostVnd === null ? "—" : tr("d", { value: formatVnd(stats.approvedCostVnd, locale) }),
          hint: stats.approvedCostVnd === null ? t("kol.kpi.costHidden") : t("kol.kpi.costHint"),
        },
      ]}
    />
  );

  const dialogs = (
    <>
      {creating && <KolDrawer card={null} canManage={canManage} onClose={() => setCreating(false)} onCreated={(id) => setOpenId(id)} />}
      {open && <KolDrawer key={open.id} card={open} canManage={canManage} onClose={() => setOpenId(null)} />}
    </>
  );

  if (cards.length === 0) {
    return (
      <>
        {statRow}
        {filtered ? (
          <ScreenNoResults title={t("kol.noResults")} onClear={() => router.push(clearFiltersHref)} />
        ) : (
          <ScreenEmpty title={t("kol.emptyTitle")} hint={canManage ? t("kol.emptyHint") : t("kol.emptyHintView")} action={addButton ?? undefined} />
        )}
        {dialogs}
      </>
    );
  }

  const onDrop = (to: CreatorStatus) => (e: DragEvent) => {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
    setDragId(null);
    setOverCol(null);
    const card = view.find((c) => c.id === id);
    if (card && card.status !== to) void move(card, to);
  };

  return (
    <>
      {statRow}
      <SectionCard title={t("kol.boardTitle")} subtitle={canManage ? t("kol.dragHint") : t("kol.count", { count: stats.total })} action={addButton}>
        <div data-commerce-kol-board className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {CREATOR_STATUSES.map((status) => {
            const colCards = view.filter((c) => c.status === status);
            const isOver = overCol === status && dragId !== null;
            return (
              <section
                key={status}
                data-commerce-kol-col={status}
                aria-label={t(statusLabelKey(status))}
                onDragOver={
                  canManage
                    ? (e) => {
                        if (!dragId) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (overCol !== status) setOverCol(status);
                      }
                    : undefined
                }
                onDragLeave={canManage ? () => setOverCol((c) => (c === status ? null : c)) : undefined}
                onDrop={canManage ? onDrop(status) : undefined}
                className={cn("flex min-w-0 flex-col rounded-lg bg-[#F1F5F2] p-2 transition-colors", isOver && "bg-[#E1EEDF] ring-2 ring-[#1E3A2B]/30")}
              >
                <header className="mb-2 flex items-center justify-between gap-2 px-1">
                  <h3 className="truncate text-[12px] font-bold text-[#1A2B20]">{t(statusLabelKey(status))}</h3>
                  <span data-commerce-kol-count={status} className="rounded-full bg-white px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                    {stats.byStatus[status]}
                  </span>
                </header>
                <ul className="flex min-h-12 flex-1 flex-col gap-2">
                  {colCards.length === 0 && <li className="px-1 py-2 text-center text-[11px] text-slate-400">{t("kol.columnEmpty")}</li>}
                  {colCards.map((card) => (
                    <KolCard
                      key={card.id}
                      card={card}
                      canManage={canManage}
                      dragging={dragId === card.id}
                      onOpen={() => setOpenId(card.id)}
                      onMove={(to) => void move(card, to)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_TYPE, card.id);
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(card.id);
                      }}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverCol(null);
                      }}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </SectionCard>
      {dialogs}
    </>
  );
}

function KolCard({
  card,
  canManage,
  dragging,
  onOpen,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  card: CreatorCardRow;
  canManage: boolean;
  dragging: boolean;
  onOpen: () => void;
  onMove: (to: CreatorStatus) => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const tr = useTranslations("components.commerce.kolTab");
  const { t, locale } = useCommerceT();
  const fee = !card.feeVisible ? "—" : card.feeVnd === null ? null : tr("d", { value: formatVnd(card.feeVnd, locale) });
  const commission = !card.feeVisible ? "—" : card.commissionPct === null ? null : `${formatNumber(card.commissionPct, locale)}%`;
  return (
    <li
      data-commerce-kol-card={card.id}
      draggable={canManage}
      onDragStart={canManage ? onDragStart : undefined}
      onDragEnd={canManage ? onDragEnd : undefined}
      className={cn(
        "min-w-0 rounded-md border bg-white p-2.5 text-[12px] shadow-[0_1px_2px_rgba(16,40,24,0.06)]",
        card.missingPostUrl ? "border-red-200" : "border-[#E5EAE6]",
        canManage && "cursor-grab active:cursor-grabbing",
        dragging && "opacity-50",
      )}
    >
      <button type="button" onClick={onOpen} className="block w-full min-w-0 text-left">
        <span className="block break-words font-semibold text-[#1A2B20] hover:underline">{card.creatorName}</span>
        {card.product && <span className="mt-0.5 block break-words text-slate-600">{card.product}</span>}
        <span className="mt-0.5 block truncate text-[11px] text-slate-500">
          {t("filter.pic")}: {card.pic?.name ?? "—"}
        </span>
        {(fee !== null || commission !== null) && (
          <span data-commerce-kol-fee className="mt-0.5 block text-[11px] tabular-nums text-slate-600">
            {fee !== null && (
              <>
                {t("kol.card.fee")}: {fee}
              </>
            )}
            {fee !== null && commission !== null && " · "}
            {commission !== null && (
              <>
                {t("kol.card.commission")}: {commission}
              </>
            )}
          </span>
        )}
      </button>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {card.missingPostUrl && <StatusChip label={t("kol.flag.missingPost")} tone="red" />}
        {card.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
        {card.postUrl ? (
          <a href={card.postUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[11px] text-[#377301] underline underline-offset-2">
            <ExternalLink size={11} aria-hidden /> {t("kol.card.openPost")}
          </a>
        ) : (
          !card.missingPostUrl && <span className="text-[11px] text-slate-400">{t("kol.card.noPost")}</span>
        )}
      </div>
      {canManage && (
        <div className="mt-2 lg:hidden" data-commerce-kol-move>
          <CustomSelect
            size="sm"
            value=""
            onChange={(v) => onMove(v as CreatorStatus)}
            placeholder={t("kol.moveTo")}
            aria-label={`${t("kol.moveTo")} ${card.creatorName}`}
            options={CREATOR_STATUSES.filter((s) => s !== card.status).map((s) => ({ value: s, label: t(statusLabelKey(s)) }))}
          />
        </div>
      )}
    </li>
  );
}
