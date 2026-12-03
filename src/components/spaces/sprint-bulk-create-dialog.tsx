"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { toast } from "sonner";
import { bulkCreateSprints } from "@/actions/sprints";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { toastActionError } from "@/lib/toast-helpers";
import { dayOfWeek, formatDayMonth, VN_WEEKDAY_LONG, VN_WEEKDAY_SHORT, vnToday, type Ymd } from "@/lib/calendar-time";
import type { SprintLike } from "@/lib/sprint-naming";
import {
  BULK_SPRINT_MAX,
  MAX_EVERY_WEEKS,
  checkPlannedSprint,
  defaultPlanSettings,
  generateSprintPlan,
  isValidPeriod,
  normalizeCadence,
  type PlanPeriodKind,
  type PlannedSprint,
  type PlannedSprintCheck,
} from "@/lib/sprint-plan";
import { CustomSelect } from "@/components/custom-select";

interface SprintBulkCreateDialogProps {
  spaceId: string;
  /** Sprint đã có của space — suy ra nhịp mặc định + đánh dấu dòng trùng. */
  sprints: readonly SprintLike[];
  onClose: () => void;
  onCreated: () => void;
}

interface BulkForm {
  kind: PlanPeriodKind;
  year: string;
  month: number;
  quarter: number;
  weekday: number;
  lengthDays: string;
  everyWeeks: number;
  pattern: string;
}

interface RowOverride { name?: string; checked?: boolean }
type PreviewRow = PlannedSprint & PlannedSprintCheck & { checked: boolean };

/** Thứ trong select: T2 … T7, CN. */
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const QUARTERS = [1, 2, 3, 4];
const EVERY_WEEKS = Array.from({ length: MAX_EVERY_WEEKS }, (_, i) => i + 1);

const LABEL = "text-[12px] font-medium text-slate-500";
const CONTROL = "h-8 rounded-md border border-slate-200 bg-white px-2 text-[13px] text-slate-700 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

const rangeLabel = (start: Ymd, end: Ymd) =>
  `${VN_WEEKDAY_SHORT[dayOfWeek(start)]} ${formatDayMonth(start)} → ${VN_WEEKDAY_SHORT[dayOfWeek(end)]} ${formatDayMonth(end)}`;

