"use client";

import type { KeyboardEvent } from "react";
import Link from "next/link";
import { Bot, ChevronRight, Handshake, ListChecks } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { formatDayMonth } from "@/lib/calendar-time";
import { formatNumber } from "@/lib/locale-format";
import { vnParts } from "@/lib/vn-time";
import type { MyWorkAiEntry, MyWorkAiGroup, MyWorkDealEntry } from "@/lib/my-work-types";
import type { MyWorkSection } from "@/lib/my-work-sections-model";
import type { Translate } from "@/i18n/translate";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";

// "Việc của tôi" tách 3 tab (OGS-151): Việc của tôi · Deal tôi phụ trách · AI cần tôi xử lý (chỉ Admin hệ thống). Thanh tab ngang dùng
// chung máy tính + điện thoại; danh sách Deal (bấm = mở Deal ở hồ sơ khách) và danh sách việc AI (bấm = mở việc như trang "Chờ tôi").
// Mỗi dòng có biểu tượng loại (Việc / Deal / AI — MyWorkKindIcon). Dữ liệu: src/lib/my-work.ts (deals, ai).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export type MyWorkKind = "task" | "deal" | "ai";

const KIND_META = (t: Translate): Record<MyWorkKind, { icon: typeof Bot; tone: string; label: string }> => ({
  task: { icon: ListChecks, tone: "bg-blue-50 text-blue-700", label: t("kindTask") },
  deal: { icon: Handshake, tone: "bg-emerald-50 text-emerald-700", label: t("kindDeal") },
  ai: { icon: Bot, tone: "bg-violet-100 text-violet-700", label: t("kindAi") },
});

/** Biểu tượng loại của 1 dòng: Việc / Deal / AI. */
export function MyWorkKindIcon({ kind, className }: { kind: MyWorkKind; className?: string }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const meta = KIND_META(t)[kind];
  const Icon = meta.icon;
  return (
    <span
      role="img"
      aria-label={meta.label}
      title={meta.label}
      data-my-work-kind={kind}
      className={cn("inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md", meta.tone, className)}
    >
      <Icon size={14} aria-hidden />
    </span>
  );
}

const SECTION_KIND: Record<MyWorkSection, MyWorkKind> = { tasks: "task", deals: "deal", ai: "ai" };

