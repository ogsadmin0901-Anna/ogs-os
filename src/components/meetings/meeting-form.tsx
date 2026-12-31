"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Eye, LoaderCircle, Plus, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { AttendeePicker } from "@/components/spaces/calendar/attendee-picker";
import { BTN_OUTLINE, BTN_PRIMARY, BTN_SECONDARY, INPUT_CLASS, ModalField, TEXTAREA_CLASS } from "@/components/spaces/calendar/calendar-modal";
import { useGoogleConnect } from "@/components/calendar/use-google-connect";
import { MEETINGS_CHANGED_EVENT, fireShellEvent } from "@/components/os/shell-events";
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
import {
  MEETING_DOC_TITLE_MAX,
  MEETING_DOC_URL_MAX,
  MEETING_DOCS_MAX,
  MEETING_REMINDER_CHOICES,
  MEETING_REMINDER_DEFAULT,
  MEETING_REPEATS,
  seriesDays,
  seriesError,
  seriesLastAllowedDay,
  type MeetingRepeatValue,
  type MeetingScope,
} from "@/lib/meetings/meeting-series-model";
import type { MeetingConflictView, MeetingDetail, MeetingFormSetup, MeetingInput, MeetingPerson, MeetingSaveResult } from "@/lib/meetings/meeting-types";
import { MeetingClientFields, type MeetingClientValue } from "./meeting-client-fields";
import { useMeetingLabels } from "./meeting-labels";

// OGS-371 — form Cuộc họp (Tạo / Sửa) theo mockup #meeting: Thông tin cuộc họp (Tên, Không gian, Người chủ trì; Khách hàng → Client / Brand /
// Project) · Lịch & người tham dự (người tham dự, khách mời bên ngoài — chỉ CEO / Quản lý, Ngày + giờ GMT+7, Hình thức, Link họp / Địa điểm,
// Agenda, Working link) · Google Calendar (bật khi đã kết nối).
//  - Kết thúc ≤ bắt đầu → lỗi ngay dưới ô Kết thúc, không gửi (AC3; máy chủ kiểm lại).
//  - Trùng lịch trong Ogs OS (người chủ trì + người tham dự) → hộp vàng, vẫn cho lưu.
//  - OGS-372: cuộc họp có khách ngoài → khung "Khách ngoài sẽ thấy". Chủ trì cần kết nối lại Google → báo + nút kết nối lại.
// OGS-413 (PR2):
//  - 2 chế độ: Tạo nhanh (Tiêu đề, Ngày, Giờ bắt đầu / kết thúc — mặc định giờ tròn kế tiếp, dài 30 phút —, Người tham dự, Không gian) và
//    Đầy đủ (+ các ô cũ, Lặp lại, Nhắc trước, Tài liệu chuẩn bị). Hộp Sửa dùng Đầy đủ. Đổi chế độ giữ nguyên dữ liệu đã nhập.
//  - Ngày + 2 ô giờ (cùng ngày) → không họp qua nửa đêm. Cuộc họp cũ đang qua nửa đêm: chỉ báo lỗi khi người dùng đổi ngày / giờ.
//  - Lặp lại (chỉ khi tạo): Không lặp / Hằng ngày / Hằng tuần / Hằng tháng + "Kết thúc vào ngày" bắt buộc; vượt 1 năm / 100 buổi → lỗi ngay ở ô.
//    Sửa buổi thuộc chuỗi không có ô Lặp lại. Sửa "Cả chuỗi" (`scope`) → ô Ngày khoá (giữ ngày của từng buổi).
//  - Nhắc trước: Không nhắc / 5 / 15 / 30 / 60 phút (tạo mới mặc định 15).
//  - Khung: MeetingFormCore giữ dữ liệu + dựng các ô, nơi dùng tự vẽ khung qua `children` — hộp Sửa (MeetingForm: <form> + nút) và drawer
//    Create Studio (meeting-create-studio.tsx: StudioDrawerBody) dùng chung 1 form.

export type MeetingFormMode = "quick" | "full";

