"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { CLIENT_STATUS_MSG, CANCEL_REASON_MAX, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { clientRowHref, type ClientListRow } from "@/lib/crm/clients-screen-model";
import {
  KANBAN_CANCEL_STATUS,
  buildKanbanLanes,
  cancelReasonError,
  laneDropStatus,
  moveTargets,
  planKanbanMove,
  type KanbanLaneConfig,
} from "@/lib/crm/clients-status-board-model";
import { cn } from "@/lib/utils";

// OGS-357 — Kanban của tab Danh sách (?tab=list&view=kanban), theo mockup Tab 1: 5 cột (KANBAN_LANES — 1 mảng cấu hình), mỗi cột tiêu đề +
// số đếm; thẻ ghi tên khách, dòng dưới "CUS · PIC"; bấm thẻ mở Client 360. Thay bảng "Trạng thái hồ sơ" chỉ xem của OGS-292.
//  - OGS-378: cột gộp nhiều trạng thái (Tạm hoãn / Đã hủy) — tiêu đề nối tên các trạng thái, số đếm = mọi thẻ trong cột, mỗi thẻ có chip
//    trạng thái ("Tạm hoãn" / "Đã hủy") để phân biệt.
//  - Kéo thả (máy tính, chỉ CEO / Quản lý kinh doanh — can.dragKanban; máy chủ kiểm lại): thả sang cột khác → lưu trạng thái lưu của cột
//    (laneDropStatus — cột Tạm hoãn / Đã hủy = Tạm hoãn; thả lại cột đang chứa thẻ → không đổi); vùng "Hủy" (chỉ hiện khi đang kéo) → hộp
//    nhập lý do bắt buộc, bỏ trống không lưu được, đóng hộp thì thẻ ở nguyên cột cũ; lưu xong thẻ nằm ở cột Tạm hoãn / Đã hủy. Lưu lỗi (máy chủ chặn
//    theo luật OGS-394 — khách mới sang 3 cột đầu chỉ CEO, kèm bước cần làm…) → thẻ về cột cũ + báo đúng câu máy chủ trả (nơi gọi — clients-list-tab.tsx — giữ trạng thái tạm).
//  - Điện thoại (≤ 600px): cột rộng 80vw vuốt ngang (CSS), không kéo thả; nút "Đổi trạng thái" trên thẻ → cùng luật, cùng hộp lý do hủy.
//  - Staff / Tài chính: chỉ xem — không kéo được, không có nút.

const DRAG_TYPE = "application/x-ogs-client";
/** Khoá "đang kéo qua" của vùng thả Hủy (khác mọi key cột). */
const CANCEL_ZONE = "CANCEL_ZONE";

export type ChangeClientStatus = (row: ClientListRow, to: ClientStatusValue, cancelReason?: string) => Promise<boolean>;

