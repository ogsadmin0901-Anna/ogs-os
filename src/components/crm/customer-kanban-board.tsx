"use client";

// Kiểu xem Kanban của trang Khách hàng (EXC-1953, EXC-2048, EXC-2176, EXC-2191): ô tìm tên khách + bộ lọc (sale / nguồn / tỉnh / nhóm khách,
// mỗi lựa chọn kèm số khách — EXC-2193) · mỗi stage 1 cột, kéo thẻ sang cột khác để
// đổi stage (đổi ngay trên màn, lưu lỗi thì trả về cột cũ) · bấm thẻ mở panel xem nhanh, sửa PIC / Product line / nhóm / stage
// + bình luận · thẻ hiện bình luận
// mới nhất, Product line đã dùng (tối đa 3 + "+n") và nhãn nhóm khách. Không hiện số tiền nào.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { moveCustomerStage, type CustomerKanbanData } from "@/actions/crm-customer-stages";
import { CustomerKanbanFilters, type CustomerKanbanFilterValues } from "@/components/crm/customer-kanban-filters";
import { CustomerKanbanPanel } from "@/components/crm/customer-kanban-panel";
import { useUrlParams } from "@/components/crm/use-url-params";
import { actionErrorMessage } from "@/lib/action-error";
import { fmtRelativeVi } from "@/lib/date-range";
import {
  CUSTOMER_STAGE_EDIT_DENIED,
  EMPTY_KANBAN,
  formatInteractionDate,
  kanbanTotal,
  moveCard,
  type KanbanCard,
  type KanbanColumn,
} from "@/lib/crm/customer-stage-model";
import { productLineChips } from "@/lib/crm/customer-group-model";
import type { CrmPerson } from "@/components/crm/crm-page-utils";

interface Props {
  spaceId: string;
  members: CrmPerson[];
  data: CustomerKanbanData;
  filters: CustomerKanbanFilterValues;
  /** Đặt ở cuối thanh lọc (EXC-2191: nhóm nút Danh sách | Sheet | Kanban, cùng chỗ như ở danh sách). */
  toolbar?: ReactNode;
}