const NONE = "";
const CONFLICT_DEBOUNCE_MS = 400;
const DEFAULT_MINUTES = 30;
const SECTION = "space-y-4 rounded-xl border border-slate-200 p-4 max-[420px]:p-3";
const SECTION_TITLE = "text-[13px] font-semibold text-slate-800";
const FIELD_INPUT = cn(INPUT_CLASS, "min-w-0 max-w-full");

interface DocDraft {
  key: string;
  title: string;
  url: string;
}

interface Draft {
  title: string;
  area: MeetingAreaValue;
  client: MeetingClientValue;
  organizerId: string;
  attendees: MeetingPerson[];
  guestText: string;
  /** YYYY-MM-DD (giờ VN). */
  day: string;
  /** HH:mm. */
  startTime: string;
  endTime: string;
  mode: MeetingModeValue;
  location: string;
  agenda: string;
  workingLink: string;
  googleSync: boolean;
  repeat: MeetingRepeatValue;
  repeatUntil: string;
  reminder: number;
  docs: DocDraft[];
}

type Errors = Partial<Record<string, string>>;

const splitLocal = (at: Date) => {
  const [day, time] = instantToVnLocal(at).split("T");
  return { day, time };
};

/** Giờ tròn kế tiếp (GMT+7). */
const nextRoundHour = (now: Date) => new Date(Math.ceil(now.getTime() / 3_600_000) * 3_600_000);

let docSeq = 0;
const newDoc = (): DocDraft => ({ key: `d${++docSeq}`, title: "", url: "" });

