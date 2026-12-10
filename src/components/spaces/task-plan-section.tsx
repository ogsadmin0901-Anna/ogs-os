"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CalendarPlus, CalendarRange, ExternalLink, LoaderCircle, Plus, Trash2, X } from "lucide-react";
import { getCalendarTaskPlan } from "@/actions/calendar-tasks";
import { createTimeBlock, deleteTimeBlock, updateTimeBlock } from "@/actions/time-blocks";
import { actionErrorMessage } from "@/lib/action-error";
import { blockSpan, formatDayMonth, formatMinutes, isYmd, MINUTES_PER_DAY, vnInstant, vnToday } from "@/lib/calendar-time";
import { formatHm } from "@/lib/calendar-task-metrics";
import { planSlots, TASK_PLAN_MAX_SLOTS } from "@/lib/task-plan";
import { blockRangeError } from "@/lib/validations/time-block";
import type { CalendarTaskEvent, CalendarTaskRef } from "@/lib/time-block-types";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Mục "Kế hoạch" của work item / subtask (Backlog). Có đủ Start Date + Due Date + Estimate → nhập số khung giờ, bấm Tạo
// → tự chia Estimate thành N khung rải từ Start → Due (src/lib/task-plan.ts) và tạo khối thời gian gắn việc trên
// Calendar của NGƯỜI TẠO (createTimeBlock — cùng luật quyền, thông báo như trên Calendar; trùng giờ với lịch khác vẫn
// được). Mỗi khung sửa ngày / giờ tại chỗ → tự cập nhật (updateTimeBlock); thêm khung lẻ bằng tay vẫn được.
// Không đổi Start / Due / Estimate hay người được giao của việc. Mốc đã xếp: getCalendarTaskPlan.

/** Chọn đủ rồi mà không sửa tiếp trong khoảng này → tự lưu (rời khỏi dòng / Enter thì lưu ngay). */
const AUTO_SAVE_DELAY_MS = 1500;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const FIELD = `h-8 rounded-md border border-slate-200 bg-white px-2 text-[12px] tabular-nums text-slate-800 hover:border-slate-300 focus:border-blue-400 ${FOCUS_RING} disabled:border-transparent disabled:bg-transparent disabled:text-slate-600`;

type SlotRange = { startAt: Date; endAt: Date };
type SlotValue = { date: string; start: string; end: string };

const EMPTY_SLOT: SlotValue = { date: "", start: "", end: "" };

interface Props {
  task: CalendarTaskRef;
  /** "YYYY-MM-DD" hoặc "" (state của panel cha). */
  startDate: string;
  deadline: string;
  /** Estimate (giờ) — null / ≤ 0 = chưa có. */
  estimate: number | null;
  /** Lý do chưa xếp lịch được (vd việc còn ở Discovery) — null = xếp được. */
  blockedReason?: string | null;
}

/** "HH:MM" → phút trong ngày (null = sai định dạng). */
function parseHm(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes <= MINUTES_PER_DAY ? minutes : null;
}

/** null = chưa chọn đủ · { error } = đủ nhưng sai · range = lưu được. */
function slotRange({ date, start, end }: SlotValue): SlotRange | { error: string } | null {
  const startMin = parseHm(start);
  const endMin = parseHm(end);
  if (!isYmd(date) || startMin === null || endMin === null) return null;
  const startAt = vnInstant(date, startMin);
  const endAt = vnInstant(date, endMin);
  const error = blockRangeError(startAt, endAt);
  return error ? { error } : { startAt, endAt };
}

function eventValue(event: CalendarTaskEvent): SlotValue {
  const { day, startMin, endMin } = blockSpan(new Date(event.startAt), new Date(event.endAt));
  return { date: day, start: formatMinutes(startMin), end: formatMinutes(endMin) };
}

function outsidePlan(date: string, startDate: string, deadline: string): boolean {
  if (!isYmd(date)) return false;
  return (isYmd(startDate) && date < startDate) || (isYmd(deadline) && date > deadline);
}

