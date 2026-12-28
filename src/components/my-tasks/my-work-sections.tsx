"use client";

import { useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Bot, CalendarDays, ListChecks } from "lucide-react";
import { useTranslations } from "next-intl";
import { completeHumanStep, getHumanStep, returnHumanStep } from "@/actions/human-step";
import { Button, buttonVariants } from "@/components/ui/button";
import { INBOX_LIST_CLASS, InboxCard } from "@/components/approvals/inbox-card";
import { StepDialog } from "@/components/spaces/work-item-human-step";
import { cn } from "@/lib/utils";
import { vnParts } from "@/lib/vn-time";
import { toastActionError } from "@/lib/toast-helpers";
import type { HumanStepView } from "@/lib/agent/human-step-model";
import type { MyWorkAiEntry, MyWorkAiGroup } from "@/lib/my-work-types";
import { aiEntryHasStepActions, aiEntryTarget, workPageTabHref, workPageTabs, type MyWorkSection, type WorkPageTab } from "@/lib/my-work-sections-model";
import type { Translate } from "@/i18n/translate";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";

// Tab của "Việc của tôi" (OGS-151; OGS-187 bỏ tab Deal): Việc của tôi · AI cần tôi xử lý (chỉ CEO / Admin hệ thống). Thanh tab ngang dùng
// chung máy tính + điện thoại; danh sách việc AI (bấm = mở việc như trang "Chờ tôi"). Mỗi dòng có biểu tượng loại (Việc / AI —
// MyWorkKindIcon). Dữ liệu: src/lib/my-work.ts (ai).
// OGS-294: thêm tab "Lịch" cuối thanh (Lịch gộp vào Công việc) — là link sang /calendar (màn W14). Thanh dùng ở cả trang Việc của tôi
// (Việc ↔ AI đổi tại chỗ qua onChange) lẫn tab Lịch (không có onChange → mọi tab là link). Điện thoại (≤ 900px): ẩn tab AI — đã có chip
// "AI cần tôi" ở Việc của tôi (OGS-278) — còn Việc của tôi · Lịch. OGS-350: máy tính (> 900px) ẩn tab Lịch (link /calendar chuyển sang
// trang Công việc chế độ Lịch).
// OGS-318 (Anna 28/12): thẻ "Bước chờ bạn" (bước người tự thêm của quy trình — Duyệt kế hoạch, Duyệt DB…) có nút Duyệt / Trả sửa ngay
// trên thẻ (máy tính + điện thoại) — gọi đúng completeHumanStep / returnHumanStep của panel việc; Duyệt hỏi xác nhận 1 bước (ghi chú tuỳ
// chọn), Trả sửa bắt buộc ghi lý do. Bấm nút → đọc lại bước hiện tại của việc (getHumanStep) để duyệt đúng bước đang chờ.
// OGS-351 (mockup My Task Studio): mỗi dòng AI là thẻ Hộp xử lý (inbox-card.tsx) — nhãn "AI cần xử lý", tiêu đề (bấm = mở việc), dòng phụ
// (nhóm · mã · không gian · bước · chờ từ). Nút: Bước chờ bạn → Trả sửa + Duyệt (như trên); thẻ khác → nút chính "Xử lý" mở việc (chỗ AI
// đang chờ người trả lời). Thẻ khác không có Trả sửa: chưa có luồng trả sửa riêng cho Cần người / PO đề xuất (không thêm luồng mới).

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
          // OGS-350: máy tính (> 900px) bỏ tab Lịch riêng — Lịch là chế độ xem của trang Công việc.
          className: cn(osTabClass(active), "min-h-11 md:min-h-10", tab === "ai" && "max-[900px]:hidden", tab === "calendar" && "min-[901px]:hidden"),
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

