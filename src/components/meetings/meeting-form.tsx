"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Eye, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { AttendeePicker } from "@/components/spaces/calendar/attendee-picker";
import { BTN_PRIMARY, BTN_SECONDARY, INPUT_CLASS, ModalField, TEXTAREA_CLASS } from "@/components/spaces/calendar/calendar-modal";
import { useGoogleConnect } from "@/components/calendar/use-google-connect";
import { checkMeetingConflicts, createMeeting, updateMeeting } from "@/actions/meetings";
import { actionErrorMessage } from "@/lib/action-error";
import { formatBlockRange, formatMinuteRange, vnMinuteOfDay, vnYmd } from "@/lib/calendar-time";
import { useAppLocale } from "@/components/i18n/use-format";
import { guestPreview } from "@/lib/meetings/meeting-guest-preview";
import { cn } from "@/lib/utils";
import {
  instantToVnLocal,
  MEETING_AGENDA_MAX,
  MEETING_GUESTS_MAX,
  MEETING_LOCATION_MAX,
  MEETING_MODES,
  MEETING_TITLE_MAX,
  MEETING_WORKING_LINK_MAX,
  meetingTimeError,
  parseGuestEmails,
  vnLocalToInstant,
  type MeetingAreaValue,
  type MeetingModeValue,
} from "@/lib/meetings/meeting-model";
import type { MeetingConflictView, MeetingDetail, MeetingFormSetup, MeetingInput, MeetingPerson, MeetingSaveResult } from "@/lib/meetings/meeting-types";
import { MeetingClientFields, type MeetingClientValue } from "./meeting-client-fields";
import { useMeetingLabels } from "./meeting-labels";

// OGS-371 — form Cuộc họp (Tạo / Sửa) theo mockup #meeting: Thông tin cuộc họp (Tên, Không gian, Người chủ trì; Khách hàng → Client / Brand /
// Project) · Lịch & người tham dự (người tham dự, khách mời bên ngoài — chỉ CEO / Quản lý, Bắt đầu / Kết thúc GMT+7, Hình thức, Link họp /
// Địa điểm, Agenda, Working link) · Google Calendar (bật khi đã kết nối).
//  - Kết thúc ≤ bắt đầu → lỗi ngay dưới ô Kết thúc, không gửi (AC3; máy chủ kiểm lại).
//  - Trùng lịch trong Ogs OS (người chủ trì + người tham dự) → hộp vàng, vẫn cho lưu.
//  - OGS-372: cuộc họp có khách ngoài → khung "Khách ngoài sẽ thấy" (đúng nội dung đẩy lên Google: tiêu đề, giờ, mô tả công khai đã che số
//    tiền, link Meet / địa điểm — không Working link / Không gian / khách hàng). Chủ trì cần kết nối lại Google → báo + nút kết nối lại.
//  - Component KHÔNG tự vẽ khung: hộp Sửa dùng CalendarModal (meeting-form-dialog.tsx); drawer chung Create Studio (OGS-367) đặt form này
//    vào thân drawer khi gộp — cùng 1 form cho Tạo và Sửa.

const NONE = "";
const CONFLICT_DEBOUNCE_MS = 400;
const SECTION = "space-y-4 rounded-xl border border-slate-200 p-4 max-[420px]:p-3";
const SECTION_TITLE = "text-[13px] font-semibold text-slate-800";

interface Draft {
  title: string;
  area: MeetingAreaValue;
  client: MeetingClientValue;
  organizerId: string;
  attendees: MeetingPerson[];
  guestText: string;
  start: string;
  end: string;
  mode: MeetingModeValue;
  location: string;
  agenda: string;
  workingLink: string;
  googleSync: boolean;
}

type ErrorKey = "title" | "client" | "start" | "end" | "guests" | "location" | "workingLink";
type Errors = Partial<Record<ErrorKey, string>>;

/** Giờ chẵn kế tiếp (GMT+7) → +1 giờ. */
function defaultTimes(now: Date): { start: string; end: string } {
  const next = new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000);
  return { start: instantToVnLocal(next), end: instantToVnLocal(new Date(next.getTime() + 3_600_000)) };
}

