"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { getUsers } from "@/actions/lookups";
import { cn } from "@/lib/utils";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { OptionAvatar } from "@/components/ui/person-option";
import { normalizeSearch } from "@/lib/my-work-space-model";
import { NO_WAITING, WAITING_NAME_MAX, WAITING_WHAT_MAX, waitingInputOf, type WaitingInput, type WorkWaiting } from "@/lib/work-waiting-model";

// OGS-311 — 3 ô "Đang chờ" dùng chung (form Tạo việc, chi tiết việc, sửa nhanh trên dòng việc): Đang chờ ai (chọn người trong OS hoặc gõ
// tên ngoài — khách, PMAX…), Chờ gì (1 dòng), Ngày follow-up. Ô điều khiển ngoài (value / onChange). Quá độ dài → báo ngay dưới ô (máy chủ
// vẫn kiểm lại). Danh sách người: getUsers (người thật, không tài khoản hệ thống) — tải 1 lần mỗi lần mở trang.

/** Giá trị form (chuỗi — "" = trống). */
export interface WaitingFormValue {
  userId: string | null;
  name: string;
  what: string;
  followUpDate: string;
}

export const EMPTY_WAITING_FORM: WaitingFormValue = { userId: null, name: "", what: "", followUpDate: "" };

export function waitingFormOf(w: WorkWaiting | null | undefined): WaitingFormValue {
  const v = w ?? NO_WAITING;
  return { userId: v.userId, name: v.name ?? "", what: v.what ?? "", followUpDate: v.followUpDate ?? "" };
}

export const sameWaitingForm = (a: WaitingFormValue, b: WaitingFormValue): boolean =>
  (a.userId ?? null) === (b.userId ?? null) && a.name.trim() === b.name.trim() && a.what.trim() === b.what.trim() && a.followUpDate === b.followUpDate;

export const waitingFormFilled = (v: WaitingFormValue): boolean => !!v.userId || !!v.name.trim() || !!v.what.trim() || !!v.followUpDate;

/** Lỗi độ dài (null = hợp lệ). */
export function waitingFormErrors(v: WaitingFormValue): { name: boolean; what: boolean } {
  return { name: v.name.trim().length > WAITING_NAME_MAX, what: v.what.trim().length > WAITING_WHAT_MAX };
}

export const waitingFormInvalid = (v: WaitingFormValue): boolean => {
  const e = waitingFormErrors(v);
  return e.name || e.what;
};

export const waitingPayload = (v: WaitingFormValue): WaitingInput => waitingInputOf(v);

interface Person {
  id: string;
  name: string;
  avatarUrl: string | null;
}

let peopleCache: Promise<Person[]> | null = null;

function usePeople(enabled: boolean): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    peopleCache ??= getUsers().catch(() => {
      peopleCache = null;
      return [];
    });
    void peopleCache.then((list) => {
      if (alive) setPeople(list);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return people;
}

const INPUT =
  "h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-[14px] text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:opacity-60 min-[901px]:text-[13px]";
const LABEL = "mb-1 block text-[12px] font-semibold text-slate-600";
const MAX_SUGGESTIONS = 8;

/** Ô "Đang chờ ai": gõ để tìm người trong OS; không chọn ai thì giữ tên gõ tay. */
function WaitingPersonInput({
  id,
  value,
  onChange,
  disabled,
  invalid,
  describedBy,
}: {
  id: string;
  value: WaitingFormValue;
  onChange: (next: Pick<WaitingFormValue, "userId" | "name">) => void;
  disabled?: boolean;
  invalid: boolean;
  describedBy?: string;
}) {
  const t = useTranslations("components.workWaiting");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const people = usePeople(open || !!value.userId);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const query = normalizeSearch(value.name);
  const matches = useMemo(() => {
    const list = query ? people.filter((p) => normalizeSearch(p.name).includes(query)) : people;
    return list.slice(0, MAX_SUGGESTIONS);
  }, [people, query]);
  const picked = value.userId ? people.find((p) => p.id === value.userId) : undefined;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const choose = (p: Person) => {
    onChange({ userId: p.id, name: p.name });
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative min-w-0" data-waiting-person>
      <div className="relative">
        {value.userId && (
          <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2">
            <OptionAvatar name={value.name || "?"} avatarUrl={picked?.avatarUrl} />
          </span>
        )}
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          value={value.name}
          disabled={disabled}
          placeholder={t("dangChoAiGoiY")}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            // Gõ lại → không còn là người trong OS đã chọn (giữ tên gõ tay cho tới khi chọn người).
            onChange({ userId: null, name: e.target.value });
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && open && matches[active]) {
              e.preventDefault();
              choose(matches[active]);
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              setOpen(false);
            }
          }}
          className={cn(INPUT, value.userId && "pl-9", (value.name || value.userId) && !disabled && "pr-9", invalid && "border-red-400")}
        />
        {(value.name || value.userId) && !disabled && (
          <button
            type="button"
            onClick={() => onChange({ userId: null, name: "" })}
            aria-label={t("boNguoi")}
            title={t("boNguoi")}
            className="absolute right-1.5 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      {open && !disabled && matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t("nguoiTrongOs")}
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {matches.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={p.id === value.userId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p)}
              onMouseEnter={() => setActive(i)}
              className={cn("flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] text-slate-800", i === active && "bg-slate-100")}
            >
              <OptionAvatar name={p.name} avatarUrl={p.avatarUrl} />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              {p.id === value.userId && <Check size={14} aria-hidden className="text-blue-600" />}
            </li>
          ))}
        </ul>
      )}
      {!value.userId && value.name.trim() && (
        <p className="mt-1 text-[12px] text-slate-500" data-waiting-typed>
          {t("tenGoTay")}
        </p>
      )}
    </div>
  );
}

