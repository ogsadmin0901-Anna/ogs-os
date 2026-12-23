"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { OsTable, SectionCard, OS_INPUT_CLASS, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { formatWorkDate } from "@/components/attendance/attendance-today";
import {
  OT_BTN_PRIMARY,
  OT_BTN_SECONDARY,
  OtAlert,
  OtModal,
  OtStatusChip,
  formatOtHours,
  otCall,
  useOtErrorText,
  useOtTypeLabel,
} from "@/components/attendance/ot-shared";
import { OT_REASON_MAX, type OtLevel, type OtRequestApi } from "@/lib/attendance/ot-model";
import { cn } from "@/lib/utils";

// Tab "Duyệt OT" (Commercial Manager, People, CEO — OGS-195, W39): bảng phiếu đang chờ ĐÚNG cấp của người xem (máy chủ lọc). Tick nhiều
// dòng (có ô chọn tất cả) → Duyệt hoặc Trả sửa (hộp nhập lý do, lý do trống không bấm được). Cả lô chạy 1 lần ở máy chủ — có dòng lỗi
// thì không dòng nào đổi, câu báo nêu mã dòng lỗi.

const PENDING_URL = "/api/v1/attendance/ot/pending";
const DECIDE_URL = "/api/v1/attendance/ot/decide";
const CHECKBOX = "size-4 cursor-pointer accent-os-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";

export function OtApprovePanel() {
  const t = useTranslations("components.attendance.ot");
  const locale = useLocale();
  const typeLabel = useOtTypeLabel();
  const errorText = useOtErrorText();
  const [data, setData] = useState<{ level: OtLevel; items: OtRequestApi[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<"approve" | "return" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const r = await otCall<{ level: OtLevel; items: OtRequestApi[] }>(PENDING_URL);
    if (r.ok) {
      setData(r.data);
      setLoadFailed(false);
      // Bỏ tick các phiếu không còn trong danh sách.
      const ids = new Set(r.data.items.map((i) => i.id));
      setPicked((prev) => new Set([...prev].filter((id) => ids.has(id))));
    } else setLoadFailed(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const items = useMemo(() => data?.items ?? [], [data]);
  const allPicked = items.length > 0 && items.every((i) => picked.has(i.id));
  const somePicked = picked.size > 0;
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(items.map((i) => i.id)));

  const decide = async (decision: "approve" | "return") => {
    if (!somePicked || busy) return;
    setBusy(decision);
    setError(null);
    const ids = [...picked];
    const r = await otCall<{ count: number }>(DECIDE_URL, { method: "POST", body: { ids, decision, reason: decision === "return" ? reason : undefined } });
    setBusy(null);
    if (!r.ok) {
      setError(errorText(r));
      if (decision === "return") setReturnOpen(false);
      return;
    }
    toast.success(decision === "approve" ? t("approve.approved", { count: r.data.count }) : t("approve.returned", { count: r.data.count }));
    setPicked(new Set());
    setReturnOpen(false);
    setReason("");
    await load();
  };

  const columns: OsColumn<OtRequestApi>[] = [
    {
      key: "pick",
      header: t("col.pick"),
      className: "w-12",
      cell: (r) => (
        <input
          type="checkbox"
          data-ot-pick={r.code}
          checked={picked.has(r.id)}
          onChange={() => toggle(r.id)}
          aria-label={t("approve.selectRow", { code: r.code })}
          className={CHECKBOX}
        />
      ),
    },
    { key: "code", header: t("col.code"), mobile: "title", cell: (r) => <span className="font-semibold tabular-nums">{r.code}</span> },
    { key: "user", header: t("col.user"), cell: (r) => r.user_name ?? t("empty") },
    { key: "department", header: t("col.department"), cell: (r) => r.department ?? t("empty") },
    { key: "date", header: t("col.date"), cell: (r) => <span className="capitalize">{formatWorkDate(r.ot_date, locale, "short")}</span> },
    { key: "time", header: t("col.time"), cell: (r) => <span className="tabular-nums">{`${r.from_time}–${r.to_time}`}</span> },
    { key: "hours", header: t("col.hours"), cell: (r) => <span className="tabular-nums">{formatOtHours(r.hours, locale)}</span> },
    { key: "type", header: t("col.type"), cell: (r) => typeLabel(r.ot_type) },
    { key: "description", header: t("col.description"), cell: (r) => <span className="line-clamp-2 break-words">{r.description}</span> },
    { key: "status", header: t("col.status"), mobile: "status", cell: (r) => <OtStatusChip status={r.status} /> },
  ];

  const subtitle = data ? t(`approve.subtitle.${data.level}`) : undefined;

  return (
    <div data-ot-panel="approve">
      <SectionCard title={t("approve.title")} subtitle={subtitle}>
        {data ? (
          items.length === 0 ? (
            <ScreenEmpty title={t("approve.empty")} hint={t("approve.emptyHint")} />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-os-line px-3 text-[13px] text-os-ink">
                  <input type="checkbox" data-ot-pick-all checked={allPicked} onChange={toggleAll} className={CHECKBOX} />
                  {t("approve.selectAll")}
                </label>
                <span className="text-[13px] text-slate-600" aria-live="polite">
                  {t("approve.selected", { count: picked.size })}
                </span>
                <div className="ml-auto flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-ot-approve
                    disabled={!somePicked || busy !== null}
                    aria-busy={busy === "approve" || undefined}
                    onClick={() => void decide("approve")}
                    className={OT_BTN_PRIMARY}
                  >
                    <Check size={16} aria-hidden />
                    {busy === "approve" ? t("approve.working") : t("approve.approve")}
                  </button>
                  <button
                    type="button"
                    data-ot-return
                    disabled={!somePicked || busy !== null}
                    onClick={() => {
                      setError(null);
                      setReturnOpen(true);
                    }}
                    className={OT_BTN_SECONDARY}
                  >
                    <Undo2 size={16} aria-hidden />
                    {t("approve.return")}
                  </button>
                </div>
              </div>
              {error && <OtAlert>{error}</OtAlert>}
              <OsTable columns={columns} rows={items} rowKey={(r) => r.id} />
            </div>
          )
        ) : loading ? (
          <ScreenLoading variant="table" rows={4} />
        ) : loadFailed ? (
          <ScreenError title={t("loadError")} onRetry={() => void load()} />
        ) : null}
      </SectionCard>

      <OtModal
        open={returnOpen}
        title={t("approve.returnTitle", { count: picked.size })}
        busy={busy === "return"}
        onClose={() => setReturnOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setReturnOpen(false)} disabled={busy === "return"} className={OT_BTN_SECONDARY}>
              {t("form.cancel")}
            </button>
            <button
              type="button"
              data-ot-return-confirm
              disabled={!reason.trim() || busy !== null}
              aria-busy={busy === "return" || undefined}
              onClick={() => void decide("return")}
              className={cn(OT_BTN_PRIMARY, "bg-red-600 hover:bg-red-700")}
            >
              {busy === "return" ? t("approve.working") : t("approve.return")}
            </button>
          </>
        }
      >
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">{t("approve.returnReason")}</span>
          <textarea
            rows={3}
            required
            maxLength={OT_REASON_MAX}
            value={reason}
            placeholder={t("approve.returnPlaceholder")}
            onChange={(e) => setReason(e.target.value)}
            className={cn(OS_INPUT_CLASS, "h-auto py-2")}
          />
        </label>
        <p className="text-[12px] text-slate-500">{t("approve.returnHint")}</p>
      </OtModal>
    </div>
  );
}
