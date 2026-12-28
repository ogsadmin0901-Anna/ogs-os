"use client";

import Link from "next/link";
import { useId, useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Info, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  CEO_ALERT_GROUPS,
  CEO_ALERT_THRESHOLD_KEYS,
  CEO_ALERT_THRESHOLD_MAX,
  countAlerts,
  parseCeoAlertThresholds,
  type CeoAlertGroup,
  type CeoAlertSeverity,
  type CeoAlertThresholdKey,
} from "@/lib/ceo/ceo-alerts-model";
import type { CeoAlertCardView, CeoAlertsView } from "@/lib/ceo/ceo-alerts-server";
import { markCeoAlertSeen, saveCeoAlertThresholds } from "@/actions/ceo-alerts";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OS_INPUT_CLASS, OS_TAB_BAR_CLASS, OsDot, SectionCard, osTabClass, type OsDotTone } from "@/components/os/os-ui";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { ScreenEmpty } from "@/components/screen-state";
import { QuickCreateDialog } from "@/components/quick-create/quick-create-button";

// Phần tương tác của tab "AI-Powered Management" (OGS-192): tab lọc Tất cả · Tài chính · Khách hàng · Nhân sự · OS (kèm số — OGS-243),
// 5 thẻ số (Cảnh báo mức cao + 4 nhóm), danh sách thẻ cảnh báo (3 nút: Mở bản ghi gốc · + Tạo việc từ cảnh báo · Đã xem), "Hiện cả cảnh
// báo đã xem", khối Ngưỡng cảnh báo.
//  - Số đếm tính trên thẻ đang hiện (ẩn thẻ đã xem trừ khi bật "Hiện cả…"). Nhóm chưa có nguồn (Khách hàng, Nhân sự) hiện "Chưa có nguồn",
//    không 0, không giấu tab.
//  - "+ Tạo việc" mở form Tạo việc có sẵn, điền sẵn Tên + Mô tả, chọn sẵn Không gian theo nhóm và gợi ý Người làm (OGS-243). Đóng form
//    không Lưu → không có việc nào.
//  - Đã xem: máy chủ tính lại mức rồi ghi; thẻ ẩn ngay ở màn này.

type Filter = "all" | CeoAlertGroup;

const SEVERITY_TONE: Record<CeoAlertSeverity, OsDotTone> = { HIGH: "red", MEDIUM: "orange", LOW: "gray" };

const SECONDARY_CLASS =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-lg border border-os-line bg-os-surface px-2.5 text-[11px] font-semibold text-os-ink transition-colors hover:bg-os-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-60";

