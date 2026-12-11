"use client";

import { useCallback, useEffect, useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import { MINUTES_PER_DAY, SNAP_MINUTES, dayOfWeek, formatDayMonth, formatDuration, formatMinutes, isYmd, vnInstant, type Ymd, weekdayLong } from "@/lib/calendar-time";
import type { CalendarEventColor } from "@/lib/calendar-event-colors";
import type { CalendarContext, CalendarPerson, TimeBlockItem } from "@/lib/time-block-types";
import type { BlockProductRef } from "@/lib/time-block-product";
import { TIME_BLOCK_NOTES_MAX, TIME_BLOCK_TITLE_MAX, blockRangeError } from "@/lib/validations/time-block";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  INPUT_CLASS,
  ModalBody,
  ModalField,
  ModalFooter,
  TEXTAREA_CLASS,
} from "./calendar-modal";
import type { DraftRange } from "./draft-store";
import { parentLabel } from "./calendar-task-groups";
import { TaskPicker, blockLinkedTask, type LinkedTask } from "./task-picker";
import { EventProductField, linkedTaskKey } from "./event-product-field";
import { placeBlock } from "./calendar-constants";
import { AttendeePicker } from "./attendee-picker";
import { EventColorField } from "./event-color-field";
import { personColor } from "./calendar-colors";
import { GoogleMeetField } from "./google-meet-field";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";
import type { AppLocale } from "@/i18n/locale";
import { LiveShiftField } from "./live-shift-field";

export interface BlockFormValues {
  title: string;
  notes: string;
  day: Ymd;
  startMin: number;
  endMin: number;
  /** Chủ sự kiện (lịch của ai) — chỉ để không tự mời mình. */
  ownerId: string;
  attendees: CalendarPerson[];
  task: LinkedTask | null;
  /** Màu riêng của khối; null = mặc định (xanh dương). */
  color: CalendarEventColor | null;
  /** Sản phẩm của sự kiện TỰ DO (gắn việc → theo việc, giá trị này bỏ qua — src/lib/time-block-product.ts). */
  productId: string | null;
  /** Sản phẩm đã biết của việc đang gắn lúc mở form sửa (khỏi tải lại). */
  taskProduct?: { taskId: string; product: BlockProductRef | null } | null;
  /** Bật Google Meet (tạo / giữ link Meet tự động). Thiếu = false. */
  googleMeet?: boolean;
  /** Link Meet đang có (form sửa) — chỉ để hiển thị. */
  meetUrl?: string | null;
  /** Ca live (OGS-64) — chỉ bật được khi gắn công việc. Thiếu = form không biết (không gửi, server giữ nguyên). */
  isLiveShift?: boolean;
}

/** Giá trị form sửa của 1 khối (Lịch + tab "Theo sản phẩm" dùng chung). */
export function blockEditValues(block: TimeBlockItem): BlockFormValues {
  const { day, startMin, endMin } = placeBlock(block);
  const task = blockLinkedTask(block);
  return {
    title: block.title,
    notes: block.notes ?? "",
    day,
    startMin,
    endMin,
    ownerId: block.user.id,
    attendees: block.attendees,
    task,
    color: block.color ?? null,
    productId: task ? null : (block.product?.id ?? null),
    taskProduct: task && block.product !== undefined ? { taskId: linkedTaskKey(task), product: block.product } : null,
    ...(block.meetUrl !== undefined ? { googleMeet: block.meetUrl !== null, meetUrl: block.meetUrl } : {}),
    ...(block.isLiveShift !== undefined ? { isLiveShift: block.isLiveShift } : {}),
  };
}

interface BlockFormProps {
  mode: "create" | "edit";
  initial: BlockFormValues;
  context: CalendarContext;
  /** Có → hiện ô "Lịch của" (chỉ form mở từ tab "Theo sản phẩm"). */
  owners?: CalendarPerson[];
  onCancel: () => void;
  /** true = đã lưu (popup sẽ đóng) · false = lỗi (đã báo toast, giữ form). */
  onSubmit: (values: BlockFormValues) => Promise<boolean>;
  /** Form tạo mới: báo khoảng giờ đang chọn để vẽ khối nháp trên lưới. */
  onRangeChange?: (range: DraftRange | null) => void;
}

interface FormErrors {
  title?: string;
  day?: string;
  time?: string;
}

interface Option {
  value: string;
  label: string;
}

const START_OPTIONS: Option[] = Array.from({ length: MINUTES_PER_DAY / SNAP_MINUTES }, (_, i) => {
  const minutes = i * SNAP_MINUTES;
  return { value: String(minutes), label: formatMinutes(minutes) };
});

