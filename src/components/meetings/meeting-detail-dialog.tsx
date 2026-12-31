"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Bell, Building2, CalendarClock, CheckCircle2, ExternalLink, Globe, LoaderCircle, Lock, MapPin, Pencil, RefreshCw, Repeat, Video, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY, CalendarModal } from "@/components/spaces/calendar/calendar-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";
import type { AppLocale } from "@/i18n/locale";
import { useGoogleConnect } from "@/components/calendar/use-google-connect";
import {
  cancelMeeting,
  completeMeeting,
  getMeeting,
  getMeetingFormSetup,
  resolveMeetingConflict,
  retryMeetingGoogleSync,
  setMeetingRsvp,
} from "@/actions/meetings";
import { actionErrorMessage } from "@/lib/action-error";
import { formatBlockRange } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import { MEETING_RSVP_CHOICES, meetingStruck, rsvpCounts, type MeetingRsvpChoice } from "@/lib/meetings/meeting-model";
import type { MeetingConflictChoice, MeetingConflictRow, MeetingDetail, MeetingFormSetup } from "@/lib/meetings/meeting-types";
import type { MeetingScope } from "@/lib/meetings/meeting-series-model";
import { MEETINGS_CHANGED_EVENT, fireShellEvent } from "@/components/os/shell-events";
import { RSVP_BADGE, STATUS_BADGE, SYNC_BADGE, useMeetingLabels } from "./meeting-labels";
import { MeetingForm } from "./meeting-form";
import { MeetingMinutesBlock, MeetingPrepDocsBlock } from "./meeting-notes-blocks";
import { MeetingScopeDialog } from "./meeting-scope-dialog";

