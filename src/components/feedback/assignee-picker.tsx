"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Portal } from "./portal";
import { AgentGroupHeader } from "@/components/ui/person-option";
import { agentsLast, isFirstAgent } from "@/lib/people-options";
import { useTranslations } from "next-intl";

// isAgent = bot AI (ô người làm việc con của Epic) → xếp cuối dưới tiêu đề "Agent"; danh sách không có bot hiện như cũ.
type User = { id: string; name: string | null; locked?: boolean; avatarUrl?: string | null; isAgent?: boolean };

/** So khớp không phân biệt hoa thường / dấu tiếng Việt. */
function normalize(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();
}

function Initial({ name, avatarUrl }: { name: string | null; avatarUrl?: string | null }) {
  return (
    <UserAvatar
      name={name}
      avatarUrl={avatarUrl}
      initials={(name ?? "?").trim().charAt(0).toUpperCase()}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600"
    />
  );
}

interface Props {
  value: string | null;
  users: User[];
  disabled?: boolean;
  onChange: (id: string | null) => void;
  /** Nhãn khi chưa giao (mặc định: chữ "Chưa giao" theo ngôn ngữ người dùng). */
  unassignedLabel?: string;
  /** Thay class của nút mở (vd ô nhỏ trong danh sách việc con). */
  buttonClassName?: string;
  "aria-label"?: string;
}

export function AssigneePicker({ value, users, disabled, onChange, unassignedLabel: unassignedLabelProp, buttonClassName, "aria-label": ariaLabel }: Props) {
  const tr = useTranslations("components.feedback.assigneePicker");
  const unassignedLabel = unassignedLabelProp ?? tr("unassigned");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const current = users.find((u) => u.id === value) ?? null;

  const needle = normalize(query);
  const shown = agentsLast(needle ? users.filter((u) => normalize(u.name ?? "").includes(needle)) : users);

  function toggle() {
    if (disabled) return;
    if (open) return setOpen(false);
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    // fixed để thoát overflow của bảng; lật lên trên nếu sát đáy màn hình.
    const height = 320;
    // Lật lên: neo theo ĐÁY (sát trên nút) → danh sách ngắn (đang tìm) vẫn nằm cạnh nút, không trôi lên đầu màn hình.
    const flip = r.bottom + height > window.innerHeight && r.top > height / 2;
    const v = flip ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 };
    setPos({ ...v, left: Math.min(r.left, window.innerWidth - 268), width: Math.max(r.width, 260) });
    setQuery("");
    setOpen(true);
  }

  function pick(id: string | null) {
    setOpen(false);
    if (id !== value) onChange(id);
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onScroll = (e: Event) => !popRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={current?.name ?? unassignedLabel}
        className={buttonClassName ?? "flex w-full min-w-[150px] items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5 text-left text-[13px] text-slate-700 hover:border-slate-300 focus:border-blue-400 focus:outline-none disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-60"}
      >
        {current ? <Initial name={current.name} avatarUrl={current.avatarUrl} /> : null}
        <span className={`min-w-0 flex-1 truncate ${current ? "" : "text-slate-400"}`}>{current?.name ?? unassignedLabel}</span>
        <ChevronDown size={14} aria-hidden className="shrink-0 text-slate-400" />
      </button>

      {open && pos && (
        <Portal>
        <div
          ref={popRef}
          style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: Math.min(320, pos.top !== undefined ? window.innerHeight - pos.top - 8 : window.innerHeight - (pos.bottom ?? 0) - 8) }}
          className="fixed z-[60] flex max-h-[320px] flex-col rounded-lg border border-slate-200 bg-white shadow-xl"
        >
          <div className="relative border-b border-slate-100 p-2">
            <Search size={14} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) {
                  e.preventDefault();
                  pick(shown[0].id);
                }
              }}
              placeholder={tr("searchPeople")}
              aria-label={tr("searchPeople")}
              className="h-8 w-full rounded-md border border-slate-300 pl-8 pr-2 text-[13px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
          <ul role="listbox" className="min-h-0 flex-1 overflow-y-auto py-1">
            {!needle && (
              <li>
                <button
                  type="button"
                  onClick={() => pick(null)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-slate-500 hover:bg-slate-100"
                >
                  <span className="h-5 w-5 shrink-0 rounded-full border border-dashed border-slate-300" />
                  <span className="flex-1">{unassignedLabel}</span>
                  {!value && <Check size={14} className="text-blue-600" />}
                </button>
              </li>
            )}
            {shown.map((u, i) => (
              <Fragment key={u.id}>
                {/* Có vạch ngăn khi phía trên còn dòng (người thật / "Chưa giao" lúc không tìm). */}
                {isFirstAgent(shown, i) && <AgentGroupHeader as="li" divided={i > 0 || !needle} />}
                <li>
                  <button
                    type="button"
                    onClick={() => pick(u.id)}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-slate-100 ${u.id === value ? "font-semibold text-blue-800" : "text-slate-800"}`}
                  >
                    <Initial name={u.name} avatarUrl={u.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate">{u.name}</span>
                    {u.locked && <span className="shrink-0 text-[11px] text-slate-400">{tr("locked")}</span>}
                    {u.id === value && <Check size={14} className="shrink-0 text-blue-600" />}
                  </button>
                </li>
              </Fragment>
            ))}
            {shown.length === 0 && <li className="px-3 py-4 text-center text-[12px] text-slate-400">{tr("noPeopleFound")}</li>}
          </ul>
        </div>
        </Portal>
      )}
    </>
  );
}
