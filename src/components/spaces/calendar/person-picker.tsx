"use client";

import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import type { CalendarPerson } from "@/lib/time-block-types";
import { personColor } from "./calendar-colors";
import { CalendarPopover } from "./calendar-popover";
import { useTranslations } from "next-intl";

// Chọn lịch của AI (chỉ 1 người) trên thanh công cụ: nút "Lịch của: [avatar] Tôi ▾" mở popup — tìm người (bỏ dấu),
// "Tôi (tên)" luôn đứng đầu rồi tới thành viên; bấm 1 người → xem lịch người đó và đóng popup.
// Bàn phím: ↓ từ ô tìm xuống danh sách, ↑ / ↓ giữa các dòng, Enter trong ô tìm = chọn người khớp đầu tiên.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";
const SECTION_TITLE = "px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500";

interface PersonPickerProps {
  me: CalendarPerson;
  /** Mọi người chọn được: tôi trước, rồi thành viên (đã sắp tên). */
  people: readonly CalendarPerson[];
  /** Id người đang xem lịch. */
  value: string;
  onChange: (userId: string) => void;
}

/** So khớp tên không phân biệt hoa thường / dấu tiếng Việt. */
function normalizeName(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

/** Ảnh đại diện (không có ảnh → chữ cái đầu, tô màu riêng của người — cùng màu khối không gắn công việc trên lịch của họ). */
function Avatar({ person }: { person: CalendarPerson }) {
  return (
    <span aria-hidden className="inline-flex shrink-0">
      <UserAvatar
        name={person.name}
        avatarUrl={person.avatarUrl}
        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${personColor(person.id).fill}`}
      />
    </span>
  );
}

function PersonOption({ person, label, selected, onPick }: { person: CalendarPerson; label: string; selected: boolean; onPick: () => void }) {
  return (
    <li>
      <button
        type="button"
        data-person-option={person.id}
        onClick={onPick}
        aria-current={selected ? "true" : undefined}
        className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none ${
          selected ? "font-semibold text-blue-800" : "text-slate-800"
        }`}
      >
        <Avatar person={person} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {selected && <Check size={15} strokeWidth={2.5} aria-hidden className="shrink-0 text-blue-700" />}
      </button>
    </li>
  );
}

/** Di chuyển focus giữa các dòng người bằng ↑ / ↓ (đầu danh sách ↑ → về ô tìm). */
function moveFocus(e: KeyboardEvent<HTMLElement>, root: HTMLElement | null) {
  if (!root || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  const options = Array.from(root.querySelectorAll<HTMLElement>("[data-person-option]"));
  if (options.length === 0) return;
  e.preventDefault();
  const index = options.indexOf(document.activeElement as HTMLElement);
  if (e.key === "ArrowDown") options[Math.min(index + 1, options.length - 1)].focus();
  else if (index <= 0) root.querySelector<HTMLInputElement>("input[type=search]")?.focus();
  else options[index - 1].focus();
}

function PeopleList({ me, people, value, onChange }: PersonPickerProps) {
  const t = useTranslations("components.spaces.calendar.personPicker");
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const needle = normalizeName(query);
  const matches = (person: CalendarPerson) => !needle || normalizeName(person.name).includes(needle);
  const others = people.filter((person) => person.id !== me.id);
  const shownOthers = others.filter(matches);
  const meLabel = t("toi", { name: me.name });
  const showMe = !needle || matches(me) || normalizeName(t("toi2")).includes(needle);
  const firstMatch = showMe ? me : shownOthers[0];

  return (
    <div ref={rootRef} onKeyDown={(e) => moveFocus(e, rootRef.current)} className="flex min-h-0 flex-1 flex-col">
      <div className="relative shrink-0 border-b border-slate-100 p-2">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !firstMatch) return;
            e.preventDefault();
            onChange(firstMatch.id);
          }}
          aria-label={t("timNguoi")}
          placeholder={t("timNguoi")}
          className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 hover:border-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-1.5">
        {showMe && (
          <ul className="pt-1.5">
            <PersonOption person={me} label={meLabel} selected={value === me.id} onPick={() => onChange(me.id)} />
          </ul>
        )}
        {shownOthers.length > 0 && (
          <div>
            <h3 className={SECTION_TITLE}>
              {t("thanhVien")} <span className="tabular-nums">({others.length})</span>
            </h3>
            <ul>
              {shownOthers.map((person) => (
                <PersonOption
                  key={person.id}
                  person={person}
                  label={person.name}
                  selected={value === person.id}
                  onPick={() => onChange(person.id)}
                />
              ))}
            </ul>
          </div>
        )}
        {!showMe && shownOthers.length === 0 && <p className="px-3 py-4 text-center text-[12px] text-slate-500">{t("khongTimThayNguoiNao")}</p>}
      </div>
    </div>
  );
}

export function PersonPicker({ me, people, value, onChange }: PersonPickerProps) {
  const t = useTranslations("components.spaces.calendar.personPicker");
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const current = people.find((person) => person.id === value) ?? me;
  const isMe = current.id === me.id;
  const name = isMe ? t("toi2") : current.name;
  // Khung hẹp: chỉ tên gọi (từ cuối của tên tiếng Việt) → chừa chỗ cho chip sprint.
  const shortName = isMe ? t("toi2") : (current.name.trim().split(/\s+/).pop() ?? current.name);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("lichCua", { name })}
        title={isMe ? t("dangXemLichCuaToi") : t("dangXemLichCua", { name: current.name })}
        className={`inline-flex h-9 min-w-0 items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-[13px] transition-colors @max-[40rem]:gap-1 @max-[40rem]:pr-2 ${FOCUS_RING} focus-visible:ring-offset-1 ${
          open || !isMe ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        }`}
      >
        <Avatar person={current} />
        <span aria-hidden className="-mr-0.5 font-medium @max-3xl:hidden">
          {t("lichCua2")}
        </span>
        <span aria-hidden className="min-w-0 max-w-[10rem] truncate font-semibold @max-[40rem]:hidden">
          {name}
        </span>
        <span aria-hidden className="min-w-0 max-w-[5rem] truncate font-semibold @min-[40rem]:hidden">
          {shortName}
        </span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 opacity-70 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <CalendarPopover anchorRef={buttonRef} label={t("chonLichCua")} initialFocus="input[type=search]" onClose={close} className="w-[280px] max-w-[calc(100vw-16px)]">
          <PeopleList
            me={me}
            people={people}
            value={current.id}
            onChange={(id) => {
              onChange(id);
              close();
            }}
          />
        </CalendarPopover>
      )}
    </>
  );
}
