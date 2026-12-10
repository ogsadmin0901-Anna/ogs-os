"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Search } from "lucide-react";
import type { FeedbackItem } from "@/actions/feedback";
import { ColumnIcon } from "./column-icon";
import { OptionAvatar, EmptyOptionAvatar } from "@/components/ui/person-option";
import {
  EMPTY_FILTERS,
  KIND,
  NONE,
  SCORE_FIELDS,
  STATUS,
  activeFilterCount,
  normalize,
  type ColumnKey,
  type Filters,
} from "./feedback-view";
import { useTranslations } from "next-intl";

export type FilterSection = Extract<
  ColumnKey,
  "kind" | "product" | "theme" | "epic" | "insights" | "comments" | "reach" | "impact" | "effort" | "score" | "status" | "sprint" | "assignee" | "reporter" | "created"
>;

function toggle<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

function CheckRow({ checked, label, onClick, hint, leading }: { checked: boolean; label: React.ReactNode; onClick: () => void; hint?: string; leading?: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100">
      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
        {checked && <Check size={11} strokeWidth={3} />}
      </span>
      {leading}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="shrink-0 text-[11px] text-slate-400">{hint}</span>}
    </button>
  );
}

function Section({ id, title, focus, children }: { id: FilterSection; title: string; focus: FilterSection | null; children: React.ReactNode }) {
  return (
    <section data-section={id} className={`border-b border-slate-100 px-3 py-2.5 last:border-b-0 ${focus === id ? "bg-blue-50/50" : ""}`}>
      <h4 className="mb-1 flex items-center gap-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        <ColumnIcon column={id} size={12} />
        {title}
      </h4>
      {children}
    </section>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTranslations("components.feedback.filterPanel");
  return (
    <div className="relative mb-1 px-2">
      <Search size={13} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t("search")}
        className="h-7 w-full rounded-md border border-slate-200 pl-7 pr-2 text-[12px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
      />
    </div>
  );
}

/** `leading` = avatar người (lọc Assignee / Reporter) — trang trí, aria-hidden. */
type Option = { value: string; label: string; count: number; leading?: React.ReactNode };

/** Danh sách checkbox có ô tìm (khi nhiều lựa chọn) + dòng "trống" ở đầu. */
function OptionList({ options, selected, emptyLabel, emptyLeading, emptyCount, onToggle }: {
  options: Option[];
  selected: string[];
  emptyLabel?: string;
  emptyLeading?: React.ReactNode;
  emptyCount?: number;
  onToggle: (v: string) => void;
}) {
  const t = useTranslations("components.feedback.filterPanel");
  const [q, setQ] = useState("");
  const needle = normalize(q);
  const shown = needle ? options.filter((o) => normalize(o.label).includes(needle)) : options;
  return (
    <>
      {options.length > 6 && <SearchBox value={q} onChange={setQ} />}
      {emptyLabel && !needle && (
        <CheckRow
          checked={selected.includes(NONE)}
          label={<span className="text-slate-500">{emptyLabel}</span>}
          leading={emptyLeading}
          hint={String(emptyCount ?? 0)}
          onClick={() => onToggle(NONE)}
        />
      )}
      {shown.map((o) => (
        <CheckRow key={o.value} checked={selected.includes(o.value)} label={o.label} leading={o.leading} hint={String(o.count)} onClick={() => onToggle(o.value)} />
      ))}
      {shown.length === 0 && options.length > 0 && <p className="px-2 py-1.5 text-[12px] text-slate-400">{t("khongCoKetQua")}</p>}
    </>
  );
}

function optionsFrom(items: FeedbackItem[], pick: (i: FeedbackItem) => Omit<Option, "count"> | null): Option[] {
  const map = new Map<string, Option>();
  for (const it of items) {
    const o = pick(it);
    if (!o) continue;
    const cur = map.get(o.value) ?? { ...o, count: 0 };
    cur.count += 1;
    map.set(o.value, cur);
  }
  return [...map.values()].sort((a, b) => normalize(a.label).localeCompare(normalize(b.label)));
}

/** Dòng lọc theo người: nhãn giữ nguyên tên ("?" khi thiếu), kèm avatar. */
function personFilterOption(p: { id: string; name: string | null; avatarUrl?: string | null }): Omit<Option, "count"> {
  const label = p.name ?? "?";
  return { value: p.id, label, leading: <OptionAvatar name={label} avatarUrl={p.avatarUrl} /> };
}

interface Props {
  filters: Filters;
  items: FeedbackItem[];
  focus: FilterSection | null;
  onChange: (f: Filters) => void;
}

