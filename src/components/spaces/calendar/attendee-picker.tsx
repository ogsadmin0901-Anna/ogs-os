"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { Search, X } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { CalendarPerson } from "@/lib/time-block-types";
import { CALENDAR_ATTENDEES_MAX } from "@/lib/validations/time-block";
import { personColor } from "./calendar-colors";
import { INPUT_CLASS } from "./calendar-modal";
import { useTranslations } from "next-intl";

// Người tham gia sự kiện (QMSDEV-13): chip người đã mời + ô tìm (bỏ dấu). Danh sách gợi ý nằm TRONG luồng form
// (không nổi) → không bị khung popup cắt. Enter = mời người khớp đầu tiên; Backspace ở ô trống = bỏ người cuối.

const SUGGESTION_LIMIT = 8;

interface AttendeePickerProps {
  inputId: string;
  /** Mọi người mời được (đã sắp tên). */
  people: readonly CalendarPerson[];
  /** Chủ sự kiện — không tự mời mình. */
  ownerId: string;
  value: CalendarPerson[];
  onChange: (value: CalendarPerson[]) => void;
}

function normalizeName(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

/** Ảnh đại diện (không có ảnh → chữ cái đầu tô màu riêng của người) — trang trí, tên truy cập vẫn là tên người. */
function Avatar({ person, size = "h-5 w-5 text-[9px]" }: { person: CalendarPerson; size?: string }) {
  return (
    <span aria-hidden className="inline-flex shrink-0">
      <UserAvatar
        name={person.name}
        avatarUrl={person.avatarUrl}
        className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold ${size} ${personColor(person.id).fill}`}
      />
    </span>
  );
}

export function AttendeePicker({ inputId, people, ownerId, value, onChange }: AttendeePickerProps) {
  const t = useTranslations("components.spaces.calendar.attendeePicker");
  const listId = useId();
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const chosen = new Set(value.map((person) => person.id));
  const peopleById = new Map(people.map((person) => [person.id, person]));
  const needle = normalizeName(query);
  const suggestions = people
    .filter((person) => person.id !== ownerId && !chosen.has(person.id))
    .filter((person) => !needle || normalizeName(person.name).includes(needle))
    .slice(0, SUGGESTION_LIMIT);
  const full = value.length >= CALENDAR_ATTENDEES_MAX;
  const showList = focused && !full && (needle.length > 0 || value.length === 0);

  const add = (person: CalendarPerson) => {
    if (full) return;
    onChange([...value, person]);
    setQuery("");
  };
  const remove = (id: string) => onChange(value.filter((person) => person.id !== id));
  // "Mời tất cả" (owner 2026-10-27): thêm mọi người mời được còn thiếu, tới giới hạn CALENDAR_ATTENDEES_MAX.
  const invitable = people.filter((person) => person.id !== ownerId && !chosen.has(person.id));
  const addAll = () => onChange([...value, ...invitable].slice(0, CALENDAR_ATTENDEES_MAX));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      // Không gửi form khi đang chọn người.
      e.preventDefault();
      if (suggestions[0]) add(suggestions[0]);
    } else if (e.key === "Backspace" && !query && value.length > 0) {
      remove(value[value.length - 1].id);
    } else if (e.key === "Escape" && query) {
      e.stopPropagation();
      setQuery("");
    }
  };

  return (
    <div className="space-y-2">
      {(invitable.length > 0 && !full) || value.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {invitable.length > 0 && !full && (
            <button
              type="button"
              onClick={addAll}
              title={
                value.length + invitable.length > CALENDAR_ATTENDEES_MAX
                  ? t("toiDaNguoiChiMoi", { CALENDAR_ATTENDEES_MAX, value: CALENDAR_ATTENDEES_MAX - value.length })
                  : undefined
              }
              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-medium text-blue-700 transition-colors hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              {t("moiTatCa", { value: Math.min(invitable.length, CALENDAR_ATTENDEES_MAX - value.length) })}
            </button>
          )}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="rounded-md px-2 py-1 font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              {t("boHet")}
            </button>
          )}
          {value.length > 0 && <span className="text-slate-500">{t("daMoiNguoi", { length: value.length })}</span>}
        </div>
      ) : null}
      {value.length > 0 && (
        <ul aria-label={t("nguoiThamGiaDaMoi")} className="flex flex-wrap gap-1.5">
          {value.map((person) => (
            <li key={person.id} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-0.5 pl-0.5 pr-1 text-[12px] text-slate-800">
              {/* Người mời từ sự kiện đã lưu không kèm ảnh → lấy ảnh theo danh sách người mời được. */}
              <Avatar person={person.avatarUrl ? person : (peopleById.get(person.id) ?? person)} />
              <span className="truncate">{person.name}</span>
              <button
                type="button"
                onClick={() => remove(person.id)}
                aria-label={t("boKhoiNguoiThamGia", { name: person.name })}
                className="rounded-full p-0.5 text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={query}
          disabled={full}
          placeholder={full ? t("daDuNguoi", { CALENDAR_ATTENDEES_MAX }) : t("themNguoiThamGia")}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
          className={`${INPUT_CLASS} pl-8`}
        />
      </div>
      {showList && (
        <ul id={listId} role="listbox" aria-label={t("goiYNguoiThamGia")} className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-sm">
          {suggestions.length === 0 ? (
            <li className="px-3 py-2 text-[12px] text-slate-500">{t("khongTimThayNguoiNao")}</li>
          ) : (
            suggestions.map((person) => (
              <li
                key={person.id}
                role="option"
                aria-selected={false}
                // mousedown: chọn trước khi ô tìm mất focus (blur ẩn danh sách).
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(person);
                }}
                className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[13px] text-slate-800 hover:bg-slate-100"
              >
                <Avatar person={person} size="h-6 w-6 text-[10px]" />
                <span className="truncate">{person.name}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
