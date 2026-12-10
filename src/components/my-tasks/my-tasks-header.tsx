"use client";

import type { KeyboardEvent } from "react";
import { AlarmClock, CalendarCheck2, ClipboardCheck } from "lucide-react";
import { dayOfWeek, formatDayMonth, type Ymd, weekdayLong } from "@/lib/calendar-time";
import { type MyWorkScope } from "@/lib/my-work-types";
import { MY_WORK_CARDS, type MyWorkCard, type MyWorkCardCounts } from "./my-work-cards-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// Đầu tab "My Tasks" (Calendar ?view=tasks, OGS-56): ngày hôm nay (giờ VN) + chọn phạm vi xem (chỉ hiện khi tài khoản có hơn 1 phạm
// vi — Trưởng phòng: Team, admin: Toàn công ty) + 3 thẻ đếm Hôm nay / Quá hạn / Chờ tôi duyệt. Bấm thẻ = lọc danh sách, bấm lại = bỏ lọc.

interface ScopeToggleProps {
  scopes: readonly MyWorkScope[];
  value: MyWorkScope;
  disabled: boolean;
  onChange: (value: MyWorkScope) => void;
}

/** Nhóm nút chọn 1 (radiogroup): ←/→ đổi lựa chọn, chỉ nút đang chọn nhận Tab. */
function ScopeToggle({ scopes, value, disabled, onChange }: ScopeToggleProps) {
  const tlMyWorkScope = useTranslations("common.myWorkScope");
  const t = useTranslations("components.myTasks.myTasksHeader");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const group = e.currentTarget;
    const index = scopes.indexOf(value);
    const next = scopes[(index + (e.key === "ArrowRight" ? 1 : -1) + scopes.length) % scopes.length];
    onChange(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus());
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("phamViXem")}
      onKeyDown={onKeyDown}
      className="inline-flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
    >
      {scopes.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-value={option}
            disabled={disabled && !selected}
            onClick={() => !selected && onChange(option)}
            className={`inline-flex h-8 items-center rounded-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60 ${
              selected ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            {tlMyWorkScope(option)}
          </button>
        );
      })}
    </div>
  );
}

const CARD_META = (t: Translate): Record<MyWorkCard, { icon: typeof AlarmClock; tone: string; active: string; hint: (n: number) => string }> => ({
  today: {
    icon: CalendarCheck2,
    tone: "text-amber-700",
    active: "border-amber-400 bg-amber-50 ring-2 ring-amber-200",
    hint: (n) => (n > 0 ? t("hanTrongHomNay") : t("khongCoViecHanHom")),
  },
  overdue: {
    icon: AlarmClock,
    tone: "text-red-600",
    active: "border-red-400 bg-red-50 ring-2 ring-red-200",
    hint: (n) => (n > 0 ? t("canXuLyTruoc") : t("khongCoViecTre")),
  },
  waiting: {
    icon: ClipboardCheck,
    tone: "text-blue-700",
    active: "border-blue-400 bg-blue-50 ring-2 ring-blue-200",
    hint: (n) => (n > 0 ? t("banLaNguoiDuyetXu") : t("khongCoViecChoBan")),
  },
});

/** Trạng thái danh sách: đang tải → khung chờ; lỗi → "—". */
export type MyTasksLoad = "ready" | "loading" | "error";

function CountCard({ card, label, count, active, load, onToggle }: {
  card: MyWorkCard;
  label: string;
  count: number;
  active: boolean;
  load: MyTasksLoad;
  onToggle: (card: MyWorkCard) => void;
}) {
  const t = useTranslations("components.myTasks.myTasksHeader");
  const meta = CARD_META(t)[card];
  const Icon = meta.icon;
  return (
    <button
      type="button"
      aria-pressed={active}
      data-my-card={card}
      onClick={() => onToggle(card)}
      title={active ? t("bamLaiDeBoLoc") : t("chiXemViec", { value: label.toLowerCase() })}
      className={`flex min-w-0 flex-col rounded-xl border px-4 py-3 text-left shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 sm:px-5 ${
        active ? meta.active : "border-slate-200/70 bg-white hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <Icon size={13} aria-hidden className={meta.tone} />
        <span className="truncate">{label}</span>
      </span>
      <span className={`mt-1 text-[22px] font-semibold leading-tight tabular-nums ${count > 0 ? meta.tone : "text-slate-900"}`}>
        {load === "loading" ? (
          <>
            <span className="inline-block h-6 w-8 animate-pulse rounded bg-slate-100 align-middle" aria-hidden />
            <span className="sr-only">{t("dangTai")}</span>
          </>
        ) : load === "error" ? (
          <>
            <span aria-hidden>—</span>
            <span className="sr-only">{t("chuaTaiDuoc")}</span>
          </>
        ) : (
          count
        )}
      </span>
      <span className="mt-0.5 truncate text-[12px] text-slate-500">{load === "ready" ? meta.hint(count) : "\u00a0"}</span>
    </button>
  );
}

interface HeaderProps {
  today: Ymd;
  scopes: readonly MyWorkScope[];
  scope: MyWorkScope;
  onScopeChange: (scope: MyWorkScope) => void;
  counts: MyWorkCardCounts;
  card: MyWorkCard | null;
  onCardToggle: (card: MyWorkCard) => void;
  load: MyTasksLoad;
}

export function MyTasksHeader({ today, scopes, scope, onScopeChange, counts, card, onCardToggle, load }: HeaderProps) {
  const locale = useAppLocale();
  const tMyWorkCardsModel = useTranslations("components.myTasks.myWorkCardsModel");
  const t = useTranslations("components.myTasks.myTasksHeader");
  return (
    <header className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {weekdayLong(dayOfWeek(today), locale)}, {formatDayMonth(today, locale)}
          {load === "ready" && counts.total > 0 && (
            <span className="ml-2 normal-case tracking-normal text-slate-500">{t("viecCanChuY", { total: counts.total })}</span>
          )}
        </p>
        {scopes.length > 1 && <ScopeToggle scopes={scopes} value={scope} disabled={load === "loading"} onChange={onScopeChange} />}
      </div>
      <div role="group" aria-label={t("locNhanhTheoNhomViec")} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3 sm:gap-3">
        {MY_WORK_CARDS(tMyWorkCardsModel).map((meta) => (
          <CountCard
            key={meta.id}
            card={meta.id}
            label={meta.label}
            count={counts[meta.id]}
            active={card === meta.id}
            load={load}
            onToggle={onCardToggle}
          />
        ))}
      </div>
    </header>
  );
}
