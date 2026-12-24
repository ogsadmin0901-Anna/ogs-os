"use client";

import Link from "next/link";
import { useId, type ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { personColor } from "@/components/spaces/calendar/calendar-colors";
import { ClientTag } from "@/components/clients/clients-ui";
import { FORM_INPUT } from "@/components/clients/clients-form-ui";
import { workItemHref } from "@/lib/search/global-search-model";
import { commerceTabHref, type ClientTagTone } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCES, GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import {
  TREE_STATUS_OPTIONS,
  type ShownTask,
  type TreeBrandNode,
  type TreePerson,
  type TreeSubtask,
  type TreeTask,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import { cn } from "@/lib/utils";

// Cây việc + thẻ bộ lọc dùng chung của tab "Danh mục việc" và "Vận hành thương mại" (OGS-247, Mockup Phần 4–5).
//  - Mỗi Nhãn hàng là 1 thẻ thu gọn được (mặc định mở): tên nhãn đậm, tên khách xám, tag "<n> việc". Trong thẻ: hàng tiêu đề cột rồi từng nhóm
//    Dự án (thu gọn được, mặc định mở, nền xám "PRJ001 · Tên · 2 việc chính"); việc chưa có dự án → "Việc trước hợp đồng".
//  - Việc con thụt lề, ký hiệu "↳", nền nhạt hơn, không có nút "Mở ↗" / nguồn. Việc chính chỉ hiện vì có việc con khớp lọc → mờ 55%.
//  - Cột Nguồn tăng trưởng: tag xanh "E-commerce ↗" mở đúng tab con của Vận hành thương mại; Finance không có tab đó → tag không bấm được.
//  - Màn hẹp (< 768px): mỗi dòng 2 cột, Mã và Việc chiếm cả hàng, ẩn hàng tiêu đề cột, ô trống thì ẩn.

/** Cột lưới trên máy tính: Mã · Việc · PIC · Hạn · Trạng thái · (Nguồn tăng trưởng) · Chi tiết. */
const GRID_WITH_SOURCE = "md:grid-cols-[minmax(96px,0.8fr)_minmax(0,2.6fr)_minmax(0,1.2fr)_64px_minmax(0,1fr)_minmax(0,1.3fr)_64px]";
const GRID_NO_SOURCE = "md:grid-cols-[minmax(96px,0.8fr)_minmax(0,2.8fr)_minmax(0,1.3fr)_64px_minmax(0,1fr)_64px]";

const STATUS_TONE: Readonly<Record<string, ClientTagTone>> = { IN_REVIEW: "orange", BLOCKED: "orange", CANCELLED: "red" };

/** "YYYY-MM-DD" → "dd/mm". */
const ddmm = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "");

// ---------- Thẻ bộ lọc ----------

export interface FilterFields {
  /** Ô Khách hàng (tab Danh mục việc) — nút do trang truyền vào. */
  customer?: ReactNode;
  /** Ô Nhãn hàng (tab Vận hành thương mại). */
  brands?: readonly { id: string; label: string }[];
  /** Từ ngày / Đến ngày (tab Vận hành thương mại). */
  dates?: boolean;
  /** Ô Nguồn tăng trưởng (Danh mục việc; Vận hành thương mại chỉ ở tab Tất cả). */
  source?: boolean;
}

export function WorkFilterCard({
  value,
  onChange,
  onReset,
  people,
  fields,
}: {
  value: WorkTreeFilter;
  onChange: (next: WorkTreeFilter) => void;
  onReset: () => void;
  people: readonly TreePerson[];
  fields: FilterFields;
}) {
  const t = useTranslations("components.clients.tree");
  const set = <K extends keyof WorkTreeFilter>(key: K, v: WorkTreeFilter[K]) => onChange({ ...value, [key]: v });
  const qId = useId();
  const picId = useId();
  const statusId = useId();
  const sourceId = useId();
  const brandId = useId();
  const fromId = useId();
  const toId = useId();
  const label = (id: string, text: string) => (
    <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-os-muted">
      {text}
    </label>
  );
  return (
    <section aria-label={t("boLoc")} className="rounded-xl border border-os-line bg-os-surface p-3 md:p-4">
      <div className="flex flex-wrap items-end gap-3">
        {fields.customer && <div className="w-full min-w-[220px] sm:w-auto sm:flex-[1_1_240px]">{fields.customer}</div>}
        {fields.brands && (
          <div className="w-full min-w-[180px] sm:w-auto sm:flex-[1_1_200px]">
            {label(brandId, t("nhanHang"))}
            <CustomSelect
              id={brandId}
              size="sm"
              value={value.brandId}
              onChange={(v) => set("brandId", v)}
              options={[{ value: "", label: t("tatCaNhan") }, ...fields.brands.map((b) => ({ value: b.id, label: b.label }))]}
            />
          </div>
        )}
        {fields.dates && (
          <>
            <div className="w-[calc(50%-6px)] sm:w-[150px]">
              {label(fromId, t("tuNgay"))}
              <DmyDatePicker id={fromId} value={value.from} onChange={(v) => set("from", v)} placeholder={t("dinhDangNgay")} clearLabel={t("boNgay")} />
            </div>
            <div className="w-[calc(50%-6px)] sm:w-[150px]">
              {label(toId, t("denNgay"))}
              <DmyDatePicker id={toId} value={value.to} onChange={(v) => set("to", v)} placeholder={t("dinhDangNgay")} clearLabel={t("boNgay")} />
            </div>
          </>
        )}
        <div className="w-full min-w-[180px] sm:w-auto sm:flex-[1_1_200px]">
          {label(qId, t("timViec"))}
          <input
            id={qId}
            type="search"
            value={value.q}
            maxLength={100}
            placeholder={t("timViecGoiY")}
            onChange={(e) => set("q", e.target.value)}
            className={cn(FORM_INPUT, "h-8 md:h-8")}
          />
        </div>
        <div className="w-[calc(50%-6px)] sm:w-[170px]">
          {label(picId, t("pic"))}
          <CustomSelect
            id={picId}
            size="sm"
            value={value.pic}
            onChange={(v) => set("pic", v)}
            options={[{ value: "", label: t("tatCaPic") }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </div>
        <div className="w-[calc(50%-6px)] sm:w-[160px]">
          {label(statusId, t("trangThai"))}
          <CustomSelect
            id={statusId}
            size="sm"
            value={value.status}
            onChange={(v) => set("status", v as WorkTreeFilter["status"])}
            options={[{ value: "", label: t("tatCaTrangThai") }, ...TREE_STATUS_OPTIONS.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
          />
        </div>
        {fields.source && (
          <div className="w-full sm:w-[200px]">
            {label(sourceId, t("nguonTangTruong"))}
            <CustomSelect
              id={sourceId}
              size="sm"
              value={value.source}
              onChange={(v) => set("source", v as WorkTreeFilter["source"])}
              options={[{ value: "", label: t("tatCaNguon") }, ...GROWTH_SOURCES.map((s) => ({ value: s, label: GROWTH_SOURCE_LABEL[s] }))]}
            />
          </div>
        )}
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-8 items-center rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page"
        >
          {t("xoaLoc")}
        </button>
      </div>
    </section>
  );
}

// ---------- Cây ----------

export function WorkTree({
  spaceId,
  tree,
  showSource,
  sourceLinks,
}: {
  spaceId: string;
  tree: readonly TreeBrandNode[];
  /** Hiện cột Nguồn tăng trưởng. */
  showSource: boolean;
  /** Tag nguồn bấm được (mở tab Vận hành thương mại) — CEO, Manager, Staff; Finance không. */
  sourceLinks: boolean;
}) {
  const t = useTranslations("components.clients.tree");
  const grid = showSource ? GRID_WITH_SOURCE : GRID_NO_SOURCE;
  return (
    <div className="space-y-3">
      {tree.map((node) => (
        <details key={node.key} open className="group/brand min-w-0 rounded-xl border border-os-line bg-os-surface">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 marker:hidden [&::-webkit-details-marker]:hidden">
            <ChevronRight size={15} aria-hidden className="shrink-0 text-os-muted transition-transform group-open/brand:rotate-90" />
            <span className="min-w-0 flex-1">
              <span className="font-semibold text-os-ink">{node.brand?.name ?? t("chuaGanNhan")}</span>
              {node.brand && <span className="ml-2 text-[13px] text-os-muted">{node.brand.customerName}</span>}
            </span>
            <ClientTag>{t("soViec", { n: node.count })}</ClientTag>
          </summary>
          <div className="border-t border-os-line-soft px-2 pb-2 md:px-3">
            <div className={cn("hidden gap-2 px-2 py-2 text-[12px] font-medium text-os-muted md:grid", grid)}>
              <span>{t("ma")}</span>
              <span>{t("viec")}</span>
              <span>{t("pic")}</span>
              <span>{t("han")}</span>
              <span>{t("trangThai")}</span>
              {showSource && <span>{t("nguonTangTruong")}</span>}
              <span>{t("chiTiet")}</span>
            </div>
            <div className="space-y-2">
              {node.groups.map((g) => (
                <details key={g.project?.id ?? "pre"} open className="group/prj min-w-0 overflow-hidden rounded-lg border border-os-line-soft">
                  <summary className="flex cursor-pointer list-none items-center gap-2 bg-os-page px-3 py-2 text-[13px] font-medium text-os-ink marker:hidden [&::-webkit-details-marker]:hidden">
                    <ChevronRight size={14} aria-hidden className="shrink-0 text-os-muted transition-transform group-open/prj:rotate-90" />
                    <span className="min-w-0 break-words">
                      {g.project
                        ? t("tieuDeDuAn", { name: g.project.code ? `${g.project.code} · ${g.project.name}` : g.project.name, n: g.tasks.length })
                        : t("tieuDeTruocHopDong", { n: g.tasks.length })}
                    </span>
                  </summary>
                  <ul className="divide-y divide-os-line-soft">
                    {g.tasks.map((s) => (
                      <TaskRows key={s.task.id} shown={s} grid={grid} spaceId={spaceId} showSource={showSource} sourceLinks={sourceLinks} />
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          </div>
        </details>
      ))}
    </div>
  );
}

function TaskRows({ shown, grid, spaceId, showSource, sourceLinks }: { shown: ShownTask; grid: string; spaceId: string; showSource: boolean; sourceLinks: boolean }) {
  const t = useTranslations("components.clients.tree");
  const { task, dimmed } = shown;
  return (
    <>
      <li className={cn("grid grid-cols-2 gap-x-2 gap-y-1 px-3 py-2 text-[13px] md:items-center md:gap-y-0", grid, dimmed && "opacity-55")}>
        <span className="col-span-2 text-[12px] text-os-muted md:col-span-1">{task.code}</span>
        <span className="col-span-2 min-w-0 break-words font-medium text-os-ink md:col-span-1">{task.title}</span>
        <Pic person={task.assignee} />
        <Due value={task.due} />
        <Status status={task.status} />
        {showSource && <SourceCell spaceId={spaceId} source={task.source} link={sourceLinks} />}
        <span>
          <Link
            href={workItemHref(task.spaceId || spaceId, task.id)}
            aria-label={t("moChiTiet", { name: task.code || task.title })}
            className="inline-flex items-center gap-0.5 rounded-full border border-os-line px-2 py-0.5 text-[12px] font-medium text-os-ink hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
          >
            {t("mo")}
            <ArrowUpRight size={12} aria-hidden />
          </Link>
        </span>
      </li>
      {task.subtasks.map((sub) => (
        <SubtaskRow key={sub.id} sub={sub} grid={grid} showSource={showSource} />
      ))}
    </>
  );
}

function SubtaskRow({ sub, grid, showSource }: { sub: TreeSubtask; grid: string; showSource: boolean }) {
  return (
    <li className={cn("grid grid-cols-2 gap-x-2 gap-y-1 bg-os-page/50 py-2 pl-7 pr-3 text-[13px] md:items-center md:gap-y-0", grid)}>
      <span className="col-span-2 text-[12px] text-os-muted md:col-span-1">
        <span aria-hidden className="mr-1">
          ↳
        </span>
        {sub.code}
      </span>
      <span className="col-span-2 min-w-0 break-words text-os-ink md:col-span-1">{sub.title}</span>
      <Pic person={sub.assignee} />
      <Due value={sub.due} />
      <Status status={sub.status} />
      {showSource && <span className="hidden md:block" />}
      <span className="hidden md:block" />
    </li>
  );
}

function Pic({ person }: { person: TreePerson | null }) {
  if (!person) return <span className="hidden md:block" />;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-os-ink">
      <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", personColor(person.id).dot)} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}

function Due({ value }: { value: string | null }) {
  if (!value) return <span className="hidden md:block" />;
  return <span className="tabular-nums text-os-ink">{ddmm(value)}</span>;
}

function Status({ status }: { status: string }) {
  const t = useTranslations("components.clients.tree");
  return (
    <span>
      <ClientTag tone={STATUS_TONE[status] ?? "plain"}>{t.has(`status.${status}`) ? t(`status.${status}`) : status}</ClientTag>
    </span>
  );
}

function SourceCell({ spaceId, source, link }: { spaceId: string; source: GrowthSource | null; link: boolean }) {
  if (!source) return <span className="hidden md:block" />;
  const label = GROWTH_SOURCE_LABEL[source];
  const cls = "inline-flex max-w-full items-center gap-0.5 rounded-full bg-os-accent-soft px-2 py-0.5 text-[12px] font-medium text-os-accent-ink";
  return (
    <span className="min-w-0">
      {link ? (
        <Link href={commerceTabHref(spaceId, source)} className={cn(cls, "hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40")}>
          <span className="truncate">{label}</span>
          <ArrowUpRight size={12} aria-hidden />
        </Link>
      ) : (
        <span className={cls}>
          <span className="truncate">{label}</span>
          <ArrowUpRight size={12} aria-hidden />
        </span>
      )}
    </span>
  );
}

export type { TreeTask };
