"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { OptionAvatar } from "@/components/ui/person-option";
import { CalendarPopover } from "@/components/spaces/calendar/calendar-popover";
import type { CalendarPerson } from "@/lib/time-block-types";
import { useTranslations } from "next-intl";

// Chọn "Tuần của" ai — người xem được lịch (context.viewable: tôi + người cùng space; Admin: mọi người).
// Tìm không dấu; ↑ / ↓ giữa các dòng; Enter trong ô tìm = người khớp đầu tiên.

interface WeekPersonPickerProps {
  me: CalendarPerson;
  people: readonly CalendarPerson[];
  value: string;
  onChange: (id: string) => void;
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

function moveFocus(e: KeyboardEvent<HTMLElement>, root: HTMLElement | null) {
  if (!root || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
  const options = Array.from(root.querySelectorAll<HTMLElement>("[data-week-person]"));
  if (options.length === 0) return;
  e.preventDefault();
  const index = options.indexOf(document.activeElement as HTMLElement);
  if (e.key === "ArrowDown") options[Math.min(index + 1, options.length - 1)].focus();
  else if (index <= 0) root.querySelector<HTMLInputElement>("input[type=search]")?.focus();
  else options[index - 1].focus();
}

export function WeekPersonPicker({ me, people, value, onChange }: WeekPersonPickerProps) {
  const t = useTranslations("components.calendar.workWeek.weekPersonPicker");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = people.find((p) => p.id === value) ?? me;
  const isMe = current.id === me.id;
  const ordered = [me, ...people.filter((p) => p.id !== me.id)];
  const needle = normalize(query);
  const shown = needle ? ordered.filter((p) => normalize(p.name).includes(needle) || (p.id === me.id && "toi".includes(needle))) : ordered;

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setQuery("");
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("tuanCua", { value: isMe ? t("toi") : current.name })}
        className={`inline-flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full border pl-1.5 pr-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 ${
          open || !isMe ? "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        }`}
      >
        <OptionAvatar name={current.name} avatarUrl={current.avatarUrl} className="h-6 w-6 text-[10px]" />
        <span aria-hidden className="hidden font-medium sm:inline">
          {t("tuanCua2")}
        </span>
        <span aria-hidden className="min-w-0 max-w-[11rem] truncate font-semibold">
          {isMe ? t("toi") : current.name}
        </span>
        <ChevronDown size={14} aria-hidden className={`shrink-0 opacity-70 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <CalendarPopover
          anchorRef={buttonRef}
          label={t("chonTuanCua")}
          initialFocus="input[type=search]"
          onClose={() => setOpen(false)}
          className="w-[280px] max-w-[calc(100vw-16px)]"
        >
          <div ref={listRef} onKeyDown={(e) => moveFocus(e, listRef.current)} className="flex min-h-0 flex-1 flex-col">
            <div className="relative shrink-0 border-b border-slate-100 p-2">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || shown.length === 0) return;
                  e.preventDefault();
                  pick(shown[0].id);
                }}
                aria-label={t("timNguoi")}
                placeholder={t("timNguoi")}
                className="h-8 w-full rounded-md border border-slate-300 bg-white pl-8 pr-2 text-[13px] text-slate-800 outline-none placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto py-1.5">
              {shown.map((p) => {
                const selected = p.id === current.id;
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      data-week-person={p.id}
                      onClick={() => pick(p.id)}
                      aria-current={selected ? "true" : undefined}
                      className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none ${
                        selected ? "font-semibold text-blue-800" : "text-slate-800"
                      }`}
                    >
                      <OptionAvatar name={p.name} avatarUrl={p.avatarUrl} className="h-6 w-6 text-[10px]" />
                      <span className="min-w-0 flex-1 truncate">{p.id === me.id ? t("toi2", { name: p.name }) : p.name}</span>
                      {selected && <Check size={15} strokeWidth={2.5} aria-hidden className="shrink-0 text-blue-700" />}
                    </button>
                  </li>
                );
              })}
              {shown.length === 0 && <li className="px-3 py-4 text-center text-[12px] text-slate-500">{t("khongTimThayNguoiNao")}</li>}
            </ul>
          </div>
        </CalendarPopover>
      )}
    </>
  );
}