function draftOf(meeting: MeetingDetail | null, setup: MeetingFormSetup, defaults: { area?: MeetingAreaValue | null; start?: Date | null }): Draft {
  if (meeting) {
    return {
      title: meeting.title,
      area: meeting.area,
      client: { customerId: meeting.customer?.id ?? NONE, brandId: meeting.brand?.id ?? NONE, projectId: meeting.project?.id ?? NONE },
      organizerId: meeting.organizer.id,
      attendees: meeting.participants.filter((p) => !p.isOrganizer).map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl })),
      guestText: meeting.guests.map((g) => g.email).join(", "),
      start: instantToVnLocal(new Date(meeting.startAt)),
      end: instantToVnLocal(new Date(meeting.endAt)),
      mode: meeting.mode,
      location: meeting.location ?? "",
      agenda: meeting.agenda ?? "",
      workingLink: meeting.workingLink ?? "",
      googleSync: meeting.google.sync,
    };
  }
  const area = setup.areas.find((a) => a.area === defaults.area)?.area ?? setup.areas[0]?.area ?? "OTHERS";
  const times = defaults.start ? { start: instantToVnLocal(defaults.start), end: instantToVnLocal(new Date(defaults.start.getTime() + 3_600_000)) } : defaultTimes(new Date());
  const me = setup.organizers.find((o) => o.id === setup.me.id);
  return {
    title: "",
    area,
    client: { customerId: NONE, brandId: NONE, projectId: NONE },
    organizerId: setup.me.id,
    attendees: [],
    guestText: "",
    ...times,
    mode: "ONLINE",
    location: "",
    agenda: "",
    workingLink: "",
    // Mapping OGS-366: đồng bộ Google mặc định Bật khi người chủ trì đã kết nối.
    googleSync: me?.googleConnected === true,
  };
}

const isHttp = (v: string) => /^https?:\/\/\S+$/i.test(v);

/** Chữ "Anna bận 09:00–10:00" (ngày khác ngày họp → kèm ngày). */
function busyText(c: MeetingConflictView, meetingDay: string): string {
  return c.busy
    .map((b) => {
      const s = new Date(b.startAt);
      const e = new Date(b.endAt);
      const sameDay = vnYmd(e) === vnYmd(s);
      const range = formatMinuteRange(vnMinuteOfDay(s), sameDay ? vnMinuteOfDay(e) : 24 * 60);
      return vnYmd(s) === meetingDay ? range : `${vnYmd(s).slice(8, 10)}/${vnYmd(s).slice(5, 7)} ${range}`;
    })
    .join(", ");
}