function draftOf(meeting: MeetingDetail | null, setup: MeetingFormSetup, defaults: { area?: MeetingAreaValue | null; start?: Date | null }): Draft {
  if (meeting) {
    const start = splitLocal(new Date(meeting.startAt));
    return {
      title: meeting.title,
      area: meeting.area,
      client: { customerId: meeting.customer?.id ?? NONE, brandId: meeting.brand?.id ?? NONE, projectId: meeting.project?.id ?? NONE },
      organizerId: meeting.organizer.id,
      attendees: meeting.participants.filter((p) => !p.isOrganizer).map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl })),
      guestText: meeting.guests.map((g) => g.email).join(", "),
      day: start.day,
      startTime: start.time,
      endTime: splitLocal(new Date(meeting.endAt)).time,
      mode: meeting.mode,
      location: meeting.location ?? "",
      agenda: meeting.agenda ?? "",
      workingLink: meeting.workingLink ?? "",
      googleSync: meeting.google.sync,
      repeat: "NONE",
      repeatUntil: "",
      reminder: meeting.reminderMinutes ?? 0,
      docs: [],
    };
  }
  const area = setup.areas.find((a) => a.area === defaults.area)?.area ?? setup.areas[0]?.area ?? "OTHERS";
  const startAt = defaults.start ?? nextRoundHour(new Date());
  const start = splitLocal(startAt);
  const me = setup.organizers.find((o) => o.id === setup.me.id);
  return {
    title: "",
    area,
    client: { customerId: NONE, brandId: NONE, projectId: NONE },
    organizerId: setup.me.id,
    attendees: [],
    guestText: "",
    day: start.day,
    startTime: start.time,
    endTime: splitLocal(new Date(startAt.getTime() + DEFAULT_MINUTES * 60_000)).time,
    mode: "ONLINE",
    location: "",
    agenda: "",
    workingLink: "",
    // Mapping OGS-366: đồng bộ Google mặc định Bật khi người chủ trì đã kết nối.
    googleSync: me?.googleConnected === true,
    repeat: "NONE",
    repeatUntil: "",
    reminder: MEETING_REMINDER_DEFAULT,
    docs: [],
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

export interface MeetingFormParts {
  /** Các ô của form (không có khung / nút). */
  fields: ReactNode;
  /** Kiểm + lưu. Trả kết quả (null = lỗi, đã hiện dưới ô / dòng lỗi chung). */
  save: () => Promise<MeetingSaveResult | null>;
  saving: boolean;
  /** Đã nhập gì khác dữ liệu ban đầu. */
  dirty: boolean;
  /** Về form trống (Tạo & tạo tiếp). */
  reset: () => void;
  /** Lưu được (có Không gian tạo được). */
  canSubmit: boolean;
}

export function MeetingFormCore({
  meeting,
  setup,
  defaultArea,
  defaultStart,
  mode = "full",
  onModeChange,
  scope = "one",
  children,
}: {
  /** null = tạo mới. */
  meeting: MeetingDetail | null;
  setup: MeetingFormSetup;
  /** Không gian theo trang đang mở (tạo mới). */
  defaultArea?: MeetingAreaValue | null;
  /** Giờ bắt đầu gợi ý (tạo mới). */
  defaultStart?: Date | null;
  mode?: MeetingFormMode;
  /** Có → hiện nút "Thêm chi tiết" ở chế độ Tạo nhanh. */
  onModeChange?: (mode: MeetingFormMode) => void;
  /** Sửa buổi thuộc chuỗi: "Chỉ buổi này" / "Cả chuỗi". */
  scope?: MeetingScope;
  children: (parts: MeetingFormParts) => ReactNode;
}) {
  const t = useTranslations("components.meetings.form");
  const labels = useMeetingLabels();
  const locale = useAppLocale();
  const uid = useId();
  const ids = {
    title: `${uid}-title`,
    area: `${uid}-area`,
    organizer: `${uid}-organizer`,
    attendees: `${uid}-attendees`,
    guests: `${uid}-guests`,
    day: `${uid}-day`,
    start: `${uid}-start`,
    end: `${uid}-end`,
    mode: `${uid}-mode`,
    location: `${uid}-location`,
    agenda: `${uid}-agenda`,
    workingLink: `${uid}-working-link`,
    google: `${uid}-google`,
    repeat: `${uid}-repeat`,
    repeatUntil: `${uid}-repeat-until`,
    reminder: `${uid}-reminder`,
  };
  const [initial, setInitial] = useState<Draft>(() => draftOf(meeting, setup, { area: defaultArea, start: defaultStart }));
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [connectedNow, setConnectedNow] = useState(false);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const full = mode === "full" || !!meeting;
  const series = scope === "series";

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
  // Sửa mà chưa đổi ngày / giờ → giữ đúng giờ cũ (cuộc họp cũ qua nửa đêm vẫn lưu được).
  const timeTouched = draft.day !== initial.day || draft.startTime !== initial.startTime || draft.endTime !== initial.endTime;
  const keepOld = !!meeting && !timeTouched && !series;
  const startAt = keepOld ? new Date(meeting.startAt) : vnLocalToInstant(`${draft.day}T${draft.startTime}`);
  const endAt = keepOld ? new Date(meeting.endAt) : vnLocalToInstant(`${draft.day}T${draft.endTime}`);
  const timeError = startAt && endAt ? meetingTimeError(startAt, endAt, { allowOvernight: keepOld }) : null;
  const liveEndError =
    timeError === "endBeforeStart" ? t("loiKetThuc") : timeError === "tooLong" ? t("loiQuaDai") : timeError === "overnight" ? t("loiQuaNuaDem") : null;

  // ---------- Lặp lại ----------
  const repeatOn = !meeting && full && draft.repeat !== "NONE";
  const repeatErr = repeatOn && draft.day ? seriesError(draft.day, draft.repeat as Exclude<MeetingRepeatValue, "NONE">, draft.repeatUntil || null) : null;
  // Lỗi ngay ở ô khi đã chọn ngày kết thúc (chưa chọn → báo khi bấm Lưu).
  const liveRepeatError = repeatErr && (draft.repeatUntil || errors.repeatUntil) ? t(`loiLap.${repeatErr}`) : null;
  const repeatCount =
    repeatOn && !repeatErr && draft.repeatUntil ? seriesDays(draft.day, draft.repeat as Exclude<MeetingRepeatValue, "NONE">, draft.repeatUntil).length : 0;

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

  const filledDocs = draft.docs.filter((d) => d.title.trim() || d.url.trim());

  const validate = (): Errors => {
    const out: Errors = {};
    if (!draft.title.trim()) out.title = t("loiTen");
    if (draft.area === "CLIENTS" && !draft.client.customerId) out.client = t("loiKhach");
    if (!startAt) out.start = t("loiGio");
    if (!endAt) out.end = t("loiGio");
    else if (liveEndError) out.end = liveEndError;
    if (full) {
      const guests = parseGuestEmails(draft.guestText);
      if (guests.invalid.length > 0) out.guests = t("loiEmail", { email: guests.invalid[0] });
      else if (guests.emails.length > MEETING_GUESTS_MAX) out.guests = t("loiNhieuKhach", { max: MEETING_GUESTS_MAX });
      if (draft.mode === "ONLINE" && draft.location.trim() && !isHttp(draft.location.trim())) out.location = t("loiLink");
      if (draft.workingLink.trim() && !isHttp(draft.workingLink.trim())) out.workingLink = t("loiLink");
      if (repeatErr) out.repeatUntil = t(`loiLap.${repeatErr}`);
      if (!meeting) {
        for (const d of filledDocs) {
          if (!d.title.trim()) out[`doc:${d.key}:title`] = t("loiTenTaiLieu");
          if (!isHttp(d.url.trim())) out[`doc:${d.key}:url`] = t("loiLink");
        }
      }
    }
    return out;
  };

  const save = async (): Promise<MeetingSaveResult | null> => {
    const found = validate();
    setErrors(found);
    setServerError(null);
    if (Object.keys(found).length > 0 || !startAt || !endAt) {
      // Lỗi nằm trong phần Đầy đủ khi đang Tạo nhanh → mở Đầy đủ để thấy ô lỗi.
      if (!full && onModeChange && Object.keys(found).some((k) => !["title", "client", "start", "end"].includes(k))) onModeChange("full");
      return null;
    }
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
      reminderMinutes: draft.reminder,
      ...(meeting
        ? {}
        : {
            repeat: full ? draft.repeat : "NONE",
            repeatUntil: full && draft.repeat !== "NONE" ? draft.repeatUntil : null,
            prepDocs: full ? filledDocs.map((d) => ({ title: d.title.trim(), url: d.url.trim() })) : [],
          }),
    };
    setSaving(true);
    try {
      const result = meeting ? await updateMeeting(meeting.id, input, scope) : await createMeeting(input);
      const count = result.count ?? 1;
      if (meeting) toast.success(count > 1 ? t("daLuuChuoi", { count }) : t("daLuu"));
      else toast.success(count > 1 ? t("daTaoChuoi", { count }) : t("daTao"));
      for (const w of result.warnings) toast.warning(labels.warning(w));
      fireShellEvent(MEETINGS_CHANGED_EVENT);
      return result;
    } catch (err) {
      setServerError(actionErrorMessage(err, t("khongLuuDuoc")));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    const next = draftOf(null, setup, { area: draft.area, start: null });
    setInitial(next);
    setDraft(next);
    setErrors({});
    setServerError(null);
    setConflicts([]);
  };

  const areaOptions = useMemo(() => setup.areas.map((a) => ({ value: a.area, label: labels.area(a.area) })), [setup.areas, labels]);
  const organizerOptions = setup.organizers.map((o) => ({ value: o.id, label: o.id === setup.me.id ? t("toi", { name: o.name }) : o.name }));
  const modeOptions = MEETING_MODES.map((m) => ({ value: m, label: labels.mode(m) }));
  const repeatOptions = MEETING_REPEATS.map((r) => ({ value: r, label: t(`lap.${r}`) }));
  const reminderOptions = MEETING_REMINDER_CHOICES.map((m) => ({ value: String(m), label: m === 0 ? t("khongNhac") : t("nhacPhut", { count: m }) }));
  const meetingDay = startAt ? vnYmd(startAt) : "";

  // OGS-372: khung "Khách ngoài sẽ thấy" — cùng hàm máy chủ dùng để dựng mô tả event Google.
  const previewGuests = full && guestsShown && googleReady && draft.googleSync ? parseGuestEmails(draft.guestText).emails : [];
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

  // ---------- Các ô ----------
  const titleField = (
    <ModalField label={t("tenCuocHop")} htmlFor={ids.title} error={errors.title}>
      <input
        id={ids.title}
        value={draft.title}
        onChange={(e) => set("title", e.target.value)}
        maxLength={MEETING_TITLE_MAX}
        placeholder={t("tenGoiY")}
        aria-invalid={errors.title ? true : undefined}
        aria-required
        className={FIELD_INPUT}
        autoFocus
        data-meeting-title
      />
    </ModalField>
  );
  const areaField = (
    <ModalField label={t("khongGian")} labelId={ids.area}>
      <CustomSelect
        aria-labelledby={ids.area}
        value={draft.area}
        onChange={(v) => setDraft((d) => ({ ...d, area: v as MeetingAreaValue, client: { customerId: NONE, brandId: NONE, projectId: NONE } }))}
        options={areaOptions}
        disabled={setup.areas.length === 0}
      />
    </ModalField>
  );
  const clientFields =
    draft.area === "CLIENTS" && areaOption?.spaceId ? (
      <MeetingClientFields
        key={areaOption.spaceId}
        spaceId={areaOption.spaceId}
        value={draft.client}
        onChange={(client) => set("client", client)}
        disabled={saving}
        customerError={errors.client ?? null}
      />
    ) : null;
  const attendeesField = (
    <ModalField label={t("nguoiThamDu")} htmlFor={ids.attendees}>
      <AttendeePicker inputId={ids.attendees} people={setup.people} ownerId={draft.organizerId} value={draft.attendees} onChange={(v) => set("attendees", v)} />
    </ModalField>
  );
  const timeFields = (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-meeting-time>
      <div className="col-span-2 min-w-0 sm:col-span-1">
        <ModalField label={t("ngay")} htmlFor={ids.day} error={errors.start} hint={series ? t("caChuoiGiuNgay") : undefined}>
          <input
            id={ids.day}
            type="date"
            value={draft.day}
            onChange={(e) => set("day", e.target.value)}
            disabled={series}
            aria-invalid={errors.start ? true : undefined}
            aria-required
            className={cn(FIELD_INPUT, "disabled:bg-slate-50 disabled:text-slate-500")}
            data-meeting-day
          />
        </ModalField>
      </div>
      <ModalField label={t("gioBatDau")} htmlFor={ids.start}>
        <input
          id={ids.start}
          type="time"
          value={draft.startTime}
          onChange={(e) => set("startTime", e.target.value)}
          aria-required
          className={FIELD_INPUT}
          data-meeting-start
        />
      </ModalField>
      <ModalField label={t("gioKetThuc")} htmlFor={ids.end} error={errors.end ?? liveEndError}>
        <input
          id={ids.end}
          type="time"
          value={draft.endTime}
          onChange={(e) => set("endTime", e.target.value)}
          aria-invalid={errors.end || liveEndError ? true : undefined}
          aria-required
          className={FIELD_INPUT}
          data-meeting-end
        />
      </ModalField>
      <p className="col-span-2 -mt-1 text-[12px] text-slate-500 sm:col-span-3">{t("gmt7")}</p>
    </div>
  );
  const conflictBox =
    shownConflicts.length > 0 ? (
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
    ) : null;
  const errorBox = serverError ? (
    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700" data-meeting-save-error>
      {serverError}
    </p>
  ) : null;
  const noAreas =
    setup.areas.length === 0 ? (
      <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
        {t("khongTaoDuoc")}
      </p>
    ) : null;

  let fields: ReactNode;
  if (!full) {
    fields = (
      <div className="space-y-4" data-meeting-mode="quick">
        {noAreas}
        {titleField}
        {timeFields}
        {attendeesField}
        {areaField}
        {clientFields}
        {conflictBox}
        {onModeChange && (
          <button type="button" onClick={() => onModeChange("full")} className={cn(BTN_OUTLINE, "w-full sm:w-auto")} data-meeting-more>
            <Plus size={14} aria-hidden />
            {t("themChiTiet")}
          </button>
        )}
        {errorBox}
      </div>
    );
  } else {
    fields = (
      <div className="space-y-4" data-meeting-mode="full">
        {noAreas}
        {series && (
          <p className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[12.5px] text-blue-900" data-meeting-series-scope>
            <Repeat size={14} aria-hidden className="mt-0.5 shrink-0" />
            {t("caChuoiGhiChu")}
          </p>
        )}
        <section className={SECTION} aria-labelledby={`${uid}-s1`}>
          <h3 id={`${uid}-s1`} className={SECTION_TITLE}>
            {t("thongTin")}
          </h3>
          {titleField}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {areaField}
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
          {clientFields}
        </section>

        <section className={SECTION} aria-labelledby={`${uid}-s2`}>
          <h3 id={`${uid}-s2`} className={SECTION_TITLE}>
            {t("lichVaNguoi")}
          </h3>
          {attendeesField}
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
                className={cn(FIELD_INPUT, "disabled:bg-slate-50 disabled:text-slate-500")}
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
          {timeFields}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                className={FIELD_INPUT}
                data-meeting-location
              />
            </ModalField>
          </div>
          {conflictBox}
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
              className={FIELD_INPUT}
              data-meeting-working-link
            />
          </ModalField>
        </section>

        <section className={SECTION} aria-labelledby={`${uid}-s4`}>
          <h3 id={`${uid}-s4`} className={SECTION_TITLE}>
            {meeting ? t("nhacTruoc") : t("lapVaNhac")}
          </h3>
          {meeting?.series && !series && <p className="text-[12.5px] text-slate-600" data-meeting-series-note>{t("thuocChuoi")}</p>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!meeting && (
              <ModalField label={t("lapLai")} labelId={ids.repeat}>
                <CustomSelect
                  aria-labelledby={ids.repeat}
                  value={draft.repeat}
                  onChange={(v) => setDraft((d) => ({ ...d, repeat: v as MeetingRepeatValue }))}
                  options={repeatOptions}
                />
              </ModalField>
            )}
            {repeatOn && (
              <ModalField
                label={t("ketThucVaoNgay")}
                htmlFor={ids.repeatUntil}
                error={liveRepeatError ?? errors.repeatUntil}
                hint={
                  repeatCount > 0
                    ? `${t("seTaoBuoi", { count: repeatCount })}${draft.repeat === "MONTHLY" && Number(draft.day.slice(8, 10)) > 28 ? ` · ${t("boQuaThang", { day: Number(draft.day.slice(8, 10)) })}` : ""}`
                    : undefined
                }
              >
                <input
                  id={ids.repeatUntil}
                  type="date"
                  value={draft.repeatUntil}
                  min={draft.day || undefined}
                  max={draft.day ? seriesLastAllowedDay(draft.day) : undefined}
                  onChange={(e) => set("repeatUntil", e.target.value)}
                  aria-invalid={liveRepeatError || errors.repeatUntil ? true : undefined}
                  aria-required
                  className={FIELD_INPUT}
                  data-meeting-repeat-until
                />
              </ModalField>
            )}
            <ModalField label={t("nhacTruoc")} labelId={ids.reminder} hint={t("nhacGoiY")}>
              <CustomSelect aria-labelledby={ids.reminder} value={String(draft.reminder)} onChange={(v) => set("reminder", Number(v))} options={reminderOptions} />
            </ModalField>
          </div>
        </section>

        {!meeting && (
          <section className={SECTION} aria-labelledby={`${uid}-s5`} data-meeting-docs>
            <h3 id={`${uid}-s5`} className={SECTION_TITLE}>
              {t("taiLieuChuanBi")}
            </h3>
            {draft.docs.length === 0 && <p className="text-[12.5px] text-slate-500">{t("chuaCoTaiLieu")}</p>}
            <ul className="space-y-3">
              {draft.docs.map((d, i) => (
                <li key={d.key} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-start" data-meeting-doc-row>
                  <ModalField label={t("tenTaiLieu")} htmlFor={`${uid}-doc-${d.key}-t`} error={errors[`doc:${d.key}:title`]}>
                    <input
                      id={`${uid}-doc-${d.key}-t`}
                      value={d.title}
                      maxLength={MEETING_DOC_TITLE_MAX}
                      onChange={(e) => set("docs", draft.docs.map((x) => (x.key === d.key ? { ...x, title: e.target.value } : x)))}
                      placeholder={t("tenTaiLieuGoiY")}
                      className={FIELD_INPUT}
                    />
                  </ModalField>
                  <ModalField label={t("linkTaiLieu")} htmlFor={`${uid}-doc-${d.key}-u`} error={errors[`doc:${d.key}:url`]}>
                    <input
                      id={`${uid}-doc-${d.key}-u`}
                      value={d.url}
                      maxLength={MEETING_DOC_URL_MAX}
                      inputMode="url"
                      onChange={(e) => set("docs", draft.docs.map((x) => (x.key === d.key ? { ...x, url: e.target.value } : x)))}
                      placeholder="https://" // i18n-ignore — ví dụ link
                      className={FIELD_INPUT}
                    />
                  </ModalField>
                  <button
                    type="button"
                    onClick={() => set("docs", draft.docs.filter((x) => x.key !== d.key))}
                    className={cn(BTN_SECONDARY, "justify-self-start text-red-700 hover:bg-red-50 sm:mt-6")}
                    aria-label={t("xoaTaiLieuSo", { index: i + 1 })}
                  >
                    <Trash2 size={14} aria-hidden />
                    <span className="sm:hidden">{t("xoaTaiLieu")}</span>
                  </button>
                </li>
              ))}
            </ul>
            {draft.docs.length < MEETING_DOCS_MAX && (
              <button type="button" onClick={() => set("docs", [...draft.docs, newDoc()])} className={BTN_OUTLINE} data-meeting-doc-add>
                <Plus size={14} aria-hidden />
                {t("themTaiLieu")}
              </button>
            )}
          </section>
        )}

        <section className={SECTION} aria-labelledby={`${uid}-s3`}>
          <h3 id={`${uid}-s3`} className={SECTION_TITLE}>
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
        {errorBox}
      </div>
    );
  }

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  return <>{children({ fields, save, saving, dirty, reset, canSubmit: setup.areas.length > 0 })}</>;
}

/** Hộp Sửa (và tạo trong khung CalendarModal): <form> + các ô Đầy đủ + nút Hủy / Lưu. */
export function MeetingForm({
  meeting,
  setup,
  defaultArea,
  defaultStart,
  scope = "one",
  onSaved,
  onCancel,
  footerStart,
}: {
  /** null = tạo mới. */
  meeting: MeetingDetail | null;
  setup: MeetingFormSetup;
  defaultArea?: MeetingAreaValue | null;
  defaultStart?: Date | null;
  /** Sửa buổi thuộc chuỗi: "Chỉ buổi này" / "Cả chuỗi". */
  scope?: MeetingScope;
  onSaved: (result: MeetingSaveResult) => void;
  onCancel: () => void;
  /** Nội dung đầu hàng nút. */
  footerStart?: ReactNode;
}) {
  const t = useTranslations("components.meetings.form");
  return (
    <MeetingFormCore meeting={meeting} setup={setup} defaultArea={defaultArea} defaultStart={defaultStart} scope={scope} mode="full">
      {({ fields, save, saving, canSubmit }) => (
        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (saving) return;
            void save().then((result) => result && onSaved(result));
          }}
          data-meeting-form={meeting ? "edit" : "create"}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-[420px]:px-3">{fields}</div>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3 max-[420px]:px-3">
            {footerStart}
            <div className="ml-auto flex items-center gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={onCancel} disabled={saving}>
                {t("huy")}
              </button>
              <button type="submit" className={BTN_PRIMARY} disabled={saving || !canSubmit} aria-busy={saving || undefined} data-meeting-save>
                {saving && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
                {saving ? t("dangLuu") : meeting ? t("luu") : t("taoCuocHop")}
              </button>
            </div>
          </div>
        </form>
      )}
    </MeetingFormCore>
  );
}
