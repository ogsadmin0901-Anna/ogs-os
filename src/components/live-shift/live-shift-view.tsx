"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Clock, LoaderCircle, Radio, RefreshCw } from "lucide-react";
import { checkInLiveShift, listMyLiveShifts } from "@/actions/live-shifts";
import { actionErrorMessage, actionErrorSource, isActionError } from "@/lib/action-error";
import {
  checkInOpensAt,
  groupShiftsByDay,
  liveShiftPhase,
  LIVE_SHIFT_AHEAD_DAYS,
  LIVE_SHIFT_GONE,
  LIVE_SHIFT_NOTE_MAX,
  type LiveShiftPhase,
  type ShiftTimes,
} from "@/lib/live-shift/live-shift-model";
import { addDays, blockSpan, dayOfWeek, formatDayMonth, formatMinutes, vnMinuteOfDay, weekdayShort, type Ymd } from "@/lib/calendar-time";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";
import { useAppLocale } from "@/components/i18n/use-format";
import type { LiveShiftCheckInView, LiveShiftItem, LiveShiftList } from "@/lib/live-shift/live-shift-types";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { M_BTN_PRIMARY, M_BTN_SECONDARY, M_TEXTAREA } from "@/components/mobile/mobile-ui";

// "Ca live của tôi" (Calendar → ?view=live, OGS-64) — dùng trên điện thoại (khung 360–390 px), máy tính vẫn mở được. Ca live = sự kiện
// Lịch được đánh dấu "Ca live", gắn việc, giao cho mình. Bấm "Check-in" → ghi chú (không bắt buộc) → "Xác nhận" → "Đã check-in lúc
// HH:mm". Nút chỉ bật trong khung giờ (live-shift-model.ts) — theo đồng hồ MÁY CHỦ (lệch giờ máy được bù). Đang gửi → khoá nút; lỗi
// mạng → "Chưa gửi được – Thử lại", giữ ghi chú; bấm lại / thử lại không tạo bản ghi thứ 2 (server trả bản ghi cũ). Ca bị xoá / bỏ
// đánh dấu → báo "Ca không còn" rồi tải lại danh sách. Màn này KHÔNG tạo / sửa / xoá lịch.

const TICK_MS = 30_000;

type LoadState = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

const PHASE_CHIP: Record<LiveShiftPhase, string> = {
  upcoming: "bg-slate-100 text-slate-700",
  open: "bg-rose-50 text-rose-700",
  "checked-in": "bg-emerald-50 text-emerald-700",
  ended: "bg-slate-100 text-slate-500",
};

/** Nhãn trạng thái ca theo ngôn ngữ (OGS-73). */
const PHASE_LABEL = (t: Translate): Record<LiveShiftPhase, string> => ({
  upcoming: t("phaseUpcoming"),
  open: t("phaseOpen"),
  "checked-in": t("phaseCheckedIn"),
  ended: t("phaseEnded"),
});

/** "Hôm nay · 19:00–22:00" · "Mai · …" · "T5 30/10 · …" (giờ VN, chữ theo ngôn ngữ). */
function shiftTimeLabel(t: Translate, shift: ShiftTimes, today: Ymd, locale: AppLocale): string {
  const { day, startMin, endMin } = blockSpan(shift.startAt, shift.endAt);
  const dayText =
    day === today
      ? t("homNay")
      : day === addDays(today, 1)
        ? t("mai")
        : `${weekdayShort(dayOfWeek(day), locale)} ${formatDayMonth(day, locale)}`;
  return `${dayText} · ${formatMinutes(startMin)}–${formatMinutes(endMin)}`;
}

/** "Đã check-in lúc 18:42" (giờ VN). */
const checkedInLabel = (t: Translate, checkedInAt: Date) => t("daCheckInLuc", { time: formatMinutes(vnMinuteOfDay(checkedInAt)) });

/** Đồng hồ máy chủ ước tính (giờ máy + độ lệch lúc tải), cập nhật mỗi 30 giây. */
function useServerNow(serverNowIso: string | null): Date {
  const offsetRef = useRef(0);
  const [now, setNow] = useState(() => (serverNowIso ? new Date(serverNowIso) : new Date()));
  useEffect(() => {
    if (!serverNowIso) return;
    offsetRef.current = Date.parse(serverNowIso) - Date.now();
    setNow(new Date(Date.now() + offsetRef.current));
  }, [serverNowIso]);
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date(Date.now() + offsetRef.current)), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