export function MeetingForm({
  meeting,
  setup,
  defaultArea,
  defaultStart,
  onSaved,
  onCancel,
  footerStart,
}: {
  /** null = tạo mới. */
  meeting: MeetingDetail | null;
  setup: MeetingFormSetup;
  /** Không gian theo trang đang mở (tạo mới). */
  defaultArea?: MeetingAreaValue | null;
  /** Giờ bắt đầu gợi ý (tạo mới). */
  defaultStart?: Date | null;
  onSaved: (result: MeetingSaveResult) => void;
  onCancel: () => void;
  /** Nội dung đầu hàng nút (vd nút mở chế độ Đầy đủ của drawer). */
  footerStart?: ReactNode;
}) {
  const t = useTranslations("components.meetings.form");
  const labels = useMeetingLabels();
  const locale = useAppLocale();
  const ids = {
    title: useId(),
    area: useId(),
    organizer: useId(),
    attendees: useId(),
    guests: useId(),
    start: useId(),
    end: useId(),
    mode: useId(),
    location: useId(),
    agenda: useId(),
    workingLink: useId(),
    google: useId(),
  };
  const [draft, setDraft] = useState<Draft>(() => draftOf(meeting, setup, { area: defaultArea, start: defaultStart }));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [connectedNow, setConnectedNow] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const areaOption = setup.areas.find((a) => a.area === draft.area) ?? null;
  const organizer = setup.organizers.find((o) => o.id === draft.organizerId) ?? null;
  const organizerIsMe = draft.organizerId === setup.me.id;
  const googleReady = setup.googleConfigured && (organizer?.googleConnected === true || (organizerIsMe && connectedNow));
  // OGS-372: đã kết nối nhưng thiếu quyền lịch "OGS Meeting" (vừa kết nối lại trong form → coi như xong).
  const googleReconnect = googleReady && organizer?.googleReconnect === true && !(organizerIsMe && connectedNow);
  const guestsShown = setup.canInviteGuests || (meeting?.guests.length ?? 0) > 0;

  const googleConnect = useGoogleConnect({
    failText: t("chuaKetNoiGoogle"),
    onConnected: (email) => {
      toast.success(t("daKetNoiGoogle", { email }));
      setConnectedNow(true);
      set("googleSync", true);
    },
  });

  // ---------- Giờ ----------
  const startAt = vnLocalToInstant(draft.start);
  const endAt = vnLocalToInstant(draft.end);
  const timeError = startAt && endAt ? meetingTimeError(startAt, endAt) : null;
  const liveEndError = timeError === "endBeforeStart" ? t("loiKetThuc") : timeError === "tooLong" ? t("loiQuaDai") : null;

  // ---------- Trùng lịch (chỉ cảnh báo) ----------
  const [conflicts, setConflicts] = useState<MeetingConflictView[]>([]);
  const conflictSeq = useRef(0);
  const attendeeKey = draft.attendees.map((p) => p.id).join(",");
  const startIso = startAt?.toISOString() ?? null;
  const endIso = endAt?.toISOString() ?? null;
  const meetingId = meeting?.id ?? null;
  useEffect(() => {
    const seq = ++conflictSeq.current;
    if (!startIso || !endIso || timeError) return;
    const timer = window.setTimeout(() => {
      checkMeetingConflicts({
        startAt: startIso,
        endAt: endIso,
        organizerId: draft.organizerId,
        attendeeIds: attendeeKey ? attendeeKey.split(",") : [],
        excludeId: meetingId,
      })
        .then((found) => seq === conflictSeq.current && setConflicts(found))
        // Cảnh báo chỉ là gợi ý — lỗi thì không hiện, không chặn lưu.
        .catch(() => seq === conflictSeq.current && setConflicts([]));
    }, CONFLICT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [startIso, endIso, timeError, draft.organizerId, attendeeKey, meetingId]);
  const shownConflicts = timeError || !startIso ? [] : conflicts;

  const validate = (): Errors => {
    const out: Errors = {};
    if (!draft.title.trim()) out.title = t("loiTen");
    if (draft.area === "CLIENTS" && !draft.client.customerId) out.client = t("loiKhach");
    if (!startAt) out.start = t("loiGio");
    if (!endAt) out.end = t("loiGio");
    else if (liveEndError) out.end = liveEndError;
    const guests = parseGuestEmails(draft.guestText);
    if (guests.invalid.length > 0) out.guests = t("loiEmail", { email: guests.invalid[0] });
    else if (guests.emails.length > MEETING_GUESTS_MAX) out.guests = t("loiNhieuKhach", { max: MEETING_GUESTS_MAX });
    if (draft.mode === "ONLINE" && draft.location.trim() && !isHttp(draft.location.trim())) out.location = t("loiLink");
    if (draft.workingLink.trim() && !isHttp(draft.workingLink.trim())) out.workingLink = t("loiLink");
    return out;
  };

  const save = async () => {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0 || !startAt || !endAt) return;
    const guests = parseGuestEmails(draft.guestText).emails;
    const input: MeetingInput = {
      title: draft.title.trim(),
      area: draft.area,
      customerId: draft.area === "CLIENTS" ? draft.client.customerId || null : null,
      brandId: draft.area === "CLIENTS" ? draft.client.brandId || null : null,
      projectId: draft.area === "CLIENTS" ? draft.client.projectId || null : null,
      organizerId: draft.organizerId,
      attendeeIds: draft.attendees.map((p) => p.id),
      guestEmails: guestsShown ? guests : [],
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      mode: draft.mode,
      location: draft.location.trim() || null,
      agenda: draft.agenda.trim() || null,
      workingLink: draft.workingLink.trim() || null,
      googleSync: draft.googleSync,
    };
    setSaving(true);
    try {
      const result = meeting ? await updateMeeting(meeting.id, input) : await createMeeting(input);
      toast.success(meeting ? t("daLuu") : t("daTao"));
      for (const w of result.warnings) toast.warning(labels.warning(w));
      onSaved(result);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  const areaOptions = useMemo(
    () => setup.areas.map((a) => ({ value: a.area, label: labels.area(a.area) })),
    [setup.areas, labels],
  );
  const organizerOptions = setup.organizers.map((o) => ({ value: o.id, label: o.id === setup.me.id ? t("toi", { name: o.name }) : o.name }));
  const modeOptions = MEETING_MODES.map((m) => ({ value: m, label: labels.mode(m) }));
  const meetingDay = startAt ? vnYmd(startAt) : "";

  // OGS-372: khung "Khách ngoài sẽ thấy" — cùng hàm máy chủ dùng để dựng mô tả event Google.
  const previewGuests = guestsShown && googleReady && draft.googleSync ? parseGuestEmails(draft.guestText).emails : [];
  const preview =
    previewGuests.length > 0
      ? guestPreview({ title: draft.title, agenda: draft.agenda, mode: draft.mode, location: draft.location, meetUrl: meeting?.meetUrl ?? null })
      : null;

  let googleStatus: ReactNode;
  if (!setup.googleConfigured) googleStatus = t("googleChuaBat");
  else if (googleReconnect)
    googleStatus = (
      <span className="inline-flex flex-wrap items-center gap-2 text-amber-800" data-meeting-google-reconnect>
        {organizerIsMe ? t("googleCanKetNoiLai") : t("googleNguoiChuTriCanKetNoiLai")}
        {organizerIsMe && (
          <button
            type="button"
            onClick={googleConnect.connect}
            disabled={googleConnect.connecting}
            className="inline-flex items-center gap-1 font-semibold text-blue-700 underline-offset-2 hover:underline disabled:opacity-60"
            data-meeting-google-connect
          >
            {googleConnect.connecting && <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {t("ketNoiLaiGoogle")}
          </button>
        )}
      </span>
    );
  else if (googleReady) googleStatus = t("googleDaKetNoi");
  else if (organizerIsMe)
    googleStatus = (
      <span className="inline-flex flex-wrap items-center gap-2">
        {t("googleChuaKetNoi")}
        <button
          type="button"
          onClick={googleConnect.connect}
          disabled={googleConnect.connecting}
          className="inline-flex items-center gap-1 font-semibold text-blue-700 underline-offset-2 hover:underline disabled:opacity-60"
          data-meeting-google-connect
        >
          {googleConnect.connecting && <LoaderCircle size={12} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          {t("ketNoiGoogle")}
        </button>
      </span>
    );
  else googleStatus = t("googleNguoiChuTriChuaKetNoi");

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!saving) void save();
      }}
      data-meeting-form={meeting ? "edit" : "create"}
    >
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 max-[420px]:px-3">
        {setup.areas.length === 0 && (
          <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
            {t("khongTaoDuoc")}
          </p>
        )}
        <section className={SECTION} aria-labelledby={`${ids.title}-s1`}>
          <h3 id={`${ids.title}-s1`} className={SECTION_TITLE}>
            {t("thongTin")}
          </h3>
          <ModalField label={t("tenCuocHop")} htmlFor={ids.title} error={errors.title}>
            <input
              id={ids.title}
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={MEETING_TITLE_MAX}
              placeholder={t("tenGoiY")}
              aria-invalid={errors.title ? true : undefined}
              aria-required
              className={INPUT_CLASS}
              autoFocus
              data-meeting-title
            />
          </ModalField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ModalField label={t("khongGian")} labelId={ids.area}>
              <CustomSelect
                aria-labelledby={ids.area}
                value={draft.area}
                onChange={(v) => setDraft((d) => ({ ...d, area: v as MeetingAreaValue, client: { customerId: NONE, brandId: NONE, projectId: NONE } }))}
                options={areaOptions}
                disabled={setup.areas.length === 0}
              />
            </ModalField>
            <ModalField label={t("nguoiChuTri")} labelId={ids.organizer}>
              <CustomSelect
                aria-labelledby={ids.organizer}
                value={draft.organizerId}
                onChange={(v) => setDraft((d) => ({ ...d, organizerId: v, attendees: d.attendees.filter((p) => p.id !== v) }))}
                options={organizerOptions}
                alwaysSearchable={organizerOptions.length > 5}
              />
            </ModalField>
          </div>
          {draft.area === "CLIENTS" && areaOption?.spaceId && (
            <MeetingClientFields
              key={areaOption.spaceId}
              spaceId={areaOption.spaceId}
              value={draft.client}
              onChange={(client) => set("client", client)}
              disabled={saving}
              customerError={errors.client ?? null}
            />
          )}
        </section>

        <section className={SECTION} aria-labelledby={`${ids.title}-s2`}>
          <h3 id={`${ids.title}-s2`} className={SECTION_TITLE}>
            {t("lichVaNguoi")}
          </h3>
          <ModalField label={t("nguoiThamDu")} htmlFor={ids.attendees}>
            <AttendeePicker inputId={ids.attendees} people={setup.people} ownerId={draft.organizerId} value={draft.attendees} onChange={(v) => set("attendees", v)} />
          </ModalField>
          {guestsShown && (
            <ModalField
              label={t("khachNgoai")}
              htmlFor={ids.guests}
              error={errors.guests}
              hint={googleReady && draft.googleSync ? t("khachNgoaiGoiY") : t("khachNgoaiCanGoogle")}
            >
              <input
                id={ids.guests}
                value={draft.guestText}
                onChange={(e) => set("guestText", e.target.value)}
                placeholder="name@example.com, name2@example.com" // i18n-ignore — ví dụ email
                inputMode="email"
                disabled={!setup.canInviteGuests || !googleReady || !draft.googleSync}
                aria-invalid={errors.guests ? true : undefined}
                className={cn(INPUT_CLASS, "disabled:bg-slate-50 disabled:text-slate-500")}
                data-meeting-guests
              />
            </ModalField>
          )}
          {preview && (
            <div className="space-y-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2.5 text-[12.5px]" data-meeting-guest-preview>
              <p className="flex items-center gap-1.5 font-semibold text-sky-900">
                <Eye size={14} aria-hidden className="shrink-0" />
                {t("xemTruocKhach", { count: previewGuests.length })}
              </p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-800">
                <dt className="text-slate-500">{t("xemTruocTieuDe")}</dt>
                <dd className="min-w-0 break-words font-medium" data-preview-title>{preview.title || t("chuaNhap")}</dd>
                <dt className="text-slate-500">{t("xemTruocGio")}</dt>
                <dd className="min-w-0 break-words" data-preview-time>
                  {startAt && endAt && !timeError ? `${formatBlockRange(startAt, endAt, locale)} ${t("gioVn")}` : t("chuaNhap")}
                </dd>
                <dt className="text-slate-500">{t("xemTruocMoTa")}</dt>
                <dd className="min-w-0 whitespace-pre-wrap break-words" data-preview-description>{preview.description || t("khongCoMoTa")}</dd>
                <dt className="text-slate-500">{draft.mode === "ONLINE" ? t("linkHop") : t("diaDiem")}</dt>
                <dd className="min-w-0 break-all" data-preview-link>
                  {preview.link ?? preview.place ?? (preview.meetPending ? t("meetTaoKhiLuu") : t("chuaNhap"))}
                </dd>
              </dl>
              {preview.moneyExposed && (
                <p
                  className="flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11.5px] leading-relaxed text-amber-900 ring-1 ring-inset ring-amber-200"
                  role="status"
                  data-preview-money-warning
                >
                  <AlertTriangle size={13} aria-hidden className="mt-0.5 shrink-0" />
                  {t("canhBaoSoTien")}
                </p>
              )}
              <p className="text-[11.5px] leading-relaxed text-sky-900/80">{t("xemTruocGhiChu")}</p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ModalField label={t("batDau")} htmlFor={ids.start} error={errors.start}>
              <input
                id={ids.start}
                type="datetime-local"
                value={draft.start}
                onChange={(e) => set("start", e.target.value)}
                aria-invalid={errors.start ? true : undefined}
                aria-required
                className={INPUT_CLASS}
                data-meeting-start
              />
            </ModalField>
            <ModalField label={t("ketThuc")} htmlFor={ids.end} error={errors.end ?? liveEndError} hint={t("gmt7")}>
              <input
                id={ids.end}
                type="datetime-local"
                value={draft.end}
                onChange={(e) => set("end", e.target.value)}
                aria-invalid={errors.end || liveEndError ? true : undefined}
                aria-required
                className={INPUT_CLASS}
                data-meeting-end
              />
            </ModalField>
            <ModalField label={t("hinhThuc")} labelId={ids.mode}>
              <CustomSelect aria-labelledby={ids.mode} value={draft.mode} onChange={(v) => set("mode", v as MeetingModeValue)} options={modeOptions} />
            </ModalField>
            <ModalField label={draft.mode === "ONLINE" ? t("linkHop") : t("diaDiem")} htmlFor={ids.location} error={errors.location}>
              <input
                id={ids.location}
                value={draft.location}
                onChange={(e) => set("location", e.target.value)}
                maxLength={MEETING_LOCATION_MAX}
                placeholder={draft.mode === "ONLINE" ? t("linkHopGoiY") : t("diaDiemGoiY")}
                inputMode={draft.mode === "ONLINE" ? "url" : undefined}
                aria-invalid={errors.location ? true : undefined}
                className={INPUT_CLASS}
                data-meeting-location
              />
            </ModalField>
          </div>
          {shownConflicts.length > 0 && (
            <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900" data-meeting-conflicts>
              <p className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle size={14} aria-hidden className="shrink-0" />
                {t("trungLich")}
              </p>
              <ul className="mt-1 space-y-0.5">
                {shownConflicts.map((c) => (
                  <li key={c.person.id} className="break-words">
                    {t("banLuc", { name: c.person.name, time: busyText(c, meetingDay) })}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[12px] text-amber-800">{t("vanLuuDuoc")}</p>
            </div>
          )}
          <ModalField label={t("agenda")} htmlFor={ids.agenda}>
            <textarea
              id={ids.agenda}
              value={draft.agenda}
              onChange={(e) => set("agenda", e.target.value)}
              maxLength={MEETING_AGENDA_MAX}
              rows={3}
              placeholder={t("agendaGoiY")}
              className={TEXTAREA_CLASS}
              data-meeting-agenda
            />
          </ModalField>
          <ModalField label={t("workingLink")} htmlFor={ids.workingLink} error={errors.workingLink}>
            <input
              id={ids.workingLink}
              value={draft.workingLink}
              onChange={(e) => set("workingLink", e.target.value)}
              maxLength={MEETING_WORKING_LINK_MAX}
              placeholder="https://" // i18n-ignore — ví dụ link
              inputMode="url"
              aria-invalid={errors.workingLink ? true : undefined}
              className={INPUT_CLASS}
              data-meeting-working-link
            />
          </ModalField>
        </section>

        <section className={SECTION} aria-labelledby={`${ids.title}-s3`}>
          <h3 id={`${ids.title}-s3`} className={SECTION_TITLE}>
            {t("googleCalendar")}
          </h3>
          <label className="flex items-start gap-2 text-[13px] text-slate-800" htmlFor={ids.google}>
            <input
              id={ids.google}
              type="checkbox"
              checked={draft.googleSync && googleReady}
              disabled={!googleReady}
              onChange={(e) => set("googleSync", e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500/40 disabled:opacity-50"
              data-meeting-google
            />
            <span>
              <span className="font-medium">{t("dongBoGoogle")}</span>
              <small className="mt-0.5 block text-[12px] leading-relaxed text-slate-500">{t("dongBoGoiY")}</small>
            </span>
          </label>
          <p className="text-[12px] text-slate-600" data-meeting-google-status>
            {googleStatus}
          </p>
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3 max-[420px]:px-3">
        {footerStart}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={onCancel}>
            {t("huy")}
          </button>
          <button type="submit" className={BTN_PRIMARY} disabled={saving || setup.areas.length === 0} data-meeting-save>
            {saving && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
            {saving ? t("dangLuu") : meeting ? t("luu") : t("taoCuocHop")}
          </button>
        </div>
      </div>
    </form>
  );
}