/** Hộp nhập lý do hủy (portal ra document.body). Bỏ trống / quá 500 ký tự → báo lỗi, không gọi lưu. */
function CancelReasonDialog({ row, onClose, onSave }: { row: ClientListRow; onClose: () => void; onSave: (reason: string) => Promise<boolean> }) {
  const t = useTranslations("components.clients.list.kanban");
  const titleId = useId();
  const fieldId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const problem = cancelReasonError(reason);
    if (problem) {
      setError(problem === CLIENT_STATUS_MSG.cancelReasonRequired ? t("lyDoBatBuoc") : t("lyDoQuaDai"));
      return;
    }
    setBusy(true);
    const ok = await onSave(reason.trim());
    setBusy(false);
    if (ok) onClose();
  };
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onClose();
      }}
    >
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-cancel-reason-dialog
        className="relative max-h-[85vh] w-[min(92vw,440px)] overflow-y-auto rounded-xl border border-os-line bg-white p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[15px] font-semibold text-os-ink">
          {t("lyDoTieuDe", { name: row.name })}
        </h3>
        <p className="mt-1 text-[13px] text-os-muted">{t("lyDoMoTa")}</p>
        <label htmlFor={fieldId} className="mt-4 block text-[13px] font-medium text-os-ink">
          {t("lyDoNhan")} <span className="text-os-danger">*</span>
        </label>
        <textarea
          id={fieldId}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (error) setError(null);
          }}
          rows={3}
          maxLength={CANCEL_REASON_MAX + 50}
          placeholder={t("lyDoGoiY")}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-err` : undefined}
          className="mt-1.5 w-full rounded-lg border border-os-line bg-white px-3 py-2 text-[14px] text-os-ink placeholder:text-os-muted focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20"
        />
        {error && (
          <p id={`${fieldId}-err`} role="alert" className="mt-1 text-[12px] text-os-danger">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={busy}>
            {t("quayLai")}
          </Button>
          <Button variant="destructive" size="sm" onClick={submit} disabled={busy} aria-busy={busy || undefined}>
            {busy ? t("dangLuu") : t("xacNhanHuy")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ClientsKanban({
  spaceId,
  rows,
  canDrag,
  savingIds,
  onChangeStatus,
}: {
  spaceId: string;
  /** Khách đang hiện (đã lọc, đã gộp trạng thái tạm). */
  rows: readonly ClientListRow[];
  /** CEO / Quản lý kinh doanh (can.dragKanban). */
  canDrag: boolean;
  /** Thẻ đang lưu (mờ, không kéo lại). */
  savingIds: ReadonlySet<string>;
  onChangeStatus: ChangeClientStatus;
}) {
  const t = useTranslations("components.clients.list");
  const router = useRouter();
  const phone = useMediaQuery("(max-width: 600px)", false);
  const dragEnabled = canDrag && !phone;
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<ClientListRow | null>(null);
  const lanes = buildKanbanLanes(rows);
  const byId = new Map(rows.map((r) => [r.id, r]));

  const endDrag = () => {
    setDragId(null);
    setOver(null);
  };
  const laneTitle = (lane: KanbanLaneConfig) => lane.statuses.map((s) => t(`status.${s}`)).join(" / ");
  const move = (row: ClientListRow, to: ClientStatusValue) => {
    const plan = planKanbanMove(row.status, to);
    if (plan === "none") return;
    if (plan === "askReason") setCancelling(row);
    else void onChangeStatus(row, to);
  };
  /** Thả vào cột (`lane`) hoặc vùng Hủy (`null`). */
  const dropOn = (lane: KanbanLaneConfig | null) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const id = e.dataTransfer.getData(DRAG_TYPE) || dragId;
    endDrag();
    const row = id ? byId.get(id) : undefined;
    if (!row) return;
    const to = lane ? laneDropStatus(row.status, lane) : KANBAN_CANCEL_STATUS;
    if (to) move(row, to);
  };
  const dragOver = (to: string) => (e: DragEvent<HTMLElement>) => {
    if (!dragId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (over !== to) setOver(to);
  };
  const dragLeave = (to: string) => (e: DragEvent<HTMLElement>) => {
    if (over === to && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
  };

  return (
    <>
      <div className="kanban" data-clients-kanban role="list" aria-label={t("kanban.bang")}>
        {lanes.map((lane) => (
          <section
            key={lane.key}
            role="listitem"
            aria-label={laneTitle(lane)}
            data-kanban-lane={lane.key}
            className={cn("lane", over === lane.key && "over")}
            onDragOver={dragEnabled ? dragOver(lane.key) : undefined}
            onDragLeave={dragEnabled ? dragLeave(lane.key) : undefined}
            onDrop={dragEnabled ? dropOn(lane) : undefined}
          >
            <h3>
              <span>{laneTitle(lane)}</span>
              <span data-kanban-count title={t("kanban.soKhach", { count: lane.cards.length })}>
                {lane.cards.length}
              </span>
            </h3>
            {lane.cards.length === 0 ? (
              <div className="empty">{t("kanban.chuaCoKhach")}</div>
            ) : (
              lane.cards.map((c) => {
                const href = clientRowHref(spaceId, c);
                const saving = savingIds.has(c.id);
                return (
                  <div
                    key={c.id}
                    className={cn("kan-card", dragId === c.id && "dragging", saving && "saving")}
                    data-kanban-card={c.id}
                    draggable={dragEnabled && !saving}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, c.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(c.id);
                    }}
                    onDragEnd={endDrag}
                    onClick={() => router.push(href)}
                  >
                    <b>
                      <Link href={href} draggable={false} onClick={(e) => e.stopPropagation()} title={t("moClient360", { name: c.name })}>
                        {c.name}
                      </Link>
                    </b>
                    <div className="meta">{[c.code ?? "—", c.pic?.name ?? "—"].join(" · ")}</div>
                    {lane.statuses.length > 1 && (
                      <span className={cn("chip kchip", c.status === KANBAN_CANCEL_STATUS && "cancelchip")} data-kanban-chip={c.status}>
                        {t(`status.${c.status}`)}
                      </span>
                    )}
                    {canDrag && (
                      <div className="kmove" onClick={(e) => e.stopPropagation()}>
                        <OverflowMenu
                          label={t("kanban.doiTrangThaiCua", { name: c.name })}
                          trigger={t("kanban.doiTrangThai")}
                          triggerClassName="h-9 px-3 text-[13px]"
                          align="start"
                          items={moveTargets(c.status).map((to) => ({
                            key: to,
                            label: to === KANBAN_CANCEL_STATUS ? t("kanban.huyKhach") : t("kanban.chuyenSang", { status: t(`status.${to}`) }),
                            danger: to === KANBAN_CANCEL_STATUS,
                            disabled: saving,
                            onSelect: () => move(c, to),
                          }))}
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </section>
        ))}
      </div>
      {dragEnabled && dragId && (
        <div
          className={cn("dropcancel", over === CANCEL_ZONE && "over")}
          data-kanban-cancel-zone
          onDragOver={dragOver(CANCEL_ZONE)}
          onDragLeave={dragLeave(CANCEL_ZONE)}
          onDrop={dropOn(null)}
        >
          {t("kanban.thaDeHuy")}
        </div>
      )}
      {cancelling && (
        <CancelReasonDialog
          row={cancelling}
          onClose={() => setCancelling(null)}
          onSave={(reason) => onChangeStatus(cancelling, KANBAN_CANCEL_STATUS, reason)}
        />
      )}
    </>
  );
}