function endOptions(startMin: number, locale: AppLocale): Option[] {
  // Mốc 15 phút đầu tiên cách giờ bắt đầu ≥ 15 phút (giờ bắt đầu lẻ vẫn ra khối hợp lệ).
  const first = Math.ceil((startMin + SNAP_MINUTES) / SNAP_MINUTES) * SNAP_MINUTES;
  const count = Math.max(0, Math.floor((MINUTES_PER_DAY - first) / SNAP_MINUTES) + 1);
  return Array.from({ length: count }, (_, i) => {
    const minutes = first + i * SNAP_MINUTES;
    return { value: String(minutes), label: `${formatMinutes(minutes)} (${formatDuration(minutes - startMin, locale)})` };
  });
}

/** Giờ lẻ (không chia hết 15 phút, vd block cũ) vẫn phải có trong danh sách để hiển thị đúng. */
function withCurrent(options: Option[], minutes: number, label: string): Option[] {
  if (options.some((option) => option.value === String(minutes))) return options;
  return [...options, { value: String(minutes), label }].sort((a, b) => Number(a.value) - Number(b.value));
}

function validate(t: Translate, values: BlockFormValues): FormErrors {
  const errors: FormErrors = {};
  if (!values.title.trim() && !values.task) errors.title = t("nhapTieuDeHoacChon");
  if (!isYmd(values.day)) {
    errors.day = t("chonNgayHopLe");
  } else {
    const rangeError = blockRangeError(vnInstant(values.day, values.startMin), vnInstant(values.day, values.endMin));
    if (rangeError) errors.time = rangeError;
  }
  return errors;
}

