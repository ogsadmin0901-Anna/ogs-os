"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Building2, CalendarClock, CheckCircle2, ExternalLink, Globe, LoaderCircle, MapPin, Pencil, RefreshCw, Video, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY, CalendarModal } from "@/components/spaces/calendar/calendar-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";
import {
  cancelMeeting,
  completeMeeting,
  getMeeting,
  getMeetingFormSetup,
  retryMeetingGoogleSync,
  setMeetingRsvp,
} from "@/actions/meetings";
import { actionErrorMessage } from "@/lib/action-error";
import { formatBlockRange } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import { MEETING_RSVP_CHOICES, meetingStruck, rsvpCounts, type MeetingRsvpChoice } from "@/lib/meetings/meeting-model";
import type { MeetingDetail, MeetingFormSetup } from "@/lib/meetings/meeting-types";
import { RSVP_BADGE, STATUS_BADGE, useMeetingLabels } from "./meeting-labels";
import { MeetingForm } from "./meeting-form";

// OGS-371 — chi tiết 1 cuộc họp (Meeting ID = id sự kiện Lịch), mở từ chip Họp trên Lịch W14 / lịch Công việc V3:
//  - Thông tin (giờ GMT+7, Không gian / Khách, người chủ trì, Online link / Offline địa điểm, Agenda, Working link, trạng thái Google).
//  - Người tham dự kèm RSVP (người chủ trì đứng đầu, luôn Tham dự) + khách ngoài; người tham dự đổi RSVP của chính mình (Tham dự / Có thể /
//    Từ chối) khi cuộc họp chưa hủy.
//  - Người chủ trì: Sửa (cùng form với Tạo — meeting-form.tsx), Hoàn thành, Hủy cuộc họp (hỏi lại), Thử lại đồng bộ Google khi lỗi.
//  - Dùng được ở 375px (khung CalendarModal co theo màn, nút RSVP xuống dòng).

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; meeting: MeetingDetail };
type Busy = null | "rsvp" | "done" | "cancel" | "retry" | "edit";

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
  const [editing, setEditing] = useState<MeetingFormSetup | null>(null);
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
  const cancel = () =>
    meeting &&
    void run("cancel", async () => {
      const result = await cancelMeeting(meeting.id);
      setConfirmCancel(false);
      for (const w of result.warnings) toast.warning(labels.warning(w));
      return null;
    }, t("daHuy"));
  const retry = () => meeting && void run("retry", () => retryMeetingGoogleSync(meeting.id));
  const openEdit = async () => {
    setBusy("edit");
    try {
      setEditing(await getMeetingFormSetup());
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongMoDuocForm")));
    } finally {
      setBusy(null);
    }
  };

  if (editing && meeting) {
    return (
      <CalendarModal title={t("suaCuocHop")} subtitle={meeting.title} onClose={onClose} width="max-w-2xl">
        <MeetingForm
          meeting={meeting}
          setup={editing}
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
          <InfoRow icon={<Globe size={15} />} label={t("googleCalendar")}>
            {!m.google.sync ? (
              <span className="text-slate-500">{t("khongDongBo")}</span>
            ) : m.google.error ? (
              <span className="inline-flex flex-wrap items-center gap-2 text-red-700" data-meeting-google="error">
                {t("loiDongBo")}
                {m.me.isOrganizer && (
                  <button type="button" onClick={retry} disabled={busy !== null} className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline disabled:opacity-60">
                    <RefreshCw size={12} aria-hidden className={cn(busy === "retry" && "animate-spin motion-reduce:animate-none")} />
                    {t("thuLai")}
                  </button>
                )}
              </span>
            ) : m.google.synced ? (
              <span className="text-emerald-700" data-meeting-google="synced">
                {t("daDongBo")}
              </span>
            ) : (
              <span className="text-slate-500">{t("chuaDongBo")}</span>
            )}
          </InfoRow>
        </div>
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
                    className={cn(BTN_OUTLINE, "min-w-[96px] flex-1 sm:flex-none", active && "border-blue-500 bg-blue-50 text-blue-700")}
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
          <button type="button" className={cn(BTN_SECONDARY, "text-red-700 hover:bg-red-50")} onClick={() => setConfirmCancel(true)} disabled={busy !== null} data-meeting-cancel>
            <XCircle size={14} aria-hidden />
            {t("huyCuocHop")}
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {footer && m.me.canEdit && (
            <button type="button" className={BTN_OUTLINE} onClick={() => void openEdit()} disabled={busy !== null} data-meeting-edit>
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
        onConfirm={cancel}
        onCancel={() => setConfirmCancel(false)}
      />
    </CalendarModal>
  );
}