/** Hộp "Tạo sprint hàng loạt": chọn tháng / quý + nhịp + mẫu tên → xem trước, sửa tên / bỏ chọn từng dòng → tạo. */
export function SprintBulkCreateDialog({ spaceId, sprints, onClose, onCreated }: SprintBulkCreateDialogProps) {
  // Mặc định chốt lúc mở (nhịp + kỳ theo sprint cuối, xem lib/sprint-plan.ts).
  const [defaults] = useState(() => defaultPlanSettings(sprints, vnToday()));
  const [form, setForm] = useState<BulkForm>(() => ({
    kind: defaults.period.kind,
    year: String(defaults.period.year),
    month: defaults.period.month,
    quarter: defaults.period.quarter,
    weekday: defaults.cadence.weekday,
    lengthDays: String(defaults.cadence.lengthDays),
    everyWeeks: defaults.cadence.everyWeeks,
    pattern: defaults.pattern,
  }));
  // Sửa tên / bỏ chọn theo ngày bắt đầu; đổi thiết lập → xem trước dựng lại → bỏ hết chỉnh tay.
  const [overrides, setOverrides] = useState<Record<Ymd, RowOverride>>({});
  const [busy, setBusy] = useState(false);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const titleId = useId();
  const patternHintId = useId();

  useEffect(() => {
    // Capture trên window → chạy trước Esc của side-panel / menu bên dưới.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  const anchor = defaults.cadence.anchor;
  const { periodValid, cadence, plan } = useMemo(() => {
    const period = { kind: form.kind, year: Number(form.year), month: form.month, quarter: form.quarter };
    const cadence = normalizeCadence({ weekday: form.weekday, lengthDays: Number(form.lengthDays), everyWeeks: form.everyWeeks, anchor });
    const plan = generateSprintPlan(period, cadence, form.pattern).map((row) => ({ ...row, ...checkPlannedSprint(row, sprints) }));
    return { periodValid: isValidPeriod(period), cadence, plan };
  }, [form, anchor, sprints]);
  const maxLength = cadence.everyWeeks * 7;
  const rows: PreviewRow[] = plan.map((row) => {
    const override = overrides[row.startDate];
    return { ...row, name: override?.name ?? row.name, checked: override?.checked ?? (!row.overlapWith && !row.beforeLatest) };
  });
  const selected = rows.filter((r) => r.checked);
  const hasEmptyName = selected.some((r) => !r.name.trim());
  const tooMany = selected.length > BULK_SPRINT_MAX;
  const canSubmit = !busy && selected.length > 0 && !hasEmptyName && !tooMany;

  function update(patch: Partial<BulkForm>) {
    setForm((f) => ({ ...f, ...patch }));
    setOverrides({});
  }

  function overrideRow(start: Ymd, patch: RowOverride) {
    setOverrides((o) => ({ ...o, [start]: { ...o[start], ...patch } }));
  }

  async function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    try {
      const { count } = await bulkCreateSprints({
        spaceId,
        sprints: selected.map((r) => ({ name: r.name.trim(), startDate: r.startDate, endDate: r.endDate })),
      });
      toast.success(`Đã tạo ${count} sprint`);
      onCreated();
    } catch (err) {
      toastActionError(err, "Không tạo được sprint");
    } finally {
      setBusy(false);
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-4" onMouseDown={busy ? undefined : onClose}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-slate-200 bg-white shadow-2xl">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 id={titleId} className="text-[15px] font-semibold text-slate-900">Tạo sprint hàng loạt</h2>
            <button type="button" onClick={onClose} disabled={busy} aria-label="Đóng"
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              <X size={16} strokeWidth={2} />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Kỳ: tháng / quý + năm */}
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <span className={`block ${LABEL}`}>Theo</span>
                <div role="group" aria-label="Tạo theo" className="flex h-8 rounded-md border border-slate-200 p-0.5">
                  {(["month", "quarter"] as const).map((kind) => (
                    <button key={kind} type="button" aria-pressed={form.kind === kind} onClick={() => update({ kind })}
                      className={`rounded px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${form.kind === kind ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                      {kind === "month" ? "Tháng" : "Quý"}
                    </button>
                  ))}
                </div>
              </div>
              <label className="space-y-1">
                <span className={`block ${LABEL}`}>{form.kind === "month" ? "Tháng" : "Quý"}</span>
                {form.kind === "month" ? (
                  <CustomSelect size="sm" aria-label="Tháng" value={String(form.month)} onChange={(v) => update({ month: Number(v) })}
                    options={MONTHS.map((m) => ({ value: String(m), label: `Tháng ${m}` }))} />
                ) : (
                  <CustomSelect size="sm" aria-label="Quý" value={String(form.quarter)} onChange={(v) => update({ quarter: Number(v) })}
                    options={QUARTERS.map((q) => ({ value: String(q), label: `Quý ${q} (T${q * 3 - 2}–T${q * 3})` }))} />
                )}
              </label>
              <label className="space-y-1">
                <span className={`block ${LABEL}`}>Năm</span>
                <input type="number" inputMode="numeric" min={2000} max={2100} value={form.year}
                  onChange={(e) => update({ year: e.target.value })} className={`${CONTROL} w-24 tabular-nums`} />
              </label>
            </div>

            {/* Nhịp sprint */}
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1">
                <span className={`block ${LABEL}`}>Bắt đầu vào</span>
                <CustomSelect size="sm" aria-label="Bắt đầu vào" value={String(form.weekday)} onChange={(v) => update({ weekday: Number(v) })}
                  options={WEEKDAY_ORDER.map((d) => ({ value: String(d), label: VN_WEEKDAY_LONG[d] }))} />
              </label>
              <label className="space-y-1">
                <span className={`block ${LABEL}`}>Dài (ngày)</span>
                <input type="number" inputMode="numeric" min={1} max={maxLength} value={form.lengthDays}
                  onChange={(e) => update({ lengthDays: e.target.value })}
                  onBlur={() => { if (form.lengthDays !== String(cadence.lengthDays)) update({ lengthDays: String(cadence.lengthDays) }); }}
                  className={`${CONTROL} w-20 tabular-nums`} />
              </label>
              <label className="space-y-1">
                <span className={`block ${LABEL}`}>Lặp lại</span>
                <CustomSelect size="sm" aria-label="Lặp lại" value={String(form.everyWeeks)}
                  onChange={(v) => {
                    const everyWeeks = Number(v);
                    update({ everyWeeks, lengthDays: String(Math.min(cadence.lengthDays, everyWeeks * 7)) });
                  }}
                  options={EVERY_WEEKS.map((w) => ({ value: String(w), label: `Mỗi ${w} tuần` }))} />
              </label>
            </div>

            <div className="space-y-1">
              <label className="block space-y-1">
                <span className={`block ${LABEL}`}>Mẫu tên</span>
                <input value={form.pattern} maxLength={100} onChange={(e) => update({ pattern: e.target.value })}
                  aria-describedby={patternHintId} className={`${CONTROL} w-full`} />
              </label>
              <p id={patternHintId} className="text-[12px] text-slate-500">
                Dùng <code className="font-mono text-[11px] text-slate-600">{"{tháng}"}</code> <code className="font-mono text-[11px] text-slate-600">{"{số}"}</code>{" "}
                <code className="font-mono text-[11px] text-slate-600">{"{năm}"}</code> <code className="font-mono text-[11px] text-slate-600">{"{quý}"}</code>.
                Sprint thuộc tháng chứa ngày giữa của nó; số đánh lại từ 1 mỗi tháng.
              </p>
            </div>

            <BulkPreview rows={rows} periodValid={periodValid}
              onToggle={(start, checked) => overrideRow(start, { checked })}
              onRename={(start, name) => overrideRow(start, { name })} />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            <span className={`text-[12px] ${tooMany || hasEmptyName ? "text-red-600" : "text-slate-500"}`}>
              {tooMany ? `Tối đa ${BULK_SPRINT_MAX} sprint mỗi lần`
                : hasEmptyName ? "Có sprint chưa đặt tên"
                : `Đã chọn ${selected.length}/${rows.length}`}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} disabled={busy}
                className="h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
                Huỷ
              </button>
              <button type="submit" disabled={!canSubmit}
                className="h-8 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50">
                {busy ? "Đang tạo…" : `Tạo ${selected.length} sprint`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

interface BulkPreviewProps {
  rows: PreviewRow[];
  periodValid: boolean;
  onToggle: (start: Ymd, checked: boolean) => void;
  onRename: (start: Ymd, name: string) => void;
}

/** Danh sách xem trước, nhóm theo tháng; dòng trùng / trước sprint cuối có nhãn và mặc định không chọn. */
function BulkPreview({ rows, periodValid, onToggle, onRename }: BulkPreviewProps) {
  if (!periodValid) return <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[13px] text-slate-500">Năm không hợp lệ (2000–2100).</p>;
  if (rows.length === 0) return <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[13px] text-slate-500">Không có sprint nào trong kỳ này.</p>;

  return (
    <section aria-label="Xem trước" className="space-y-1">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Xem trước</h3>
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {rows.map((row) => (
          <li key={row.startDate}>
            {row.seq === 1 && (
              <div className="bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-500">Tháng {row.month}/{row.year}</div>
            )}
            <div className={`grid grid-cols-[auto_minmax(0,1fr)_8rem] items-center gap-x-2 gap-y-1 px-3 py-1.5 ${row.checked ? "" : "bg-slate-50/60"}`}>
              <input type="checkbox" checked={row.checked} onChange={(e) => onToggle(row.startDate, e.target.checked)}
                aria-label={`Chọn sprint ${row.name || rangeLabel(row.startDate, row.endDate)}`}
                className="h-4 w-4 accent-blue-600" />
              <input value={row.name} maxLength={100} onChange={(e) => onRename(row.startDate, e.target.value)}
                aria-label={`Tên sprint ${rangeLabel(row.startDate, row.endDate)}`}
                className={`h-7 w-full rounded-md border px-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-100 ${row.checked && !row.name.trim() ? "border-red-300" : "border-slate-200 focus:border-blue-400"} ${row.checked ? "text-slate-800" : "text-slate-500"}`} />
              <span className="whitespace-nowrap text-[12px] tabular-nums text-slate-500">{rangeLabel(row.startDate, row.endDate)}</span>
              {(row.overlapWith || row.beforeLatest) && (
                <span className="col-span-2 col-start-2 flex min-w-0">
                  {row.overlapWith ? (
                    <span title="Trùng ngày với sprint đã có" className="truncate rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                      Trùng “{row.overlapWith}”
                    </span>
                  ) : (
                    <span title="Nằm trước sprint cuối đã có" className="rounded-full border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      Trước sprint cuối
                    </span>
                  )}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