export function FilterPanel({ filters, items, focus, onChange }: Props) {
  const tFeedbackView = useTranslations("components.feedback.feedbackView");
  const t = useTranslations("components.feedback.filterPanel");
  const bodyRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const count = (pred: (i: FeedbackItem) => boolean) => items.filter(pred).length;

  useEffect(() => {
    if (!focus) return;
    bodyRef.current?.querySelector(`[data-section="${focus}"]`)?.scrollIntoView({ block: "start" });
  }, [focus]);

  const sprints = optionsFrom(items, (i) => (i.sprint ? { value: i.sprint.id, label: i.sprint.name } : null));

  return (
    <>
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
        <span className="text-[13px] font-semibold text-slate-900">{t("filter")}</span>
        <button
          type="button"
          onClick={() => onChange({ ...EMPTY_FILTERS, q: filters.q })}
          disabled={activeFilterCount(filters) === 0}
          className="text-[12px] font-medium text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline"
        >
          {t("clearAll")}
        </button>
      </div>
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto">
        <Section id="kind" title={t("type")} focus={focus}>
          {Object.entries(KIND(tFeedbackView)).map(([value, k]) => (
            <CheckRow
              key={value}
              checked={filters.kinds.includes(value)}
              label={k.label}
              hint={String(count((i) => i.feedbackType === value))}
              onClick={() => set({ kinds: toggle(filters.kinds, value) })}
            />
          ))}
        </Section>

        <Section id="status" title={t("status")} focus={focus}>
          {STATUS(tFeedbackView).map((s) => (
            <CheckRow
              key={s.value}
              checked={filters.statuses.includes(s.value)}
              label={s.label}
              hint={String(count((i) => i.status === s.value))}
              onClick={() => set({ statuses: toggle(filters.statuses, s.value) })}
            />
          ))}
        </Section>

        <Section id="product" title={t("product")} focus={focus}>
          <OptionList
            options={optionsFrom(items, (i) => (i.product ? { value: i.product.id, label: i.product.name } : null))}
            selected={filters.products}
            emptyLabel={t("noProduct")}
            emptyCount={count((i) => !i.product)}
            onToggle={(v) => set({ products: toggle(filters.products, v) })}
          />
        </Section>

        <Section id="theme" title={t("theme")} focus={focus}>
          <OptionList
            options={optionsFrom(items, (i) => (i.category ? { value: i.category, label: i.category } : null))}
            selected={filters.themes}
            emptyLabel={t("noTheme")}
            emptyCount={count((i) => !i.category)}
            onToggle={(v) => set({ themes: toggle(filters.themes, v) })}
          />
        </Section>

        <Section id="epic" title={t("epic")} focus={focus}>
          <OptionList
            options={optionsFrom(items, (i) => (i.epic ? { value: i.epic.id, label: i.epic.title } : null))}
            selected={filters.epics}
            emptyLabel={t("noEpic")}
            emptyCount={count((i) => !i.epic)}
            onToggle={(v) => set({ epics: toggle(filters.epics, v) })}
          />
        </Section>

        {(["insights", "comments"] as const).map((key) => (
          <Section key={key} id={key} title={key === "insights" ? t("insights") : t("comments")} focus={focus}>
            <CheckRow
              checked={filters[key].includes("has")}
              label={key === "insights" ? t("coInsight") : t("coBinhLuan")}
              hint={String(count((i) => i._count[key] > 0))}
              onClick={() => set({ [key]: toggle(filters[key], "has") })}
            />
            <CheckRow
              checked={filters[key].includes("none")}
              label={key === "insights" ? t("chuaCoInsight") : t("chuaCoBinhLuan")}
              hint={String(count((i) => i._count[key] === 0))}
              onClick={() => set({ [key]: toggle(filters[key], "none") })}
            />
          </Section>
        ))}

        {SCORE_FIELDS(tFeedbackView).map(({ field, label }) => (
          <Section key={field} id={field} title={label} focus={focus}>
            <div className="flex flex-wrap gap-1.5 px-2 py-1">
              {[0, 1, 2, 3, 4, 5].map((n) => {
                const on = filters[field].includes(n);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => set({ [field]: toggle(filters[field], n) })}
                    className={`rounded-md border px-2.5 py-1 text-[12px] font-medium ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}
                  >
                    {n === 0 ? t("chuaCham") : n}
                  </button>
                );
              })}
            </div>
          </Section>
        ))}

        <Section id="score" title={t("scoreToiThieu")} focus={focus}>
          <div className="flex items-center gap-2 px-2 py-1">
            <span className="text-[13px] text-slate-500">≥</span>
            <input
              type="number" inputMode="decimal"
              min={0}
              step={0.5}
              value={filters.scoreMin ?? ""}
              onChange={(e) => set({ scoreMin: e.target.value === "" ? null : Number(e.target.value) })}
              placeholder={t("vd5")}
              className="h-8 w-24 rounded-md border border-slate-300 px-2 text-[13px] outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </Section>

        <Section id="sprint" title={t("sprint")} focus={focus}>
          <OptionList
            options={sprints}
            selected={filters.sprints}
            emptyLabel={t("noSprint")}
            emptyCount={count((i) => !i.sprint)}
            onToggle={(v) => set({ sprints: toggle(filters.sprints, v) })}
          />
        </Section>

        <Section id="assignee" title={t("assignee")} focus={focus}>
          <OptionList
            options={optionsFrom(items, (i) => (i.assignee ? personFilterOption(i.assignee) : null))}
            selected={filters.assignees}
            emptyLabel={t("unassigned")}
            emptyLeading={<EmptyOptionAvatar />}
            emptyCount={count((i) => !i.assignee)}
            onToggle={(v) => set({ assignees: toggle(filters.assignees, v) })}
          />
        </Section>

        <Section id="created" title={t("created")} focus={focus}>
          <div className="flex flex-wrap gap-1.5 px-2 py-1">
            {[1, 7, 30, 90].map((d) => {
              const on = filters.createdWithin === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => set({ createdWithin: on ? null : d })}
                  className={`rounded-md border px-2.5 py-1 text-[12px] font-medium ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}
                >
                  {d === 1 ? t("homNay") : t("ngay", { d })}
                </button>
              );
            })}
          </div>
        </Section>

        <Section id="reporter" title={t("reporter")} focus={focus}>
          <OptionList
            options={optionsFrom(items, (i) => personFilterOption(i.createdBy))}
            selected={filters.reporters}
            onToggle={(v) => set({ reporters: toggle(filters.reporters, v) })}
          />
        </Section>
      </div>
    </>
  );
}