/** 3 ô "Đang chờ". `compact` = 1 cột (tấm điện thoại / cột hẹp). */
export function WaitingFields({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: WaitingFormValue;
  onChange: (next: WaitingFormValue) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("components.workWaiting");
  const ids = { who: useId(), what: useId(), date: useId(), whoErr: useId(), whatErr: useId() };
  const errors = waitingFormErrors(value);
  const whatLen = value.what.trim().length;
  return (
    <div className={cn("grid gap-3", compact ? "grid-cols-1" : "grid-cols-1 min-[560px]:grid-cols-2")} data-waiting-fields>
      <div className="min-w-0">
        <label htmlFor={ids.who} className={LABEL}>
          {t("dangChoAi")}
        </label>
        <WaitingPersonInput
          id={ids.who}
          value={value}
          onChange={(next) => onChange({ ...value, ...next })}
          disabled={disabled}
          invalid={errors.name}
          describedBy={errors.name ? ids.whoErr : undefined}
        />
        {errors.name && (
          <p id={ids.whoErr} role="alert" className="mt-1 text-[12px] text-red-600">
            {t("tenQuaDai", { max: WAITING_NAME_MAX })}
          </p>
        )}
      </div>
      <div className="min-w-0">
        <label htmlFor={ids.date} className={LABEL}>
          {t("ngayFollowUp")}
        </label>
        <DmyDatePicker
          id={ids.date}
          value={value.followUpDate}
          onChange={(followUpDate) => onChange({ ...value, followUpDate })}
          disabled={disabled}
          placeholder={t("chonNgay")}
          clearLabel={t("xoaNgay")}
        />
      </div>
      <div className={cn("min-w-0", !compact && "min-[560px]:col-span-2")}>
        <label htmlFor={ids.what} className={LABEL}>
          {t("choGi")}
        </label>
        <input
          id={ids.what}
          type="text"
          value={value.what}
          disabled={disabled}
          placeholder={t("choGiGoiY")}
          aria-invalid={errors.what || undefined}
          aria-describedby={errors.what ? ids.whatErr : undefined}
          onChange={(e) => onChange({ ...value, what: e.target.value })}
          className={cn(INPUT, errors.what && "border-red-400")}
        />
        <div className="mt-1 flex items-start justify-between gap-2 text-[12px]">
          {errors.what ? (
            <p id={ids.whatErr} role="alert" className="text-red-600">
              {t("choGiQuaDai", { max: WAITING_WHAT_MAX })}
            </p>
          ) : (
            <span />
          )}
          {whatLen > WAITING_WHAT_MAX - 40 && (
            <span className={cn("shrink-0 tabular-nums", errors.what ? "font-semibold text-red-600" : "text-slate-500")}>
              {t("demKyTu", { count: whatLen, max: WAITING_WHAT_MAX })}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