export function TaskPlanSection({ task, startDate, deadline, estimate, blockedReason = null }: Props) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.taskPlanSection");
  const [events, setEvents] = useState<CalendarTaskEvent[] | null>(null);
  const [eventCount, setEventCount] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draftKeys, setDraftKeys] = useState<number[]>([]);
  const nextKey = useRef(1);
  const [count, setCount] = useState("");
  const [generating, setGenerating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const { kind, id } = task;
  const link = { workItemId: kind === "item" ? id : null, subtaskId: kind === "subtask" ? id : null };

  const load = useCallback(async () => {
    try {
      const plan = await getCalendarTaskPlan({ task: { kind, id } });
      setEvents(plan.events);
      setEventCount(plan.eventCount);
      setLoadError(null);
    } catch (err) {
      setLoadError(actionErrorMessage(err, t("khongTaiDuocKeHoach")));
    }
    setNow(Date.now());
  }, [kind, id, t]);

  useEffect(() => { load(); }, [load]);

  // Mốc đã xếp: sớm nhất trước (server trả mới nhất trước).
  const slots = useMemo(() => (events ? [...events].sort((a, b) => a.startAt.localeCompare(b.startAt)) : []), [events]);

  // Tự chia: cần đủ Start ≤ Due + Estimate.
  const hasEstimate = estimate !== null && estimate > 0;
  const canGenerate = isYmd(startDate) && isYmd(deadline) && deadline >= startDate && hasEstimate;
  const slotCount = Math.floor(Number(count));
  const validCount = Number.isFinite(slotCount) && slotCount >= 1 && slotCount <= TASK_PLAN_MAX_SLOTS;
  const preview = canGenerate && validCount
    ? planSlots({ startDate, deadline, estimateHours: estimate, count: slotCount, today: vnToday() })
    : [];

  async function generate() {
    if (preview.length === 0) return;
    setGenerating(true);
    let created = 0;
    let firstError: string | null = null;
    for (const slot of preview) {
      try {
        await createTimeBlock({
          startAt: vnInstant(slot.date, slot.startMin).toISOString(),
          endAt: vnInstant(slot.date, slot.endMin).toISOString(),
          ...link,
        });
        created++;
      } catch (err) {
        firstError ??= actionErrorMessage(err, t("khongTaoDuocLich"));
      }
    }
    setGenerating(false);
    if (created > 0) {
      toast.success(t("daTaoKhungGioTren", { created }));
      setCount("");
      await load();
    }
    if (firstError) toast.error(created > 0 ? t("khungChuaTaoDuoc", { value: preview.length - created, firstError }) : firstError);
  }

  async function createSlot(key: number, range: SlotRange) {
    await createTimeBlock({ startAt: range.startAt.toISOString(), endAt: range.endAt.toISOString(), ...link });
    setDraftKeys((keys) => keys.filter((k) => k !== key));
    toast.success(t("daThemKhungGioLen"));
    await load();
  }

  async function moveSlot(event: CalendarTaskEvent, range: SlotRange) {
    await updateTimeBlock(event.id, { startAt: range.startAt.toISOString(), endAt: range.endAt.toISOString() });
    toast.success(t("daCapNhatKhungGio"));
    await load();
  }

  async function removeSlot(event: CalendarTaskEvent) {
    const value = eventValue(event);
    if (!window.confirm(t("xoaKhungKhoiCalendar", { value: formatDayMonth(value.date, locale), start: value.start, end: value.end }))) return;
    setDeletingId(event.id);
    try {
      await deleteTimeBlock(event.id);
      toast.success(t("daXoaKhungGioKhoi"));
      await load();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuocKhungGio")));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <Section title={t("keHoach")} action={eventCount > 0 ? t("soKhungTrenLich", { count: eventCount }) : undefined}>
      <div className="space-y-2.5 px-1">
        {/* === Tự chia theo Start → Due + Estimate === */}
        {blockedReason ? (
          <p className="text-[12px] text-slate-500">{blockedReason}</p>
        ) : canGenerate ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`plan-count-${id}`} className="text-[12px] font-medium text-slate-500">{t("soKhungGio")}</label>
              <input id={`plan-count-${id}`} type="number" inputMode="numeric" min={1} max={TASK_PLAN_MAX_SLOTS} step={1}
                value={count} disabled={generating} placeholder="VD 3"
                onChange={(e) => setCount(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); generate(); } }}
                className={`${FIELD} w-[72px]`} />
              <button type="button" onClick={generate} disabled={!validCount || generating}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-medium text-white hover:bg-blue-700 disabled:opacity-50 ${FOCUS_RING}`}>
                {generating ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <CalendarPlus size={13} aria-hidden />}
                {t("taoKeHoach")}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              {preview.length > 0
                ? t("seTaoKhungTrenCalendar", { length: preview.length, value: preview.map((s) => `${formatDayMonth(s.date, locale)} ${formatMinutes(s.startMin)}–${formatMinutes(s.endMin)}`).join(" · ") })
                : t("estimateNhapSoKhung1", { value: formatHm((estimate ?? 0) * 60), value2: formatDayMonth(startDate, locale), value3: formatDayMonth(deadline, locale), TASK_PLAN_MAX_SLOTS })}
            </p>
          </div>
        ) : (
          <p className="text-[12px] text-slate-400">{t("nhapDuStartDateDue")}</p>
        )}

        {/* === Khung đã xếp lên Calendar — sửa ngày / giờ tại chỗ === */}
        {loadError ? (
          <p className="text-[12px] text-red-600">{loadError}</p>
        ) : events === null ? (
          <p className="flex items-center gap-1.5 text-[12px] text-slate-400"><LoaderCircle size={12} className="animate-spin" aria-hidden />{t("dangTai")}</p>
        ) : (
          slots.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {slots.map((event) => {
                const value = eventValue(event);
                const past = now !== null && Date.parse(event.endAt) <= now;
                const minutes = (Date.parse(event.endAt) - Date.parse(event.startAt)) / 60_000;
                return (
                  <li key={`${event.id}|${event.startAt}|${event.endAt}`} className="px-2 py-1.5">
                    <SlotEditor initial={value} disabled={!event.canEdit} onSave={(range) => moveSlot(event, range)}
                      startDate={startDate} deadline={deadline}
                      actions={
                        <>
                          <Link href={`/calendar?date=${value.date}&person=${event.user.id}`} target="_blank" title={t("moTrenCalendar")}
                            className={`shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-600 ${FOCUS_RING}`}>
                            <ExternalLink size={13} aria-hidden />
                            <span className="sr-only">{t("moTrenCalendar")}</span>
                          </Link>
                          {event.canEdit && (
                            <button type="button" onClick={() => removeSlot(event)} disabled={deletingId !== null} title={t("xoaKhungGio")}
                              className={`shrink-0 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 ${FOCUS_RING}`}>
                              {deletingId === event.id ? <LoaderCircle size={13} className="animate-spin" aria-hidden /> : <Trash2 size={13} aria-hidden />}
                              <span className="sr-only">{t("xoaKhungGio")}</span>
                            </button>
                          )}
                        </>
                      }
                      meta={
                        <>
                          <UserCardTrigger userId={event.user.id} name={event.user.name}>
                            <span className="hover:underline">{event.user.name}</span>
                          </UserCardTrigger>
                          {event.subtask ? ` · ${event.subtask.key ?? event.subtask.title}` : ""}
                          {` · ${formatHm(minutes)}`}
                          {past && t("daQua")}
                        </>
                      } />
                  </li>
                );
              })}
            </ul>
          )
        )}

        {/* === Thêm khung lẻ bằng tay === */}
        {!blockedReason && (
          <>
            {draftKeys.length > 0 && (
              <ul className="space-y-1.5">
                {draftKeys.map((key) => (
                  <li key={key}>
                    <SlotEditor initial={EMPTY_SLOT} autoFocus onSave={(range) => createSlot(key, range)}
                      startDate={startDate} deadline={deadline}
                      actions={
                        <button type="button" onClick={() => setDraftKeys((keys) => keys.filter((k) => k !== key))} title={t("boKhungNay")}
                          className={`rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 ${FOCUS_RING}`}>
                          <X size={14} aria-hidden />
                          <span className="sr-only">{t("boKhungNay")}</span>
                        </button>
                      }
                      meta={t("chonDuNgayGioBat")} />
                  </li>
                ))}
              </ul>
            )}
            <button type="button" onClick={() => setDraftKeys((keys) => [...keys, nextKey.current++])}
              className={`inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-slate-300 px-2.5 text-[12px] font-medium text-slate-600 hover:border-blue-400 hover:text-blue-600 ${FOCUS_RING}`}>
              <Plus size={13} aria-hidden />{t("themKhungGio")}
            </button>
          </>
        )}
      </div>
    </Section>
  );
}

/**
 * 1 khung giờ: ngày + giờ bắt đầu → kết thúc. Chọn đủ, hợp lệ và khác giá trị đã lưu → tự lưu khi rời khỏi dòng / Enter,
 * hoặc sau AUTO_SAVE_DELAY_MS không sửa gì. Lỗi (quyền…) → hiện lý do, chỉ thử lại khi đổi giá trị.
 */
function SlotEditor({ initial, disabled = false, autoFocus = false, onSave, startDate, deadline, actions, meta }: {
  initial: SlotValue;
  disabled?: boolean;
  autoFocus?: boolean;
  onSave: (range: SlotRange) => Promise<void>;
  startDate: string;
  deadline: string;
  actions: ReactNode;
  meta: ReactNode;
}) {
  const t = useTranslations("components.spaces.taskPlanSection");
  const [value, setValue] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Bộ giá trị đã lưu / đã thử — không gửi lại cùng giá trị. */
  const attempted = useRef(`${initial.date}|${initial.start}|${initial.end}`);
  const range = useMemo(() => slotRange(value), [value]);
  const signature = `${value.date}|${value.start}|${value.end}`;

  const submit = useCallback(async () => {
    if (!range || "error" in range || saving || attempted.current === signature) return;
    attempted.current = signature;
    setSaving(true);
    setError(null);
    try {
      await onSave(range);
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuocKhungGio")));
    }
    setSaving(false);
  }, [range, saving, signature, onSave, t]);

  // Chọn đủ rồi dừng tay → tự lưu.
  useEffect(() => {
    if (!range || "error" in range || attempted.current === signature) return;
    const timer = setTimeout(submit, AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [signature, range, submit]);

  const set = (patch: Partial<SlotValue>) => { setValue((v) => ({ ...v, ...patch })); setError(null); };
  const shownError = error ?? (range && "error" in range ? range.error : null);
  const locked = disabled || saving;

  return (
    <div className="space-y-0.5"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) submit(); }}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <input type="date" aria-label={t("ngay")} value={value.date} disabled={locked} autoFocus={autoFocus}
          onChange={(e) => set({ date: e.target.value })} className={`${FIELD} w-[140px]`} />
        <input type="time" aria-label={t("gioBatDau")} step={900} value={value.start} disabled={locked}
          onChange={(e) => set({ start: e.target.value })} className={`${FIELD} w-[96px]`} />
        <span className="text-[12px] text-slate-400">→</span>
        <input type="time" aria-label={t("gioKetThuc")} step={900} value={value.end} disabled={locked}
          onChange={(e) => set({ end: e.target.value })} className={`${FIELD} w-[96px]`} />
        {saving && <LoaderCircle size={13} className="animate-spin text-slate-400" aria-label={t("dangLuu")} />}
        <span className="ml-auto flex items-center gap-0.5">{actions}</span>
      </div>
      {shownError ? (
        <p className="text-[11px] text-red-600">{shownError}</p>
      ) : (
        <p className="truncate text-[11px] text-slate-500">
          {meta}
          {outsidePlan(value.date, startDate, deadline) && (
            <span className="text-amber-600"> · <CalendarRange size={11} className="inline" aria-hidden /> {t("ngoaiStartDue")}</span>
          )}
        </p>
      )}
    </div>
  );
}