export function CeoAiAlertsView({ data }: { data: CeoAlertsView }) {
  const t = useTranslations("components.ceo.aiAlerts");
  const [filter, setFilter] = useState<Filter>("all");
  const [showSeen, setShowSeen] = useState(false);
  const [seenNow, setSeenNow] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [taskFor, setTaskFor] = useState<CeoAlertCardView | null>(null);
  const toggleId = useId();

  const cards = useMemo(() => data.cards.map((c) => (seenNow.has(c.key) ? { ...c, seen: true } : c)), [data.cards, seenNow]);
  const shown = useMemo(() => (showSeen ? cards : cards.filter((c) => !c.seen)), [cards, showSeen]);
  const counts = countAlerts(shown, data.sources);
  const list = filter === "all" ? shown : shown.filter((c) => c.group === filter);
  const noSource = filter !== "all" && !data.sources[filter];

  const countLabel = (n: number | null) => (n === null ? t("filter.chuaCoNguon") : String(n));
  const groupValue = (g: CeoAlertGroup) => {
    const n = counts.byGroup[g];
    return n === null ? <span className="text-[16px] font-medium text-os-muted">{t("cards.chuaCoNguon")}</span> : n;
  };

  const markSeen = async (card: CeoAlertCardView) => {
    setPendingKey(card.key);
    try {
      await markCeoAlertSeen(card.key);
      setSeenNow((prev) => new Set(prev).add(card.key));
      toast.success(t("actions.seenDone"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("actions.seenError")));
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <div className="space-y-4">
      <KpiGrid cols={5}>
        <KpiCard label={t("cards.high")} value={counts.high} danger={counts.high > 0} hint={t("cards.hintHigh")} />
        {CEO_ALERT_GROUPS.map((g) => (
          <KpiCard
            key={g}
            label={t(`group.${g}`)}
            value={groupValue(g)}
            hint={counts.byGroup[g] === null ? t(`cards.hintNoSource.${g}`) : t("cards.hintGroup")}
          />
        ))}
      </KpiGrid>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <ScrollTabsNav as="div" role="tablist" ariaLabel={t("filter.aria")} activeKey={filter} className={cn(OS_TAB_BAR_CLASS, "flex-1")}>
          {(["all", ...CEO_ALERT_GROUPS] as const).map((key) => {
            const on = filter === key;
            const label = key === "all" ? t("filter.all") : t(`group.${key}`);
            const n = key === "all" ? counts.all : counts.byGroup[key];
            return (
              <button key={key} type="button" role="tab" aria-selected={on} onClick={() => setFilter(key)} className={osTabClass(on)} data-alert-filter={key}>
                {label} · {countLabel(n)}
              </button>
            );
          })}
        </ScrollTabsNav>
        <label htmlFor={toggleId} className="flex shrink-0 cursor-pointer items-center gap-2 pb-2 text-[13px] text-os-ink">
          <input
            id={toggleId}
            type="checkbox"
            checked={showSeen}
            onChange={(e) => setShowSeen(e.target.checked)}
            className="h-4 w-4 rounded border-os-line accent-[var(--os-accent)]"
          />
          {t("showSeen")}
        </label>
      </div>

      {data.approvalsMissing && (filter === "all" || filter === "project") && (
        <p className="flex items-start gap-2 text-[12px] text-os-muted">
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
          {t("noSource.approvals")}
        </p>
      )}

      {noSource ? (
        <ScreenEmpty title={t("filter.chuaCoNguon")} hint={t(`noSource.${filter}`)} />
      ) : list.length === 0 ? (
        <ScreenEmpty title={t("empty")} hint={t("emptyHint")} />
      ) : (
        <ul className="space-y-3" data-ceo-alerts={list.length}>
          {list.map((card) => (
            <AlertCard
              key={card.key}
              card={card}
              clock={data.computedClock}
              pending={pendingKey === card.key}
              onSeen={() => void markSeen(card)}
              onCreateTask={() => setTaskFor(card)}
            />
          ))}
        </ul>
      )}

      {filter === "all" &&
        CEO_ALERT_GROUPS.filter((g) => !data.sources[g]).map((g) => (
          <p key={g} className="flex items-start gap-2 text-[12px] text-os-muted" data-alert-no-source={g}>
            <Info size={14} className="mt-0.5 shrink-0" aria-hidden />
            {t(`group.${g}`)}: {t(`noSource.${g}`)}
          </p>
        ))}

      <p className="text-[12px] italic text-os-muted">{t("footnote")}</p>

      <ThresholdsForm state={data.thresholds} />

      {taskFor && (
        <QuickCreateDialog
          source="ceoAlert"
          initial={taskFor.task}
          prefill={{ area: taskFor.task.area }}
          onClose={() => setTaskFor(null)}
          onCreated={(created) => toast.success(t("task.created", { code: created.code }))}
        />
      )}
    </div>
  );
}

function AlertCard({
  card,
  clock,
  pending,
  onSeen,
  onCreateTask,
}: {
  card: CeoAlertCardView;
  clock: string;
  pending: boolean;
  onSeen: () => void;
  onCreateTask: () => void;
}) {
  const t = useTranslations("components.ceo.aiAlerts");
  const level = t(`severity.${card.severity}`);
  return (
    <li
      className={cn("min-w-0 rounded-xl border border-os-line bg-os-surface p-4 sm:p-5", card.seen && "opacity-70")}
      data-alert-key={card.key}
      data-alert-severity={card.severity}
    >
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-md border border-os-line px-1.5 py-0.5 font-medium text-os-muted">{t(`group.${card.group}`)}</span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-os-line px-1.5 py-0.5 font-medium text-os-ink" title={t("mucLabel", { level })}>
          <OsDot tone={SEVERITY_TONE[card.severity]} />
          {level}
        </span>
        {card.seen && <span className="rounded-md border border-os-line px-1.5 py-0.5 text-os-muted">{t("seenBadge")}</span>}
        <span className="ml-auto text-os-muted">{t("capNhat", { time: clock })}</span>
      </div>
      <h3 className="mt-2 text-[15px] font-semibold leading-snug text-os-ink">{card.title}</h3>
      <ul className="mt-1.5 space-y-0.5 text-[13px] text-os-ink/90">
        {card.lines.map((line, i) => (
          <li key={i} className="break-words">
            {line}
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-start gap-2 rounded-lg bg-os-soft px-3 py-2 text-[13px] text-os-ink">
        <Sparkles size={14} className="mt-0.5 shrink-0 text-os-accent" aria-hidden />
        <span>
          <strong className="font-semibold">{t("aiDeXuat")}</strong> {card.suggestion}
        </span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={card.href} className={SECONDARY_CLASS}>
          <ExternalLink size={12} aria-hidden />
          {t("actions.open")}
        </Link>
        <button type="button" onClick={onCreateTask} className={OS_ACTION_CLASS}>
          {t("actions.createTask")}
        </button>
        {!card.seen && (
          <button type="button" onClick={onSeen} disabled={pending} className={SECONDARY_CLASS} aria-busy={pending}>
            {pending ? t("actions.seenSaving") : t("actions.seen")}
          </button>
        )}
      </div>
    </li>
  );
}

function ThresholdsForm({ state }: { state: CeoAlertsView["thresholds"] }) {
  const t = useTranslations("components.ceo.aiAlerts.thresholds");
  const locale = useLocale();
  const router = useRouter();
  const baseId = useId();
  const [values, setValues] = useState<Record<CeoAlertThresholdKey, string>>(
    () => Object.fromEntries(CEO_ALERT_THRESHOLD_KEYS.map((k) => [k, String(state.value[k])])) as Record<CeoAlertThresholdKey, string>,
  );
  const [error, setError] = useState<{ field: CeoAlertThresholdKey | null; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseCeoAlertThresholds(values);
    if (!parsed.ok) {
      setError({ field: parsed.field, message: t("invalid", { max: CEO_ALERT_THRESHOLD_MAX[parsed.field] }) });
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await saveCeoAlertThresholds(parsed.value);
      toast.success(t("saved"));
      // Tính lại danh sách cảnh báo theo ngưỡng mới.
      startRefresh(() => router.refresh());
    } catch (err) {
      setError({ field: null, message: actionErrorMessage(err, t("error")) });
    } finally {
      setSaving(false);
    }
  };

  const updated = state.isDefault
    ? t("defaults")
    : t("updated", {
        name: state.updatedByName ?? "—",
        at: state.updatedAt ? new Date(state.updatedAt).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }) : "—",
      });
  const busy = saving || refreshing;

  return (
    <SectionCard title={t("title")} subtitle={t("subtitle")} className="mb-0" id="ceo-alert-thresholds">
      <form onSubmit={submit} noValidate className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CEO_ALERT_THRESHOLD_KEYS.map((key) => {
            const id = `${baseId}-${key}`;
            const invalid = error?.field === key;
            return (
              <div key={key} className="min-w-0">
                <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-os-muted">
                  {t(key)}
                </label>
                <input
                  id={id}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={CEO_ALERT_THRESHOLD_MAX[key]}
                  step={1}
                  value={values[key]}
                  onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                  disabled={busy}
                  aria-invalid={invalid || undefined}
                  className={cn(OS_INPUT_CLASS, "tabular-nums", invalid && "border-os-danger")}
                />
              </div>
            );
          })}
        </div>
        <p className="text-[12px] text-os-muted">{t("cirNote")}</p>
        {error && (
          <p role="alert" className="text-[12px] font-medium text-os-danger">
            {error.message}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-os-muted">{updated}</p>
          <button type="submit" disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t("saving") : t("save")}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}