export function CustomerKanbanBoard({ spaceId, members, data, filters, toolbar }: Props) {
  const router = useRouter();
  const { setParams, isPending } = useUrlParams();
  const [columns, setColumns] = useState<KanbanColumn[]>(data.columns);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // Giữ id (không giữ bản chép) → sau khi bình luận + làm mới trang, panel đọc số liệu mới của thẻ.
  const [panelId, setPanelId] = useState<string | null>(null);
  // Vừa kéo xong thì bỏ qua cú bấm đi kèm (spec mục 9: kéo thẻ không mở popup).
  const draggedAt = useRef(0);
  useEffect(() => setColumns(data.columns), [data]);

  const stageRefs = useMemo(() => data.columns.map((c) => ({ id: c.id, name: c.name })), [data.columns]);
  const panelCard: KanbanCard | null = panelId ? columns.flatMap((c) => c.cards).find((c) => c.id === panelId) ?? null : null;

  async function drop(stageId: string) {
    const customerId = dragId;
    draggedAt.current = Date.now();
    setDragId(null);
    setOverId(null);
    if (!customerId) return;
    const prev = columns;
    const next = moveCard(prev, customerId, stageId);
    if (!next) return;
    setColumns(next);
    try {
      await moveCustomerStage({ spaceId, customerId, stageId });
      router.refresh();
    } catch (err) {
      setColumns(prev);
      toast.error(actionErrorMessage(err, "Không đổi được stage — thử lại sau"));
    }
  }

  return (
    <div className="space-y-3">
      {/* Kiểu xem Kanban trong trang Khách hàng (EXC-2191) — trang đã có tiêu đề, chỉ giữ câu hướng dẫn. */}
      <p className="text-[12px] text-slate-500">
        Mỗi cột là một bước tiếp cận khách. Kéo thẻ khách sang cột khác hoặc bấm thẻ để đổi stage, xem nhanh và ghi bình luận.
      </p>

      <CustomerKanbanFilters members={members} data={data} filters={filters} setParams={setParams} toolbar={toolbar} />

      {kanbanTotal(columns) === 0 && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-[13px] text-slate-500">{EMPTY_KANBAN}</p>
      )}

      <div className={`flex gap-3 overflow-x-auto pb-3 ${isPending ? "opacity-60" : ""}`}>
        {columns.map((col) => (
          <section
            key={col.id}
            aria-label={`${col.name} · ${col.count}`}
            onDragOver={(e) => { if (!dragId) return; e.preventDefault(); setOverId(col.id); }}
            onDragLeave={() => setOverId((o) => (o === col.id ? null : o))}
            onDrop={(e) => { e.preventDefault(); void drop(col.id); }}
            className={`flex w-[270px] shrink-0 flex-col rounded-lg border bg-slate-50 ${overId === col.id && dragId ? "border-blue-400 bg-blue-50/50" : "border-slate-200"}`}
          >
            <h3 className="truncate border-b border-slate-200 px-3 py-2.5 text-[13px] font-semibold text-slate-800" title={col.name}>
              {col.name} <span className="font-normal text-slate-500">· {col.count}</span>
            </h3>
            <div className="flex max-h-[65vh] min-h-[80px] flex-col gap-2 overflow-y-auto p-2">
              {col.count === 0 && <p className="py-4 text-center text-[12px] text-slate-500">Chưa có khách</p>}
              {col.cards.map((c) => (
                <Link
                  key={c.id}
                  href={`/spaces/${spaceId}/customers/${c.id}`}
                  draggable
                  onClick={(e) => {
                    // Ctrl / Cmd / Shift / chuột giữa → vẫn mở trang khách ở tab mới như link thường.
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    if (Date.now() - draggedAt.current < 300) return;
                    setPanelId(c.id);
                  }}
                  onDragStart={(e) => {
                    draggedAt.current = Date.now();
                    if (!c.canMove) {
                      e.preventDefault();
                      toast.error(CUSTOMER_STAGE_EDIT_DENIED);
                      return;
                    }
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", c.id);
                    setDragId(c.id);
                  }}
                  onDragEnd={() => { draggedAt.current = Date.now(); setDragId(null); setOverId(null); }}
                  title={c.canMove ? "Bấm để xem nhanh · kéo sang cột khác để đổi stage" : CUSTOMER_STAGE_EDIT_DENIED}
                  className={`block rounded-md border border-slate-200 bg-white p-2.5 shadow-sm hover:border-blue-300 ${c.canMove ? "cursor-grab active:cursor-grabbing" : ""} ${dragId === c.id ? "opacity-40" : ""}`}
                >
                  <span className="block truncate text-[13px] font-medium text-slate-900">{c.name}</span>
                  {c.code && <span className="block font-mono text-[11px] text-slate-500">{c.code}</span>}
                  <span className="mt-1 block truncate text-[12px] text-slate-600">{c.ownerName ?? "Chưa có người phụ trách"}</span>
                  <CardTags groupName={c.groupName} productLines={c.productLines} />
                  <span className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
                    <span>Deal đang mở: <b className="font-semibold text-slate-800">{c.openDeals}</b></span>
                    <span>Tương tác: <b className="font-semibold text-slate-800">{formatInteractionDate(c.lastInteractionAt)}</b></span>
                  </span>
                  {c.latestComment && (
                    <span className="mt-1.5 block border-t border-slate-100 pt-1.5 text-[12px]">
                      <span className="line-clamp-2 break-words text-slate-700">{c.latestComment.text}</span>
                      <span className="mt-0.5 flex min-w-0 gap-1 text-[11px] text-slate-500">
                        <span className="truncate">{c.latestComment.authorName}</span>
                        <span aria-hidden>·</span>
                        <span className="shrink-0" suppressHydrationWarning>{fmtRelativeVi(c.latestComment.createdAt)}</span>
                      </span>
                    </span>
                  )}
                </Link>
              ))}
              {col.count > col.cards.length && (
                <p className="py-1 text-center text-[11px] text-slate-500">
                  Đang hiện {col.cards.length} / {col.count} khách — lọc thêm để xem khách khác
                </p>
              )}
            </div>
          </section>
        ))}
      </div>

      <CustomerKanbanPanel
        spaceId={spaceId}
        card={panelCard}
        members={members}
        groups={data.groups}
        productLines={data.productLines}
        stages={stageRefs}
        onStageMoved={(customerId, stageId) => setColumns((cols) => moveCard(cols, customerId, stageId) ?? cols)}
        onClose={() => setPanelId(null)}
      />
    </div>
  );
}

/**
 * Nhóm khách + Product line đã dùng trên thẻ (EXC-2176): mỗi thứ 1 dòng có nhãn đứng trước để nhìn là biết (góp ý binh.lt);
 * tối đa 3 chip Product line, còn lại "+n"; dòng nào không có dữ liệu thì không hiện.
 */
function CardTags({ groupName, productLines }: { groupName: string | null; productLines: string[] }) {
  if (!groupName && productLines.length === 0) return null;
  const { shown, more } = productLineChips(productLines);
  return (
    <span className="mt-1.5 flex flex-col gap-1 border-t border-slate-100 pt-1.5">
      {groupName && (
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="w-[52px] shrink-0 text-[11px] text-slate-500">Nhóm</span>
          <span title={`Nhóm khách: ${groupName}`} className="min-w-0 truncate rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-800">
            {groupName}
          </span>
        </span>
      )}
      {shown.length > 0 && (
        <span className="flex min-w-0 items-start gap-1.5">
          <span className="w-[52px] shrink-0 pt-0.5 text-[11px] text-slate-500">Đã dùng</span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {shown.map((name) => (
              <span key={name} title={`Product line đã dùng: ${name}`} className="max-w-[130px] truncate rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">
                {name}
              </span>
            ))}
            {more > 0 && (
              <span title={productLines.slice(shown.length).join(", ")} className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">+{more}</span>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