// OGS-371 — chi tiết 1 cuộc họp (Meeting ID = id sự kiện Lịch), mở từ chip Họp trên Lịch W14 / lịch Công việc V3:
//  - Thông tin (giờ GMT+7, Không gian / Khách, người chủ trì, Online link / Offline địa điểm, Agenda, Working link, trạng thái Google).
//  - Người tham dự kèm RSVP (người chủ trì đứng đầu, luôn Tham dự) + khách ngoài; người tham dự đổi RSVP của chính mình (Tham dự / Có thể /
//    Từ chối) khi cuộc họp chưa hủy.
//  - Người chủ trì: Sửa (cùng form với Tạo — meeting-form.tsx), Hoàn thành, Hủy cuộc họp (hỏi lại), Thử lại đồng bộ Google khi lỗi.
//  - Dùng được ở 375px (khung CalendarModal co theo màn, nút RSVP xuống dòng).
//  - OGS-372: badge đồng bộ Google 5 trạng thái (Chưa kết nối / Chờ đồng bộ / Đã đồng bộ / Lỗi / Xung đột). Lỗi / Chờ → Thử lại; Chủ trì cần
//    kết nối lại → nút kết nối lại; Xung đột → khung 2 giá trị theo từng trường + "Giữ bản OS" / "Lấy bản Google" (chỉ Chủ trì thấy nút);
//    Organizer trên Google là người ngoài → dòng "chỉ xem".
//  - OGS-413: dòng Nhắc trước + Lặp lại; khối "Tài liệu chuẩn bị" và "Biên bản & việc cần làm" (meeting-notes-blocks.tsx — Chủ trì sửa, người
//    khác chỉ xem). Sửa / hủy buổi thuộc chuỗi → hỏi "Chỉ buổi này" / "Cả chuỗi" / "Thôi" (meeting-scope-dialog.tsx). Nút RSVP đang chọn tô
//    nền đậm; nút hủy đang chạy hiện "Đang xử lý…".

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; meeting: MeetingDetail };
type Busy = null | "rsvp" | "done" | "cancel" | "retry" | "edit" | "conflict";

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** "bắt đầu|kết thúc" (ISO, hoặc YYYY-MM-DD với event cả ngày — ngày kết thúc của Google là ngày SAU ngày cuối) → chữ hiển thị. */
function conflictTime(value: string, locale: AppLocale, allDayLabel: string): string {
  const [start = "", end = ""] = value.split("|");
  if (YMD.test(start)) {
    const fmt = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
    const last = YMD.test(end) ? new Date(new Date(`${end}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10) : start;
    return `${fmt(start)}${last > start ? ` – ${fmt(last)}` : ""} (${allDayLabel})`;
  }
  const s = new Date(start);
  const e = new Date(end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return value;
  return formatBlockRange(s, e, locale);
}

function ConflictPanel({
  rows,
  canResolve,
  busy,
  onResolve,
}: {
  rows: MeetingConflictRow[];
  canResolve: boolean;
  busy: boolean;
  onResolve: (choice: MeetingConflictChoice) => void;
}) {
  const t = useTranslations("components.meetings.detail");
  const locale = useAppLocale();
  const shown = (row: MeetingConflictRow, value: string) =>
    row.field === "time" ? conflictTime(value, locale, t("caNgay")) : value.trim() || t("trong");
  return (
    <section className="space-y-2.5 rounded-lg border border-orange-200 bg-orange-50/60 px-3 py-2.5" data-meeting-conflict aria-labelledby="meeting-conflict-title">
      <div>
        <p id="meeting-conflict-title" className="flex items-center gap-1.5 text-[13px] font-semibold text-orange-900">
          <AlertTriangle size={14} aria-hidden className="shrink-0" />
          {t("xungDotTieuDe")}
        </p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-orange-900/80">{t("xungDotMoTa")}</p>
      </div>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.field} className="rounded-md bg-white/80 px-2.5 py-2 ring-1 ring-inset ring-orange-100" data-conflict-field={row.field}>
            <p className="text-[11.5px] font-semibold text-slate-600">{t(`truong.${row.field}`)}</p>
            <div className="mt-1 grid grid-cols-1 gap-1.5 text-[12.5px] sm:grid-cols-2">
              <p className="min-w-0 break-words">
                <span className="block text-[11px] font-medium text-slate-500">{t("banOs")}</span>
                <span className="whitespace-pre-wrap text-slate-800" data-conflict-os>{shown(row, row.os)}</span>
              </p>
              <p className="min-w-0 break-words">
                <span className="block text-[11px] font-medium text-slate-500">{t("banGoogle")}</span>
                <span className="whitespace-pre-wrap text-slate-800" data-conflict-google>{shown(row, row.google)}</span>
              </p>
            </div>
            {row.masked && (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-orange-900/80" data-conflict-masked>
                {t("moTaDaChe")}
              </p>
            )}
          </li>
        ))}
      </ul>
      {canResolve ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cn(BTN_OUTLINE, "flex-1 sm:flex-none")} onClick={() => onResolve("keepOs")} disabled={busy} data-conflict-keep-os>
            {t("giuBanOs")}
          </button>
          <button type="button" className={cn(BTN_PRIMARY, "flex-1 sm:flex-none")} onClick={() => onResolve("takeGoogle")} disabled={busy} data-conflict-take-google>
            {busy && <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {t("layBanGoogle")}
          </button>
        </div>
      ) : (
        <p className="text-[12px] text-orange-900/80">{t("choChuTriChon")}</p>
      )}
    </section>
  );
}

function InfoRow({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5 text-[13px]">
      <span aria-hidden className="mt-0.5 shrink-0 text-slate-400">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11.5px] font-medium text-slate-500">{label}</p>
        <div className="min-w-0 break-words text-slate-800">{children}</div>
      </div>
    </div>
  );
}

const safeHref = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null);

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 break-all text-blue-700 underline-offset-2 hover:underline">
      <span className="min-w-0 break-all">{children}</span>
      <ExternalLink size={12} aria-hidden className="shrink-0" />
    </a>
  );
}

export function MeetingDetailDialog({ meetingId, onClose, onChanged }: { meetingId: string; onClose: () => void; onChanged?: () => void }) {
  const t = useTranslations("components.meetings.detail");
  const labels = useMeetingLabels();
  const locale = useAppLocale();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [busy, setBusy] = useState<Busy>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [editing, setEditing] = useState<{ setup: MeetingFormSetup; scope: MeetingScope } | null>(null);
  /** OGS-413: đang hỏi phạm vi (buổi thuộc chuỗi) cho Sửa / Hủy. */
  const [askScope, setAskScope] = useState<null | "edit" | "cancel">(null);
  const [cancelScope, setCancelScope] = useState<MeetingScope | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    getMeeting(meetingId)
      .then((meeting) => alive && setLoad({ status: "ready", meeting }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [meetingId, reloadKey, t]);
  const reload = useCallback(() => {
    setLoad({ status: "loading" });
    setReloadKey((k) => k + 1);
  }, []);

  const meeting = load.status === "ready" ? load.meeting : null;

  const run = async (kind: Exclude<Busy, null>, action: () => Promise<MeetingDetail | null>, success?: string) => {
    setBusy(kind);
    try {
      const next = await action();
      if (next) setLoad({ status: "ready", meeting: next });
      else reload();
      if (success) toast.success(success);
      onChanged?.();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusy(null);
    }
  };

  const rsvp = (choice: MeetingRsvpChoice) => meeting && void run("rsvp", () => setMeetingRsvp(meeting.id, choice), t("daTraLoi"));
  const complete = () =>
    meeting &&
    void run("done", async () => {
      const result = await completeMeeting(meeting.id);
      for (const w of result.warnings) toast.warning(labels.warning(w));
      return null;
    }, t("daHoanThanh"));
  const cancel = (scope: MeetingScope = "one") => {
    if (!meeting) return;
    setCancelScope(scope);
    void run("cancel", async () => {
      const result = await cancelMeeting(meeting.id, scope);
      setConfirmCancel(false);
      setAskScope(null);
      for (const w of result.warnings) toast.warning(labels.warning(w));
      if ((result.count ?? 1) > 1) toast.success(t("daHuyChuoi", { count: result.count ?? 1 }));
      fireShellEvent(MEETINGS_CHANGED_EVENT);
      return null;
    }, (scope === "series" ? undefined : t("daHuy"))).finally(() => setCancelScope(null));
  };
  const retry = () => meeting && void run("retry", () => retryMeetingGoogleSync(meeting.id));
  const resolve = (choice: MeetingConflictChoice) =>
    meeting && void run("conflict", () => resolveMeetingConflict(meeting.id, choice), choice === "keepOs" ? t("daGiuBanOs") : t("daLayBanGoogle"));
  const googleConnect = useGoogleConnect({
    failText: t("chuaKetNoiGoogle"),
    onConnected: () => {
      toast.success(t("daKetNoiLaiGoogle"));
      reload();
    },
  });
  const openEdit = async (scope: MeetingScope = "one") => {
    setAskScope(null);
    setBusy("edit");
    try {
      setEditing({ setup: await getMeetingFormSetup(), scope });
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongMoDuocForm")));
    } finally {
      setBusy(null);
    }
  };

  if (editing && meeting) {
    return (
      <CalendarModal title={editing.scope === "series" ? t("suaCaChuoi") : t("suaCuocHop")} subtitle={meeting.title} onClose={onClose} width="max-w-2xl">
        <MeetingForm
          meeting={meeting}
          setup={editing.setup}
          scope={editing.scope}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
            onChanged?.();
          }}
        />
      </CalendarModal>
    );
  }

  let body: ReactNode;
  if (load.status === "loading") body = <ScreenLoading variant="list" rows={4} label={t("dangTai")} />;
  else if (load.status === "error") body = <ScreenError title={t("khongTaiDuoc")} message={load.message} onRetry={reload} />;
  else {
    const m = load.meeting;
    const counts = rsvpCounts(m.participants);
    const link = m.mode === "ONLINE" ? (safeHref(m.location) ?? safeHref(m.meetUrl)) : null;
    const where = m.area === "OTHERS" ? labels.area("OTHERS") : `${labels.area(m.area)}${m.space ? ` · ${m.space.name}` : ""}`;
    const client = [m.customer?.name, m.brand?.name, m.project?.name].filter(Boolean).join(" · ");
    body = (
      <div className="space-y-4" data-meeting-detail={m.id} data-meeting-status={m.status}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", STATUS_BADGE[m.status])} data-meeting-status-badge>
            {labels.status(m.status)}
          </span>
          <span className="text-[12px] text-slate-500">{t("maCuocHop", { id: m.id })}</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <InfoRow icon={<CalendarClock size={15} />} label={t("thoiGian")}>
            <span className={cn(meetingStruck(m.status) && "line-through decoration-slate-400")}>{formatBlockRange(new Date(m.startAt), new Date(m.endAt), locale)}</span>
            <span className="ml-1 text-[11.5px] text-slate-500">{t("gmt7")}</span>
          </InfoRow>
          <InfoRow icon={m.mode === "ONLINE" ? <Video size={15} /> : <MapPin size={15} />} label={labels.mode(m.mode)}>
            {link ? <ExtLink href={link}>{link}</ExtLink> : (m.location ?? <span className="text-slate-400">{t("chuaCo")}</span>)}
          </InfoRow>
          <InfoRow icon={<Building2 size={15} />} label={t("khongGian")}>
            {where}
            {client && <span className="block text-[12px] text-slate-600">{client}</span>}
          </InfoRow>
          <InfoRow icon={<Bell size={15} />} label={t("nhacTruoc")}>
            <span data-meeting-reminder={m.reminderMinutes ?? 0}>{m.reminderMinutes ? t("nhacPhut", { count: m.reminderMinutes }) : t("khongNhac")}</span>
          </InfoRow>
          {m.series && (
            <InfoRow icon={<Repeat size={15} />} label={t("lapLai")}>
              <span data-meeting-series={m.series.id}>
                {t("lapMoTa", { repeat: labels.repeat(m.series.frequency), date: `${m.series.endDate.slice(8, 10)}/${m.series.endDate.slice(5, 7)}/${m.series.endDate.slice(0, 4)}` })}
              </span>
            </InfoRow>
          )}
          <InfoRow icon={<Globe size={15} />} label={t("googleCalendar")}>
            {!m.google.state ? (
              <span className="text-slate-500">{t("khongDongBo")}</span>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-2" data-meeting-google={m.google.state}>
                <span
                  className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", SYNC_BADGE[m.google.state])}
                  title={m.google.state === "ERROR" ? (m.google.error ?? undefined) : undefined}
                  data-meeting-sync-badge
                >
                  {labels.sync(m.google.state)}
                </span>
                {m.me.isOrganizer && (m.google.state === "ERROR" || m.google.state === "PENDING") && (
                  <button type="button" onClick={retry} disabled={busy !== null} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-blue-700 underline-offset-2 hover:underline disabled:opacity-60" data-meeting-sync-retry>
                    <RefreshCw size={12} aria-hidden className={cn(busy === "retry" && "animate-spin motion-reduce:animate-none")} />
                    {t("thuLai")}
                  </button>
                )}
              </span>
            )}
            {m.google.state === "NOT_CONNECTED" && (
              <span className="mt-1 block text-[12px] text-slate-600" data-meeting-google-reconnect={m.google.reconnect ? "1" : "0"}>
                {m.google.reconnect ? t("canKetNoiLai") : t("chuTriChuaKetNoi")}
                {m.me.isOrganizer && (
                  <button
                    type="button"
                    onClick={googleConnect.connect}
                    disabled={googleConnect.connecting}
                    className="ml-1.5 inline-flex items-center gap-1 font-semibold text-blue-700 underline-offset-2 hover:underline disabled:opacity-60"
                    data-meeting-google-connect
                  >
                    {googleConnect.connecting && <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />}
                    {m.google.reconnect ? t("ketNoiLaiGoogle") : t("ketNoiGoogle")}
                  </button>
                )}
              </span>
            )}
          </InfoRow>
        </div>
        {m.google.externalOrganizer && (
          <p className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12.5px] text-slate-700" data-meeting-readonly>
            <Lock size={14} aria-hidden className="mt-0.5 shrink-0 text-slate-500" />
            <span className="min-w-0 break-words">{t("organizerNgoai", { email: m.google.externalOrganizer })}</span>
          </p>
        )}
        {m.google.state === "CONFLICT" && m.google.conflict && m.google.conflict.length > 0 && (
          <ConflictPanel rows={m.google.conflict} canResolve={m.me.isOrganizer} busy={busy !== null} onResolve={resolve} />
        )}
        {(m.agenda || m.workingLink) && (
          <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2.5">
            {m.agenda && (
              <div>
                <p className="text-[11.5px] font-medium text-slate-500">{t("agenda")}</p>
                <p className="whitespace-pre-wrap break-words text-[13px] text-slate-800">{m.agenda}</p>
              </div>
            )}
            {safeHref(m.workingLink) && (
              <div>
                <p className="text-[11.5px] font-medium text-slate-500">{t("workingLink")}</p>
                <ExtLink href={safeHref(m.workingLink)!}>{m.workingLink}</ExtLink>
              </div>
            )}
          </div>
        )}

        {/* Mục 8: tài liệu / biên bản chỉ Chủ trì và người tham dự xem — người khác không thấy cả 2 khối. */}
        {m.me.canViewNotes && <MeetingPrepDocsBlock meeting={m} onChange={(next) => setLoad({ status: "ready", meeting: next })} />}

        <section aria-labelledby={`meeting-people-${m.id}`} className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 id={`meeting-people-${m.id}`} className="text-[13px] font-semibold text-slate-800">
              {t("nguoiThamDu", { count: m.participants.length })}
            </h3>
            <p className="text-[11.5px] text-slate-500">
              {t("demRsvp", { accepted: counts.ACCEPTED, tentative: counts.TENTATIVE, declined: counts.DECLINED, pending: counts.PENDING })}
            </p>
          </div>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200" data-meeting-participants>
            {m.participants.map((p) => (
              <li key={p.id} className="flex min-w-0 items-center gap-2 px-3 py-2" data-participant={p.id} data-rsvp={p.rsvp}>
                <UserAvatar name={p.name} avatarUrl={p.avatarUrl ?? null} className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-700" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800">
                  {p.name}
                  {p.isOrganizer && <span className="ml-1.5 text-[11.5px] text-slate-500">· {t("chuTri")}</span>}
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", RSVP_BADGE[p.rsvp])}>{labels.rsvp(p.rsvp)}</span>
              </li>
            ))}
            {m.guests.map((g) => (
              <li key={g.email} className="flex min-w-0 items-center gap-2 px-3 py-2" data-guest>
                <span aria-hidden className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-500">
                  @
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">
                  {g.email}
                  <span className="ml-1.5 text-[11.5px] text-slate-500">· {t("khachNgoai")}</span>
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", RSVP_BADGE[g.rsvp])}>{labels.rsvp(g.rsvp)}</span>
              </li>
            ))}
          </ul>
        </section>

        {m.me.canRsvp && (
          <section aria-label={t("traLoiCuaBan")} className="space-y-1.5" data-meeting-my-rsvp={m.me.rsvp ?? ""}>
            <p className="text-[12px] font-medium text-slate-600">{t("traLoiCuaBan")}</p>
            <div className="flex flex-wrap gap-2" role="group">
              {MEETING_RSVP_CHOICES.map((choice) => {
                const active = m.me.rsvp === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={active}
                    onClick={() => rsvp(choice)}
                    disabled={busy !== null}
                    className={cn(
                      BTN_OUTLINE,
                      "min-w-[96px] flex-1 sm:flex-none",
                      // OGS-413 (UI/UX OGS-371): lựa chọn đang chọn tô nền đậm.
                      active && "border-blue-600 bg-blue-600 font-semibold text-white hover:bg-blue-700 active:bg-blue-800",
                    )}
                    data-rsvp-choice={choice}
                  >
                    {busy === "rsvp" && active && <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />}
                    {labels.rsvp(choice)}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {m.me.canViewNotes && (
          <MeetingMinutesBlock key={`${m.id}:${m.minutes ?? ""}`} meeting={m} onChange={(next) => setLoad({ status: "ready", meeting: next })} />
        )}
      </div>
    );
  }

  const m = meeting;
  const footer = m && (m.me.canEdit || m.me.canComplete || m.me.canCancel);
  return (
    <CalendarModal
      title={m ? <span className={cn(meetingStruck(m.status) && "line-through decoration-slate-400")}>{m.title}</span> : t("cuocHop")}
      subtitle={m ? t("chuTriLa", { name: m.organizer.name }) : undefined}
      onClose={onClose}
      width="max-w-xl"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-[420px]:px-3">{body}</div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3 max-[420px]:px-3">
        {footer && m.me.canCancel && (
          <button
            type="button"
            className={cn(BTN_SECONDARY, "text-red-700 hover:bg-red-50")}
            onClick={() => (m.series ? setAskScope("cancel") : setConfirmCancel(true))}
            disabled={busy !== null}
            aria-busy={busy === "cancel" || undefined}
            data-meeting-cancel
          >
            {busy === "cancel" ? <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <XCircle size={14} aria-hidden />}
            {busy === "cancel" ? t("dangXuLy") : t("huyCuocHop")}
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {footer && m.me.canEdit && (
            <button type="button" className={BTN_OUTLINE} onClick={() => (m.series ? setAskScope("edit") : void openEdit())} disabled={busy !== null} data-meeting-edit>
              {busy === "edit" ? <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Pencil size={14} aria-hidden />}
              {t("sua")}
            </button>
          )}
          {footer && m.me.canComplete && (
            <button type="button" className={BTN_PRIMARY} onClick={complete} disabled={busy !== null} data-meeting-complete>
              {busy === "done" ? <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <CheckCircle2 size={14} aria-hidden />}
              {t("hoanThanh")}
            </button>
          )}
          {!footer && (
            <button type="button" className={BTN_SECONDARY} onClick={onClose}>
              {t("dong")}
            </button>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirmCancel}
        title={t("hoiHuy")}
        description={t("hoiHuyMoTa")}
        confirmLabel={t("huyCuocHop")}
        cancelLabel={t("khongHuy")}
        variant="danger"
        busy={busy === "cancel"}
        busyLabel={t("dangXuLy")}
        onConfirm={() => cancel("one")}
        onCancel={() => setConfirmCancel(false)}
      />
      <MeetingScopeDialog
        open={askScope !== null}
        title={askScope === "cancel" ? t("hoiHuyChuoi") : t("hoiSuaChuoi")}
        description={askScope === "cancel" ? t("hoiHuyChuoiMoTa") : t("hoiSuaChuoiMoTa")}
        danger={askScope === "cancel"}
        busyScope={askScope === "cancel" ? cancelScope : null}
        onPick={(scope) => (askScope === "cancel" ? cancel(scope) : void openEdit(scope))}
        onCancel={() => setAskScope(null)}
      />
    </CalendarModal>
  );
}