type SendState = { status: "idle" } | { status: "sending" } | { status: "error"; message: string; retry: boolean };

function CheckInForm({
  shift,
  onDone,
  onGone,
  onCancel,
}: {
  shift: LiveShiftItem;
  onDone: (checkIn: LiveShiftCheckInView) => void;
  onGone: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("components.liveShift.liveShiftView");
  const noteId = useId();
  const [note, setNote] = useState("");
  const [send, setSend] = useState<SendState>({ status: "idle" });
  const sendingRef = useRef(false);

  const submit = async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSend({ status: "sending" });
    try {
      const result = await checkInLiveShift({ timeBlockId: shift.id, note });
      onDone(result.checkIn);
    } catch (err) {
      if (isActionError(err)) {
        const message = actionErrorMessage(err);
        if (actionErrorSource(err) === LIVE_SHIFT_GONE) {
          onGone();
          return;
        }
        setSend({ status: "error", message, retry: false });
      } else {
        // Rớt mạng / lỗi lạ: giữ ghi chú, cho thử lại (server không tạo bản ghi thứ 2).
        const message = t("chuaGuiDuoc");
        setSend({ status: "error", message, retry: true });
      }
    } finally {
      sendingRef.current = false;
    }
  };

  const sending = send.status === "sending";
  return (
    <div className="mt-3 space-y-2.5" data-check-in-form>
      <div>
        <label htmlFor={noteId} className="mb-1 block text-[13px] font-medium text-slate-700">
          {t("ghiChu")} <span className="font-normal text-slate-500">{t("khongBatBuoc")}</span>
        </label>
        <textarea
          id={noteId}
          rows={3}
          value={note}
          maxLength={LIVE_SHIFT_NOTE_MAX}
          disabled={sending}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("ghiChuPlaceholder")}
          className={M_TEXTAREA}
        />
      </div>
      {send.status === "error" && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
          {send.message}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onCancel} disabled={sending} className={M_BTN_SECONDARY}>
          {t("huy")}
        </button>
        <button type="button" onClick={submit} disabled={sending} className={M_BTN_PRIMARY} data-check-in-confirm>
          {sending ? <LoaderCircle size={16} aria-hidden className="animate-spin" /> : send.status === "error" && send.retry && <RefreshCw size={16} aria-hidden />}
          {sending ? t("dangGui") : send.status === "error" && send.retry ? t("thuLai") : t("xacNhan")}
        </button>
      </div>
    </div>
  );
}

