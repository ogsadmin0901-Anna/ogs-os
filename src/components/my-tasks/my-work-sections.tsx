"use client";

import type { KeyboardEvent } from "react";
import Link from "next/link";
import { Bot, CalendarDays, ChevronRight, ListChecks } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { vnParts } from "@/lib/vn-time";
import type { MyWorkAiEntry, MyWorkAiGroup } from "@/lib/my-work-types";
import { workPageTabHref, workPageTabs, type MyWorkSection, type WorkPageTab } from "@/lib/my-work-sections-model";
import type { Translate } from "@/i18n/translate";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";

// Tab của "Việc của tôi" (OGS-151; OGS-187 bỏ tab Deal): Việc của tôi · AI cần tôi xử lý (chỉ CEO / Admin hệ thống). Thanh tab ngang dùng
// chung máy tính + điện thoại; danh sách việc AI (bấm = mở việc như trang "Chờ tôi"). Mỗi dòng có biểu tượng loại (Việc / AI —
// MyWorkKindIcon). Dữ liệu: src/lib/my-work.ts (ai).
// OGS-294: thêm tab "Lịch" cuối thanh (Lịch gộp vào Công việc) — là link sang /calendar (màn W14). Thanh dùng ở cả trang Việc của tôi
// (Việc ↔ AI đổi tại chỗ qua onChange) lẫn tab Lịch (không có onChange → mọi tab là link). Điện thoại (≤ 900px): ẩn tab AI — đã có chip
// "AI cần tôi" ở Việc của tôi (OGS-278) — còn Việc của tôi · Lịch.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export type MyWorkKind = "task" | "ai";

const KIND_META = (t: Translate): Record<MyWorkKind, { icon: typeof Bot; tone: string; label: string }> => ({
  task: { icon: ListChecks, tone: "bg-blue-50 text-blue-700", label: t("kindTask") },
  ai: { icon: Bot, tone: "bg-violet-100 text-violet-700", label: t("kindAi") },
});

/** Biểu tượng loại của 1 dòng: Việc / AI. */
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

const SECTION_KIND: Record<MyWorkSection, MyWorkKind> = { tasks: "task", ai: "ai" };

/** Biểu tượng tab Lịch (cùng cỡ biểu tượng loại của tab Việc / AI). */
function CalendarTabIcon() {
  return (
    <span aria-hidden className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-700">
      <CalendarDays size={14} />
    </span>
  );
}

/**
 * Thanh tab ngang (role=tablist) của trang Công việc: Việc của tôi · AI cần tôi xử lý (nếu có) · Lịch. ←/→ chuyển tab (tab đổi tại chỗ
 * thì chọn luôn, tab là link thì chỉ đưa focus — Enter để mở), chỉ tab đang chọn nhận Tab. `value` null = không tab nào sáng (màn cũ chỉ
 * mở bằng link). Điện thoại: cuộn ngang khi chật.
 */
export function MyWorkSectionTabs({
  sections,
  value,
  onChange,
  className,
}: {
  sections: readonly MyWorkSection[];
  value: WorkPageTab | null;
  /** Có → Việc của tôi / AI đổi tại chỗ; không có → mọi tab là link. Lịch luôn là link. */
  onChange?: (section: MyWorkSection) => void;
  className?: string;
}) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const tabs = workPageTabs(sections.includes("ai"));
  const inPlace = (tab: WorkPageTab): tab is MyWorkSection => tab !== "calendar" && onChange !== undefined;
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const group = e.currentTarget;
    // Chỉ tab đang hiện (tab AI ẩn trên điện thoại).
    const shown = tabs.filter((tab) => group.querySelector<HTMLElement>(`[data-my-work-section="${tab}"]`)?.offsetParent !== null);
    const focused = (document.activeElement as HTMLElement | null)?.dataset.myWorkSection as WorkPageTab | undefined;
    const from = shown.indexOf(focused ?? value ?? shown[0]);
    const next = shown[(Math.max(from, 0) + (e.key === "ArrowRight" ? 1 : -1) + shown.length) % shown.length];
    if (inPlace(next)) onChange?.(next);
    requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-my-work-section="${next}"]`)?.focus());
  };
  return (
    <ScrollTabsNav
      as="div"
      role="tablist"
      ariaLabel={t("nhomViec")}
      activeKey={value}
      onKeyDown={onKeyDown}
      className={cn(OS_TAB_BAR_CLASS, "md:inline-flex", className)}
    >
      {tabs.map((tab) => {
        const active = tab === value;
        const common = {
          role: "tab",
          "aria-selected": active,
          tabIndex: active || (value === null && tab === tabs[0]) ? 0 : -1,
          "data-my-work-section": tab,
          className: cn(osTabClass(active), "min-h-11 md:min-h-10", tab === "ai" && "max-[900px]:hidden"),
        } as const;
        const label = (
          <>
            {tab === "calendar" ? <CalendarTabIcon /> : <MyWorkKindIcon kind={SECTION_KIND[tab]} className="h-5 w-5" />}
            {t(tab)}
          </>
        );
        if (inPlace(tab)) {
          return (
            <button key={tab} type="button" {...common} onClick={() => !active && onChange?.(tab)}>
              {label}
            </button>
          );
        }
        return (
          <Link key={tab} href={workPageTabHref(tab)} {...common}>
            {label}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}

type Load = "ready" | "loading" | "error";

/** Trạng thái tải / lỗi của danh sách — null = đã tải xong. */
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
const LIST = "divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-none";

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