/** Nút Duyệt / Trả sửa của thẻ Bước chờ bạn (OGS-318). `onDone` = bước đã đổi (ẩn thẻ + tải lại lặng lẽ). */
function AiStepActions({ entry, onDone }: { entry: MyWorkAiEntry; onDone: () => void }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const tStep = useTranslations("components.spaces.workItemHumanStep");
  const tReturn = useTranslations("common.humanStepReturn");
  const target = aiEntryTarget(entry);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<{ mode: "done" | "return"; view: HumanStepView } | null>(null);
  if (!target) return null;

  const open = async (mode: "done" | "return") => {
    setBusy(true);
    try {
      const view = await getHumanStep(target);
      if (!view) {
        toast.error(t("buocDaDoi"));
        onDone();
        return;
      }
      if (!view.canAct) {
        toast.error(tStep("chiHoacAdminBamDuoc", { value: view.designatedUnavailable ? tStep("nguoiPhuTrachViec") : view.doerName }));
        return;
      }
      setDialog({ mode, view });
    } catch (err) {
      toastActionError(err, t("khongMoDuocBuoc"));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (note: string, to: "dev" | "po") => {
    if (!dialog) return;
    const { mode, view } = dialog;
    setBusy(true);
    try {
      if (mode === "return") await returnHumanStep({ ...target, step: view.stepId, to, note });
      else await completeHumanStep({ ...target, step: view.stepId, note: note || null });
      toast.success(mode === "return" ? t("daTraSuaBuoc", { value: tReturn(to) }) : t("daDuyetBuoc", { step: view.title }));
      setDialog(null);
      onDone();
    } catch (err) {
      toastActionError(err, mode === "return" ? tStep("khongTraLaiDuoc") : tStep("khongLuuDuoc"));
    } finally {
      setBusy(false);
    }
  };

  const step = entry.stepTitle ?? "";
  // Mockup: Trả sửa trước, nút chính (Duyệt) cuối.
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        aria-label={t("traSuaAria", { step, title: entry.title })}
        className="min-h-11 sm:min-h-8"
        onClick={() => void open("return")}
        data-my-ai-return
      >
        {t("traSua")}
      </Button>
      <Button
        size="sm"
        disabled={busy}
        aria-busy={busy || undefined}
        aria-label={t("duyetAria", { step, title: entry.title })}
        className="min-h-11 sm:min-h-8"
        onClick={() => void open("done")}
        data-my-ai-approve
      >
        {t("duyet")}
      </Button>
      {dialog && (
        <StepDialog
          open
          mode={dialog.mode}
          title={dialog.view.title}
          canReturnToDev={dialog.view.canReturnToDev}
          busy={busy}
          onCancel={() => setDialog(null)}
          onSubmit={submit}
          labels={
            dialog.mode === "return"
              ? { heading: t("traSuaTieuDe", { step: dialog.view.title, title: entry.title }), submit: t("traSua") }
              : { heading: t("duyetTieuDe", { step: dialog.view.title, title: entry.title }), submit: t("duyet") }
          }
        />
      )}
    </>
  );
}

function AiRow({ entry, onDone }: { entry: MyWorkAiEntry; onDone?: () => void }) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const stepActions = onDone && aiEntryHasStepActions(entry);
  return (
    <InboxCard
      badge="ai"
      badgeLabel={t("badgeAi")}
      code={entry.code}
      title={entry.title}
      href={entry.href}
      data={{ "data-my-ai": entry.group }}
      meta={[
        <span key="group" className={cn("rounded-full border px-1.5 text-[11px] font-semibold", GROUP_TONE[entry.group])}>
          {GROUP_LABEL(t)[entry.group]}
        </span>,
        entry.isSubtask ? (
          <span key="sub" className="rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">
            {t("viecCon")}
          </span>
        ) : null,
        entry.spaceName,
        entry.stepTitle ? (
          <span key="step" className="text-amber-800">
            {t("buoc", { step: entry.stepTitle })}
          </span>
        ) : null,
        entry.count !== null ? (
          <span key="count" className="font-medium text-slate-700">
            {t("viecChoDuyet", { count: entry.count })}
          </span>
        ) : null,
        t("choTu", { time: vnDateTime(entry.since) }),
      ]}
      actions={
        stepActions ? (
          <AiStepActions entry={entry} onDone={onDone} />
        ) : (
          <Link
            href={entry.href}
            aria-label={t("xuLyAria", { title: entry.title })}
            className={cn(buttonVariants({ size: "sm" }), "min-h-11 sm:min-h-8", FOCUS_RING)}
            data-my-ai-handle
          >
            {t("xuLy")}
          </Link>
        )
      }
    />
  );
}

/**
 * Danh sách AI cần tôi xử lý. `onChanged` (OGS-318 — Hộp xử lý / chip AI): có → thẻ Bước chờ bạn có nút Duyệt / Trả sửa; bấm xong thẻ ẩn
 * ngay rồi gọi `onChanged` (màn cha tải lại lặng lẽ).
 */
export function MyAiList({
  entries,
  load,
  errorMessage,
  onRetry,
  onChanged,
}: {
  entries: readonly MyWorkAiEntry[];
  load: Load;
  errorMessage: string | null;
  onRetry: () => void;
  onChanged?: () => void;
}) {
  const t = useTranslations("components.myTasks.myWorkSections");
  const [handled, setHandled] = useState<ReadonlySet<string>>(() => new Set());
  const shown = handled.size === 0 ? entries : entries.filter((e) => !handled.has(e.key));
  if (load !== "ready") return <LoadState load={load} errorMessage={errorMessage} onRetry={onRetry} />;
  if (shown.length === 0) return <ScreenEmpty icon={<Bot size={22} aria-hidden />} title={t("aiEmptyTitle")} hint={t("aiEmptyHint")} />;
  const doneOf = (key: string) =>
    onChanged
      ? () => {
          setHandled((prev) => new Set(prev).add(key));
          onChanged();
        }
      : undefined;
  return (
    <div className="space-y-2" data-my-ai-list>
      <p className="text-[12px] tabular-nums text-slate-500" aria-live="polite">{t("soViecAi", { count: shown.length })}</p>
      <ul className={INBOX_LIST_CLASS} aria-label={t("ai")}>
        {shown.map((entry) => (
          <AiRow key={entry.key} entry={entry} onDone={doneOf(entry.key)} />
        ))}
      </ul>
    </div>
  );
}