/** Thanh tab ngang (role=tablist): ←/→ đổi tab, chỉ tab đang chọn nhận Tab. Điện thoại: cuộn ngang khi chật. */
export function MyWorkSectionTabs({
  sections,
  value,
  onChange,
  className,
}: {
  sections: readonly MyWorkSection[];
  value: MyWorkSection;
  onChange: (section: MyWorkSection) => void;
  className?: string;
}) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const group = e.currentTarget;
    const index = sections.indexOf(value);
    const next = sections[(index + (e.key === "ArrowRight" ? 1 : -1) + sections.length) % sections.length];
    onChange(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-my-work-section="${next}"]`)?.focus());
  };
  return (
    <div
      role="tablist"
      aria-label={t("nhomViec")}
      onKeyDown={onKeyDown}
      className={cn("flex max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100 p-1 md:inline-flex", className)}
    >
      {sections.map((section) => {
        const active = section === value;
        return (
          <button
            key={section}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-my-work-section={section}
            onClick={() => !active && onChange(section)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold transition-colors md:h-9",
              FOCUS_RING,
              active ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            <MyWorkKindIcon kind={SECTION_KIND[section]} className="h-5 w-5" />
            {t(section)}
          </button>
        );
      })}
    </div>
  );
}

type Load = "ready" | "loading" | "error";

/** Trạng thái tải / lỗi chung của 2 danh sách — null = đã tải xong. */
function LoadState({ load, errorMessage, onRetry }: { load: Load; errorMessage: string | null; onRetry: () => void }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  if (load === "loading") return <ScreenLoading variant="list" rows={4} label={t("dangTai")} />;
  if (load === "error") return <ScreenError title={t("khongTaiDuoc")} message={errorMessage ?? undefined} onRetry={onRetry} />;
  return null;
}

const ROW_LINK = cn(
  "flex min-h-[56px] items-start gap-3 px-3.5 py-3 transition-colors hover:bg-slate-50 active:bg-slate-100 sm:px-4",
  FOCUS_RING,
);
const LIST = "divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]";

// ---------- Deal tôi phụ trách ----------

function DealRow({ deal }: { deal: MyWorkDealEntry }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const locale = useAppLocale();
  return (
    <li>
      <Link href={deal.href} className={ROW_LINK} data-my-deal={deal.id}>
        <MyWorkKindIcon kind="deal" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14px] font-semibold leading-snug text-slate-900">
            {deal.code && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{deal.code}</span>}
            {deal.title}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-600">
            <span>{deal.customer?.name ?? t("chuaCoKhach")}</span>
            <span aria-hidden className="text-slate-300">·</span>
            {deal.stage ? (
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: deal.stage.color }} />
                {deal.stage.name}
              </span>
            ) : (
              <span>{t("chuaCoStage")}</span>
            )}
            {deal.expectedCloseDate && (
              <>
                <span aria-hidden className="text-slate-300">·</span>
                <span>{t("duKienChot", { date: formatDayMonth(deal.expectedCloseDate, locale) })}</span>
              </>
            )}
            {deal.dealValue !== null && (
              <>
                <span aria-hidden className="text-slate-300">·</span>
                <span className="font-medium tabular-nums text-slate-800">
                  {formatNumber(deal.dealValue, locale, 0)} {deal.currency ?? "VND"}
                </span>
              </>
            )}
          </p>
          <p className="mt-0.5 text-[12px] text-slate-500">{deal.space.name}</p>
        </div>
        <ChevronRight size={16} aria-hidden className="mt-1 shrink-0 text-slate-400" />
      </Link>
    </li>
  );
}

export function MyDealsList({ deals, load, errorMessage, onRetry }: { deals: readonly MyWorkDealEntry[]; load: Load; errorMessage: string | null; onRetry: () => void }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  if (load !== "ready") return <LoadState load={load} errorMessage={errorMessage} onRetry={onRetry} />;
  if (deals.length === 0) return <ScreenEmpty icon={<Handshake size={22} aria-hidden />} title={t("dealsEmptyTitle")} hint={t("dealsEmptyHint")} />;
  return (
    <div className="space-y-2" data-my-deals>
      <p className="text-[12px] tabular-nums text-slate-500" aria-live="polite">{t("soDeal", { count: deals.length })}</p>
      <ul className={LIST} aria-label={t("deals")}>
        {deals.map((deal) => (
          <DealRow key={deal.id} deal={deal} />
        ))}
      </ul>
    </div>
  );
}

// ---------- AI cần tôi xử lý ----------

const GROUP_LABEL = (t: Translate): Record<MyWorkAiGroup, string> => ({
  codeReview: t("groupCodeReview"),
  humanStep: t("groupHumanStep"),
  needsHuman: t("groupNeedsHuman"),
  planProposal: t("groupPlanProposal"),
});

const GROUP_TONE: Record<MyWorkAiGroup, string> = {
  codeReview: "border-blue-200 bg-blue-50 text-blue-700",
  humanStep: "border-amber-200 bg-amber-50 text-amber-800",
  needsHuman: "border-red-200 bg-red-50 text-red-700",
  planProposal: "border-violet-200 bg-violet-50 text-violet-700",
};

const pad = (n: number) => String(n).padStart(2, "0");

function vnDateTime(iso: string): string {
  const p = vnParts(new Date(iso));
  return `${pad(p.day)}/${pad(p.month)} ${pad(p.hour)}:${pad(p.minute)}`;
}

function AiRow({ entry }: { entry: MyWorkAiEntry }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  return (
    <li>
      <Link href={entry.href} className={ROW_LINK} data-my-ai={entry.group}>
        <MyWorkKindIcon kind="ai" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn("rounded-full border px-1.5 text-[11px] font-semibold", GROUP_TONE[entry.group])}>{GROUP_LABEL(t)[entry.group]}</span>
            {entry.code && <span className="font-mono text-[12px] font-semibold text-slate-500">{entry.code}</span>}
            {entry.isSubtask && (
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">{t("viecCon")}</span>
            )}
          </p>
          <p className="mt-0.5 break-words text-[14px] font-semibold leading-snug text-slate-900">{entry.title}</p>
          <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-slate-500">
            <span>{entry.spaceName}</span>
            {entry.stepTitle && <span className="text-amber-800">{t("buoc", { step: entry.stepTitle })}</span>}
            {entry.count !== null && <span className="font-medium text-slate-700">{t("viecChoDuyet", { count: entry.count })}</span>}
            <span>{t("choTu", { time: vnDateTime(entry.since) })}</span>
          </p>
        </div>
        <ChevronRight size={16} aria-hidden className="mt-1 shrink-0 text-slate-400" />
      </Link>
    </li>
  );
}

export function MyAiList({ entries, load, errorMessage, onRetry }: { entries: readonly MyWorkAiEntry[]; load: Load; errorMessage: string | null; onRetry: () => void }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  if (load !== "ready") return <LoadState load={load} errorMessage={errorMessage} onRetry={onRetry} />;
  if (entries.length === 0) return <ScreenEmpty icon={<Bot size={22} aria-hidden />} title={t("aiEmptyTitle")} hint={t("aiEmptyHint")} />;
  return (
    <div className="space-y-2" data-my-ai-list>
      <p className="text-[12px] tabular-nums text-slate-500" aria-live="polite">{t("soViecAi", { count: entries.length })}</p>
      <ul className={LIST} aria-label={t("ai")}>
        {entries.map((entry) => (
          <AiRow key={entry.key} entry={entry} />
        ))}
      </ul>
    </div>
  );
}
