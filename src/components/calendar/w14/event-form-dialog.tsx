"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { createTimeBlock, updateTimeBlock } from "@/actions/time-blocks";
import { actionErrorMessage } from "@/lib/action-error";
import { MIN_BLOCK_MINUTES, isYmd, vnInstant, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import { TIME_BLOCK_NOTES_MAX, TIME_BLOCK_TITLE_MAX } from "@/lib/validations/time-block";
import type { CalendarOsEvent, CalendarW14Person } from "@/lib/calendar-w14/calendar-w14-model";
import { AttendeePicker } from "@/components/spaces/calendar/attendee-picker";
import { BTN_PRIMARY, BTN_SECONDARY, CalendarModal, INPUT_CLASS, ModalBody, ModalField, ModalFooter, TEXTAREA_CLASS } from "@/components/spaces/calendar/calendar-modal";

// OGS-208 — form Tạo sự kiện (W30): đúng 5 trường Tiêu đề · Ngày · Giờ bắt đầu và kết thúc · Người tham dự · Ghi chú. Lưu vào model sự
// kiện calendar có sẵn (TimeBlock) qua createTimeBlock / updateTimeBlock (máy chủ kiểm quyền: người tạo / chủ lịch). Bấm Sự kiện OS trên
// lịch → mở lại form này: sửa được (canEdit) hoặc chỉ xem.

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

function minutesOf(value: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes <= 24 * 60 ? minutes : null;
}

interface Draft {
  title: string;
  date: Ymd;
  start: string;
  end: string;
  attendees: CalendarW14Person[];
  notes: string;
}

function draftOf(event: CalendarOsEvent | null, defaultDate: Ymd): Draft {
  if (!event) return { title: "", date: defaultDate, start: "09:00", end: "10:00", attendees: [], notes: "" };
  const start = new Date(event.startAt);
  const end = new Date(event.endAt);
  const day = vnYmd(start);
  const endMin = vnYmd(end) === day ? vnMinuteOfDay(end) : 24 * 60;
  return {
    title: event.title,
    date: day,
    start: hhmm(vnMinuteOfDay(start)),
    end: endMin >= 24 * 60 ? "23:59" : hhmm(endMin),
    attendees: event.attendees,
    notes: event.notes ?? "",
  };
}

type Errors = Partial<Record<"title" | "date" | "time", string>>;

export function EventFormDialog({
  event,
  defaultDate,
  me,
  people,
  onClose,
  onSaved,
}: {
  /** null = tạo mới. */
  event: CalendarOsEvent | null;
  defaultDate: Ymd;
  me: CalendarW14Person;
  /** Người mời được (mọi người dùng đang hoạt động). */
  people: readonly CalendarW14Person[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("components.calendar.w14.eventForm");
  const ids = { title: useId(), date: useId(), start: useId(), end: useId(), attendees: useId(), notes: useId() };
  const [draft, setDraft] = useState<Draft>(() => draftOf(event, defaultDate));
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const readOnly = event !== null && !event.canEdit;
  const ownerId = event?.owner.id ?? me.id;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const validate = (): Errors => {
    const out: Errors = {};
    if (!draft.title.trim()) out.title = t("loiTieuDe");
    if (!isYmd(draft.date)) out.date = t("loiNgay");
    const start = minutesOf(draft.start);
    const end = minutesOf(draft.end);
    if (start === null || end === null) out.time = t("loiGio");
    else if (end - start < MIN_BLOCK_MINUTES) out.time = t("loiGioKetThuc", { minutes: MIN_BLOCK_MINUTES });
    return out;
  };

  const save = async () => {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const payload = {
      title: draft.title.trim(),
      notes: draft.notes.trim() ? draft.notes.trim() : null,
      startAt: vnInstant(draft.date, minutesOf(draft.start)!).toISOString(),
      endAt: vnInstant(draft.date, minutesOf(draft.end)!).toISOString(),
      attendeeIds: draft.attendees.map((p) => p.id),
    };
    setSaving(true);
    try {
      if (event) await updateTimeBlock(event.id, payload);
      else await createTimeBlock(payload);
      toast.success(event ? t("daLuu") : t("daTao"));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  const title = event ? (readOnly ? t("xemSuKien") : t("suaSuKien")) : t("taoSuKien");
  return (
    <CalendarModal title={title} subtitle={readOnly ? t("chiXem") : undefined} onClose={onClose}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!readOnly && !saving) void save();
        }}
        data-event-form={event ? "edit" : "create"}
      >
        <ModalBody>
          <ModalField label={t("tieuDe")} htmlFor={ids.title} error={errors.title}>
            <input
              id={ids.title}
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={TIME_BLOCK_TITLE_MAX}
              readOnly={readOnly}
              aria-invalid={errors.title ? true : undefined}
              className={INPUT_CLASS}
              autoFocus={!readOnly}
            />
          </ModalField>
          <ModalField label={t("ngay")} htmlFor={ids.date} error={errors.date}>
            <input
              id={ids.date}
              type="date"
              value={draft.date}
              onChange={(e) => set("date", e.target.value)}
              readOnly={readOnly}
              aria-invalid={errors.date ? true : undefined}
              className={INPUT_CLASS}
            />
          </ModalField>
          <ModalField label={t("gio")} htmlFor={ids.start} error={errors.time}>
            <div className="flex items-center gap-2">
              <input
                id={ids.start}
                type="time"
                value={draft.start}
                onChange={(e) => set("start", e.target.value)}
                readOnly={readOnly}
                aria-label={t("gioBatDau")}
                aria-invalid={errors.time ? true : undefined}
                className={INPUT_CLASS}
              />
              <span aria-hidden className="text-slate-400">
                –
              </span>
              <input
                id={ids.end}
                type="time"
                value={draft.end}
                onChange={(e) => set("end", e.target.value)}
                readOnly={readOnly}
                aria-label={t("gioKetThuc")}
                aria-invalid={errors.time ? true : undefined}
                className={INPUT_CLASS}
              />
            </div>
          </ModalField>
          <ModalField label={t("nguoiThamDu")} htmlFor={ids.attendees}>
            {readOnly ? (
              <p id={ids.attendees} className="text-[13px] text-slate-700">
                {draft.attendees.length ? draft.attendees.map((p) => p.name).join(", ") : t("khongCo")}
              </p>
            ) : (
              <AttendeePicker inputId={ids.attendees} people={people} ownerId={ownerId} value={draft.attendees} onChange={(v) => set("attendees", v)} />
            )}
          </ModalField>
          <ModalField label={t("ghiChu")} htmlFor={ids.notes}>
            <textarea
              id={ids.notes}
              value={draft.notes}
              onChange={(e) => set("notes", e.target.value)}
              maxLength={TIME_BLOCK_NOTES_MAX}
              readOnly={readOnly}
              rows={3}
              className={TEXTAREA_CLASS}
            />
          </ModalField>
        </ModalBody>
        <ModalFooter>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" className={BTN_SECONDARY} onClick={onClose}>
              {readOnly ? t("dong") : t("huy")}
            </button>
            {!readOnly && (
              <button type="submit" className={BTN_PRIMARY} disabled={saving} data-event-save>
                {saving ? t("dangLuu") : t("luu")}
              </button>
            )}
          </div>
        </ModalFooter>
      </form>
    </CalendarModal>
  );
}