function ShiftCard({
  shift,
  today,
  now,
  onCheckedIn,
  onGone,
}: {
  shift: LiveShiftItem;
  today: Ymd;
  now: Date;
  onCheckedIn: (id: string, checkIn: LiveShiftCheckInView) => void;
  onGone: () => void;
}) {
  const t = useTranslations("components.liveShift.liveShiftView");
  const locale = useAppLocale();
  const [open, setOpen] = useState(false);
  const times = { startAt: new Date(shift.startAt), endAt: new Date(shift.endAt) };
  const phase = liveShiftPhase({ ...times, checkedInAt: shift.checkIn ? new Date(shift.checkIn.checkedInAt) : null }, now);
  const task = shift.task;
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm" data-live-shift={shift.id} data-phase={phase}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[15px] font-semibold leading-snug text-slate-900">
          <Clock size={15} aria-hidden className="mr-1 inline-block -translate-y-px text-slate-500" />
          {shiftTimeLabel(t, times, today, locale)}
        </p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold ${PHASE_CHIP[phase]}`}>{PHASE_LABEL(t)[phase]}</span>
      </div>
      <p className="mt-1 break-words text-[14px] text-slate-800">
        {task ? (
          <>
            {task.key && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{task.key}</span>}
            {task.title}
          </>
        ) : (
          <span className="text-slate-500">{t("viecKhongCoQuyen")}</span>
        )}
      </p>
      <p className="mt-0.5 break-words text-[13px] text-slate-600">{t("duAn", { name: shift.project?.name ?? t("khongThuocDuAn") })}</p>
      {task && shift.title !== task.title && <p className="mt-0.5 break-words text-[13px] text-slate-500">{shift.title}</p>}

      {phase === "checked-in" && shift.checkIn && (
        <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-[14px] text-emerald-800" role="status">
          <p className="flex items-center gap-1.5 font-semibold">
            <CheckCircle2 size={16} aria-hidden />
            {checkedInLabel(t, new Date(shift.checkIn.checkedInAt))}
          </p>
          {shift.checkIn.note && <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-emerald-900">{shift.checkIn.note}</p>}
        </div>
      )}
      {phase === "ended" && <p className="mt-3 text-[13px] text-slate-500">{t("caDaKetThuc")}</p>}
      {(phase === "open" || phase === "upcoming") &&
        (open && phase === "open" ? (
          <CheckInForm
            shift={shift}
            onCancel={() => setOpen(false)}
            onGone={onGone}
            onDone={(checkIn) => {
              setOpen(false);
              onCheckedIn(shift.id, checkIn);
            }}
          />
        ) : (
          <>
            <button
              type="button"
              disabled={phase !== "open"}
              onClick={() => setOpen(true)}
              className={`${M_BTN_PRIMARY} mt-3 w-full`}
              data-check-in-button
            >
              <Radio size={16} aria-hidden />
              {t("checkIn")}
            </button>
            {phase === "upcoming" && (
              <p className="mt-1.5 text-center text-[12px] text-slate-500">
                {t("moCheckInLuc", { time: formatMinutes(vnMinuteOfDay(checkInOpensAt(times.startAt))) })}
              </p>
            )}
          </>
        ))}
    </li>
  );
}

function ShiftGroup({ title, shifts, ...rest }: { title: string; shifts: LiveShiftItem[] } & Omit<Parameters<typeof ShiftCard>[0], "shift">) {
  if (shifts.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">{title}</h2>
      <ul className="space-y-2.5">
        {shifts.map((shift) => (
          <ShiftCard key={shift.id} shift={shift} {...rest} />
        ))}
      </ul>
    </section>
  );
}

export function LiveShiftView({ initial, initialError }: { initial: LiveShiftList | null; initialError: string | null }) {
  const t = useTranslations("components.liveShift.liveShiftView");
  const [list, setList] = useState<LiveShiftList | null>(initial);
  const [load, setLoad] = useState<LoadState>(initialError ? { status: "error", message: initialError } : { status: "ready" });
  const requestRef = useRef(0);
  const now = useServerNow(list?.now ?? null);

  const reload = useCallback((quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setLoad({ status: "loading" });
    listMyLiveShifts()
      .then((next) => {
        if (request !== requestRef.current) return;
        setList(next);
        setLoad({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        const message = actionErrorMessage(err, t("khongTaiDuocDanhSach"));
        if (quiet) toast.error(message);
        else setLoad({ status: "error", message });
      });
  }, [t]);

  const onCheckedIn = useCallback((id: string, checkIn: LiveShiftCheckInView) => {
    setList((current) => (current ? { ...current, shifts: current.shifts.map((s) => (s.id === id ? { ...s, checkIn } : s)) } : current));
    toast.success(checkedInLabel(t, new Date(checkIn.checkedInAt)));
  }, [t]);

  const onGone = useCallback(() => {
    toast.error(t("caKhongCon"));
    reload(true);
  }, [reload, t]);

  const today = list?.today ?? null;
  const groups = useMemo(() => (list && today ? groupShiftsByDay(list.shifts, today) : null), [list, today]);

  let body;
  if (load.status === "loading") body = <ScreenLoading variant="list" rows={3} label={t("dangTai")} />;
  else if (load.status === "error" || !list || !groups || !today) {
    body = <ScreenError title={t("khongTaiDuoc")} message={load.status === "error" ? load.message : undefined} onRetry={() => reload()} />;
  } else if (list.shifts.length === 0) {
    body = (
      <ScreenEmpty
        icon={<Radio size={22} className="text-rose-600" />}
        title={t("chuaCoCa")}
        hint={t("chuaCoCaHint", { days: LIVE_SHIFT_AHEAD_DAYS })}
      />
    );
  } else {
    const shared = { today, now, onCheckedIn, onGone };
    body = (
      <div className="space-y-5">
        <ShiftGroup title={t("homNay")} shifts={groups.today} {...shared} />
        <ShiftGroup title={t("sapToi")} shifts={groups.upcoming} {...shared} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-3" data-live-shift-view>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-slate-900">{t("tieuDe")}</h2>
        <button
          type="button"
          onClick={() => reload(load.status === "ready")}
          disabled={load.status === "loading"}
          className="inline-flex h-11 items-center gap-1.5 rounded-lg px-3 text-[14px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60"
        >
          <RefreshCw size={15} aria-hidden />
          {t("taiLai")}
        </button>
      </div>
      {body}
    </div>
  );
}
