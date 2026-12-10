"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import type { FeedbackItem } from "@/actions/feedback";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Popover } from "./popover";
import { NONE, normalize } from "./feedback-view";
import { useTranslations } from "next-intl";

const COLORS = ["bg-blue-600", "bg-emerald-600", "bg-violet-600", "bg-amber-600", "bg-rose-600", "bg-cyan-600", "bg-indigo-600", "bg-orange-600"];
const MAX_SHOWN = 5;

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

function initials(name: string | null) {
  const parts = (name ?? "?").trim().split(/\s+/);
  const first = parts[0]?.charAt(0) ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";
  return (first + last).toUpperCase();
}

export function PersonAvatar({ id, name, avatarUrl, size = 32 }: { id: string; name: string | null; avatarUrl?: string | null; size?: number }) {
  return (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      initials={initials(name)}
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${colorFor(id)}`}
    />
  );
}

interface Props {
  items: FeedbackItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
}

/** Dãy avatar người được giao (kiểu Jira): bấm để lọc, "+N" mở danh sách có tìm kiếm. */
export function AssigneeAvatars({ items, selected, onChange }: Props) {
  const t = useTranslations("components.feedback.assigneeAvatars");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const moreRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  // Người có nhiều feedback nhất lên trước.
  const people = useMemo(() => {
    const map = new Map<string, { id: string; name: string | null; avatarUrl?: string | null; count: number }>();
    for (const it of items) {
      if (!it.assignee) continue;
      const p = map.get(it.assignee.id) ?? { ...it.assignee, count: 0 };
      p.count += 1;
      map.set(p.id, p);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || normalize(a.name ?? "").localeCompare(normalize(b.name ?? "")));
  }, [items]);
  const unassigned = items.filter((i) => !i.assignee).length;

  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  const needle = normalize(query);
  const listed = needle ? people.filter((p) => normalize(p.name ?? "").includes(needle)) : people;
  const shown = people.slice(0, MAX_SHOWN);
  const hiddenSelected = people.slice(MAX_SHOWN).filter((p) => selected.includes(p.id)).length;

  if (people.length === 0 && unassigned === 0) return null;

  return (
    <div className="flex items-center">
      <div className="flex items-center -space-x-1.5">
        {shown.map((p) => {
          const on = selected.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => toggle(p.id)}
              title={t("feedback", { name: p.name ?? "", count: p.count })}
              aria-pressed={on}
              className={`relative rounded-full ring-2 transition-transform hover:z-10 hover:-translate-y-0.5 ${on ? "z-10 ring-blue-500" : "ring-white"}`}
            >
              <PersonAvatar id={p.id} name={p.name} avatarUrl={p.avatarUrl} />
            </button>
          );
        })}
        <button
          ref={moreRef}
          type="button"
          onClick={() => {
            setQuery("");
            setOpen((v) => !v);
          }}
          title={t("tatCaNguoiDuocGiao")}
          className={`relative flex h-8 min-w-[32px] items-center justify-center rounded-full bg-slate-100 px-1.5 text-[12px] font-semibold ring-2 hover:bg-slate-200 ${
            hiddenSelected || open ? "text-blue-700 ring-blue-500" : "text-slate-600 ring-white"
          }`}
        >
          {people.length > MAX_SHOWN ? `+${people.length - MAX_SHOWN}` : "···"}
        </button>
      </div>

      {open && (
        <Popover anchorRef={moreRef} onClose={close} width={300} maxHeight={420} align="right">
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="text-[14px] font-semibold text-slate-900">{t("assignees", { length: people.length })}</span>
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="text-[12px] font-medium text-blue-600 hover:underline">
                {t("clear")}
              </button>
            )}
          </div>
          <div className="relative px-3 py-2">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && listed[0]) {
                  e.preventDefault();
                  toggle(listed[0].id);
                }
              }}
              placeholder={t("searchPeople")}
              aria-label={t("searchAssignees")}
              className="h-8 w-full rounded-md border border-slate-300 pl-8 pr-2 text-[13px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto pb-2">
            {!needle && unassigned > 0 && (
              <PersonRow
                label={t("unassigned")}
                count={unassigned}
                checked={selected.includes(NONE)}
                avatar={<span className="h-7 w-7 shrink-0 rounded-full border border-dashed border-slate-300" />}
                onClick={() => toggle(NONE)}
              />
            )}
            {listed.map((p) => (
              <PersonRow
                key={p.id}
                label={p.name ?? "?"}
                count={p.count}
                checked={selected.includes(p.id)}
                avatar={<PersonAvatar id={p.id} name={p.name} avatarUrl={p.avatarUrl} size={28} />}
                onClick={() => toggle(p.id)}
              />
            ))}
            {listed.length === 0 && needle && <li className="px-4 py-4 text-center text-[12px] text-slate-400">{t("noPeopleFound")}</li>}
          </ul>
        </Popover>
      )}
    </div>
  );
}

function PersonRow({ label, count, checked, avatar, onClick }: { label: string; count: number; checked: boolean; avatar: React.ReactNode; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className={`flex w-full items-center gap-3 px-4 py-2 text-left text-[14px] hover:bg-slate-50 ${checked ? "bg-blue-50/60" : ""}`}>
        {avatar}
        <span className={`min-w-0 flex-1 truncate ${checked ? "font-semibold text-blue-800" : "text-slate-800"}`}>{label}</span>
        <span className="shrink-0 text-[12px] text-slate-400">{count}</span>
        <span className="flex w-4 shrink-0 justify-center">{checked && <Check size={15} className="text-blue-600" />}</span>
      </button>
    </li>
  );
}