export function BlockForm({ mode, initial, context, owners, onCancel, onSubmit, onRangeChange }: BlockFormProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.blockForm");
  const ids = {
    title: useId(),
    task: useId(),
    taskLabel: useId(),
    day: useId(),
    start: useId(),
    end: useId(),
    attendees: useId(),
    color: useId(),
    notes: useId(),
    product: useId(),
    owner: useId(),
  };
  const [values, setValues] = useState<BlockFormValues>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const errors = submitted ? validate(t, values) : {};
  const set = <K extends keyof BlockFormValues>(key: K, value: BlockFormValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  const { day, startMin, endMin } = values;
  useEffect(() => {
    if (mode !== "create" || !onRangeChange) return;
    onRangeChange(isYmd(day) && endMin > startMin ? { day, startMin, endMin } : null);
  }, [mode, onRangeChange, day, startMin, endMin]);

  const changeStart = (raw: string) => {
    const nextStart = Number(raw);
    // Giữ thời lượng như Google Calendar; kẹp kết thúc ≤ 24:00 và ≥ bắt đầu + 15 phút.
    const duration = values.endMin - values.startMin;
    const nextEnd = Math.min(Math.max(nextStart + duration, nextStart + SNAP_MINUTES), MINUTES_PER_DAY);
    setValues((current) => ({ ...current, startMin: nextStart, endMin: nextEnd }));
  };

  // Ổn định tham chiếu: GoogleMeetField nghe postMessage theo callback này.
  const setGoogleMeet = useCallback((googleMeet: boolean) => setValues((current) => ({ ...current, googleMeet })), []);

  const changeOwner = (ownerId: string) =>
    setValues((current) => ({ ...current, ownerId, attendees: current.attendees.filter((person) => person.id !== ownerId) }));

  const pickTask =(task: LinkedTask | null) =>
    setValues((current) => ({ ...current, task, title: task && !current.title.trim() ? task.title : current.title }));

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitted(true);
    if (saving || Object.keys(validate(t, values)).length > 0) return;
    setSaving(true);
    const ok = await onSubmit(values);
    if (!ok) setSaving(false);
  };

  const submitOnModEnter = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  };

  const startOptions = withCurrent(START_OPTIONS, startMin, formatMinutes(startMin));
  const endChoices = withCurrent(endOptions(startMin, locale), endMin, formatMinutes(endMin));

  return (
    <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
      <ModalBody>
        <ModalField label={t("tieuDe")} htmlFor={ids.title} error={errors.title}>
          <input
            id={ids.title}
            autoFocus
            value={values.title}
            maxLength={TIME_BLOCK_TITLE_MAX}
            placeholder={t("themTieuDe")}
            aria-invalid={errors.title ? true : undefined}
            onChange={(e) => set("title", e.target.value)}
            className={`${INPUT_CLASS} text-[14px] font-medium`}
          />
        </ModalField>

        {owners && owners.length > 0 && (
          <ModalField label={t("lichCua")} htmlFor={ids.owner}>
            <CustomSelect
              id={ids.owner}
              value={values.ownerId}
              onChange={changeOwner}
              options={owners.map((person) => ({ value: person.id, label: person.name }))}
            />
          </ModalField>
        )}

        <ModalField
          label={t("congViecLienQuan")}
          htmlFor={values.task ? undefined : ids.task}
          labelId={ids.taskLabel}
          hint={values.task?.kind === "subtask" && values.task.parent ? t("subtaskCua", { value: parentLabel(values.task.parent) }) : undefined}
        >
          <TaskPicker
            inputId={ids.task}
            labelId={ids.taskLabel}
            person={values.ownerId}
            day={values.day}
            value={values.task}
            onChange={pickTask}
          />
        </ModalField>

        <ModalField
          label={t("sanPham")}
          htmlFor={values.task ? undefined : ids.product}
          hint={values.task ? t("theoSanPhamCuaCong") : t("suKienHienOTab")}
        >
          <EventProductField
            inputId={ids.product}
            products={context.products ?? []}
            task={values.task}
            value={values.productId}
            onChange={(productId) => set("productId", productId)}
            initialTaskProduct={initial.taskProduct}
          />
        </ModalField>

        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="col-span-2 sm:col-span-1">
              <ModalField label={t("ngay")} htmlFor={ids.day} error={errors.day}>
                <input
                  id={ids.day}
                  type="date"
                  required
                  value={day}
                  aria-invalid={errors.day ? true : undefined}
                  onChange={(e) => set("day", e.target.value)}
                  className={INPUT_CLASS}
                />
              </ModalField>
            </div>
            <ModalField label={t("batDau")} htmlFor={ids.start}>
              <CustomSelect id={ids.start} value={String(startMin)} onChange={changeStart} options={startOptions} />
            </ModalField>
            <ModalField label={t("ketThuc")} htmlFor={ids.end}>
              <CustomSelect id={ids.end} value={String(endMin)} onChange={(v) => set("endMin", Number(v))} options={endChoices} />
            </ModalField>
          </div>
          {errors.time ? (
            <p role="alert" className="text-[12px] font-medium text-red-600">
              {errors.time}
            </p>
          ) : (
            isYmd(day) && (
              <p className="text-[12px] text-slate-500">
                {weekdayLong(dayOfWeek(day), locale)}, {formatDayMonth(day, locale)} · {formatDuration(endMin - startMin, locale)}
              </p>
            )
          )}
        </div>

        <ModalField
          label={t("nguoiThamGia")}
          htmlFor={ids.attendees}
          hint={t("suKienHienCaTren")}
        >
          <AttendeePicker
            inputId={ids.attendees}
            people={context.people}
            ownerId={values.ownerId}
            value={values.attendees}
            onChange={(attendees) => set("attendees", attendees)}
          />
        </ModalField>

        <GoogleMeetField
          status={context.google}
          checked={values.googleMeet ?? false}
          onChange={setGoogleMeet}
          meetUrl={values.meetUrl ?? null}
        />

        <LiveShiftField
          hasTask={values.task !== null}
          checked={values.task !== null && (values.isLiveShift ?? false)}
          onChange={(isLiveShift) => set("isLiveShift", isLiveShift)}
        />

        <ModalField label={t("mau")} labelId={ids.color}>
          <EventColorField labelId={ids.color} value={values.color} onChange={(color) => set("color", color)} />
        </ModalField>

        <ModalField
          label={t("moTa")}
          htmlFor={ids.notes}
          hint={
            <span className="flex justify-between gap-2">
              <span>{t("ctrlEnterDeLuu")}</span>
              <span className="tabular-nums">
                {values.notes.length}/{TIME_BLOCK_NOTES_MAX}
              </span>
            </span>
          }
        >
          <textarea
            id={ids.notes}
            rows={3}
            value={values.notes}
            maxLength={TIME_BLOCK_NOTES_MAX}
            placeholder={t("chuanBiGiLinkTai")}
            onChange={(e) => set("notes", e.target.value)}
            onKeyDown={submitOnModEnter}
            className={TEXTAREA_CLASS}
          />
        </ModalField>
      </ModalBody>
      <ModalFooter>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onCancel} className={BTN_SECONDARY}>
            {t("huy")}
          </button>
          <button type="submit" disabled={saving} className={BTN_PRIMARY}>
            {saving && <LoaderCircle size={14} aria-hidden className="animate-spin" />}
            {t("luu")}
          </button>
        </div>
      </ModalFooter>
    </form>
  );
}
