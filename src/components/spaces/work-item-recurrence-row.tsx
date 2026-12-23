"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Repeat } from "lucide-react";
import { getTaskRecurrence, setTaskRecurrence, type TaskRecurrenceView } from "@/actions/task-recurrence";
import { FieldRow } from "@/components/panel/panel-kit";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { toastActionError } from "@/lib/toast-helpers";
import { MONTH_DAY_LAST, type RecurrenceRule } from "@/lib/recurrence/recurrence-model";
import {
  QuickCreateRecurrenceFields,
  draftOfRule,
  recurrenceDraftBlocked,
  recurrenceInputOf,
  type RecurrenceDraft,
} from "@/components/quick-create/quick-create-recurrence-fields";

// OGS-215 — ô "Lặp lại" trong Details của khung chi tiết việc: tóm tắt quy tắc (kiểu lặp, thứ / ngày, kết thúc, số lần đã có, nhắc
// trước) + "Sửa" (hộp thoại dùng lại khối "Lặp lại & nhắc việc" của form Tạo việc) + "Dừng lặp" (hỏi lại trước). Việc sinh tự động từ việc
// lặp khác / từ mẫu → chỉ ghi nguồn, không sửa ở đây. Máy chủ kiểm quyền sửa việc + chuẩn hoá lại (src/actions/task-recurrence.ts).
// `hideWhenNone`: form gọn chỉ hiện ô khi việc đang có lặp (để dừng được), không chen thêm ô khi chưa lặp.

const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

export function WorkItemRecurrenceRow({ workItemId, hideWhenNone = false }: { workItemId: string; hideWhenNone?: boolean }) {
  const t = useTranslations("components.spaces.workItemRecurrenceRow");
  const tr = useTranslations("components.quickCreate.recurrence");
  const router = useRouter();
  const [loaded, setLoaded] = useState<{ id: string; view: TaskRecurrenceView } | null>(null);
  const view = loaded?.id === workItemId ? loaded.view : null;
  const [editing, setEditing] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getTaskRecurrence(workItemId)
      .then((next) => {
        if (alive) setLoaded({ id: workItemId, view: next });
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn, các ô khác vẫn dùng bình thường.
      .catch(() => {
        if (alive) setLoaded(null);
      });
    return () => {
      alive = false;
    };
  }, [workItemId]);

  const save = useCallback(
    async (draft: RecurrenceDraft | null) => {
      setBusy(true);
      try {
        const next = await setTaskRecurrence(workItemId, {
          recurrence: draft ? (recurrenceInputOf(draft) ?? null) : null,
          ...(draft ? { remindBefore: draft.remindBefore } : {}),
        });
        setLoaded({ id: workItemId, view: next });
        setEditing(false);
        setConfirmStop(false);
        toast.success(draft && draft.kind !== "none" ? t("daLuu") : t("daDungToast"));
        router.refresh();
      } catch (err) {
        toastActionError(err, t("khongLuuDuoc"));
      } finally {
        setBusy(false);
      }
    },
    [workItemId, router, t],
  );

  if (!view) return null;
  if (hideWhenNone && !view.rule && view.source === "own") return null;

  function ruleText(rule: RecurrenceRule): string {
    const parts: string[] = [tr(`kind.${rule.kind}`)];
    if (rule.kind === "weekly") parts.push(rule.weekdays.map((d) => tr(`weekday.${d}`)).join(", "));
    if (rule.kind === "monthly") parts.push(rule.monthDay === MONTH_DAY_LAST ? tr("ngayCuoiThang") : t("ngayThang", { day: rule.monthDay ?? "1" }));
    if (rule.kind === "custom") parts[0] = t("moiN", { n: rule.customEvery ?? 1, unit: tr(`unit.${rule.customUnit ?? "day"}`) });
    if (rule.endKind === "until" && rule.endDate) parts.push(t("denNgay", { date: dmy(rule.endDate) }));
    if (rule.endKind === "count" && rule.endCount) parts.push(t("soLan", { done: view!.generatedCount, total: rule.endCount }));
    if (view!.remindBefore !== "none") parts.push(t("nhacTruoc", { value: tr(`remind.${view!.remindBefore}`) }));
    return parts.join(" · ");
  }

  let text: string;
  if (view.source === "recurrence") text = view.originTitle ? t("sinhTuViecLap", { title: view.originTitle }) : t("sinhTuViecLapKhongTen");
  else if (view.source === "template") text = t("sinhTheoMau");
  else if (view.rule) text = view.ended ? `${ruleText(view.rule)} · ${t("daKetThuc")}` : ruleText(view.rule);
  else text = view.ended ? t("daDung") : tr("kind.none");

  const active = !!view.rule && !view.ended;
  return (
    <FieldRow label={tr("lapLai")}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-recurrence-row>
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-slate-700">
          {view.rule && <Repeat size={13} aria-hidden className="shrink-0 text-slate-500" />}
          <span className="min-w-0 break-words" data-recurrence-summary>{text}</span>
        </span>
        {view.canEdit && (
          <span className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)} disabled={busy} data-recurrence-edit>
              {view.rule ? t("sua") : t("datLap")}
            </Button>
            {active && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmStop(true)} disabled={busy} data-recurrence-stop
                className="text-red-600 hover:text-red-700">
                {t("dungLap")}
              </Button>
            )}
          </span>
        )}
      </div>
      {editing && typeof document !== "undefined" &&
        createPortal(
          <EditDialog initial={draftOfRule(view.rule, view.remindBefore)} busy={busy} onCancel={() => setEditing(false)} onSave={(d) => void save(d)} />,
          document.body,
        )}
      <ConfirmDialog
        open={confirmStop}
        title={t("xacNhanDungTieuDe")}
        description={t("xacNhanDung")}
        confirmLabel={t("dungLap")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangLuu")}
        onConfirm={() => void save(null)}
        onCancel={() => setConfirmStop(false)}
      />
    </FieldRow>
  );
}

function EditDialog({ initial, busy, onCancel, onSave }: { initial: RecurrenceDraft; busy: boolean; onCancel: () => void; onSave: (d: RecurrenceDraft) => void }) {
  const t = useTranslations("components.spaces.workItemRecurrenceRow");
  const tr = useTranslations("components.quickCreate.recurrence");
  const [draft, setDraft] = useState(initial);
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel, busy]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} data-recurrence-dialog
        className="relative max-h-[90vh] w-[min(94vw,560px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={titleId} className="mb-3 text-[15px] font-semibold text-slate-900">{tr("tieuDe")}</h3>
        <QuickCreateRecurrenceFields value={draft} onChange={setDraft} disabled={busy} />
        <p className="mt-2 text-[12px] text-slate-500">{t("ghiChuSua")}</p>
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{t("huy")}</Button>
          <Button size="sm" disabled={busy || recurrenceDraftBlocked(draft)} onClick={() => onSave(draft)}>
            {busy ? t("dangLuu") : t("luu")}
          </Button>
        </div>
      </div>
    </div>
  );
}
