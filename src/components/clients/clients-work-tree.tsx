"use client";

import Link from "next/link";
import { useId, useState, type ReactNode } from "react";
import { ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import { MobileSheet } from "@/components/mobile/mobile-ui";
import { personColor } from "@/components/spaces/calendar/calendar-colors";
import { OS_INPUT_CLASS } from "@/components/os/os-ui";
import { workItemHref } from "@/lib/search/global-search-model";
import { commerceTabHref } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCES, GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import { statusDot } from "@/lib/work-item-status";
import {
  TREE_STATUS_OPTIONS,
  isOverdue,
  type TreePerson,
  type TreeSubtask,
  type WorkListRow,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import type { Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";

// Thanh lọc + danh sách việc dùng chung của tab "Danh mục việc" và "Vận hành thương mại" (OGS-247 → thiết kế lại gọn ở OGS-277).
//  - Thanh lọc: 1 ô tìm + nút "Lọc" (mở tấm lọc: Khách hàng / Nhãn hàng / Từ–Đến ngày tuỳ tab, PIC, Trạng thái, Nguồn tăng trưởng, công tắc
//    "Hiện việc đã xong / đã huỷ", Xoá lọc). Bộ lọc đang bật hiện thành chip, × trên chip bỏ đúng bộ lọc đó. Cùng kiểu ở mọi cỡ màn.
//  - Danh sách phẳng (đã xếp ở buildWorkList): mỗi việc 1 dòng (tên dài tối đa 2 dòng) — chấm màu trạng thái · tên · hạn bên phải (trễ: chữ đỏ)
//    · avatar PIC; dưới tên chữ nhỏ mờ "Nhãn · Dự án · Mã". Bấm cả dòng mở việc (lớp phủ after:inset-0 của link tên; nút "n việc con" và chip
//    nguồn nằm trên lớp phủ bằng relative z-[1]). Máy tính: chip Nguồn tăng trưởng ở cuối dòng (chỉ tab Tất cả của Vận hành thương mại — OGS-304).

/** "YYYY-MM-DD" → "dd/mm". */
const ddmm = (ymd: string | null) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "");

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";
const BAR_BTN = cn(
  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page",
  FOCUS,
);

// ---------- Thanh lọc ----------

export interface FilterFields {
  /** Ô Khách hàng (tab Danh mục việc): ô chọn do trang truyền vào + tên khách đang chọn (chip) + bỏ chọn. */
  customer?: { picker: ReactNode; selected: string | null; onClear: () => void };
  /** Ô Nhãn hàng (tab Vận hành thương mại). */
  brands?: readonly { id: string; label: string }[];
  /** Từ ngày / Đến ngày (tab Vận hành thương mại). */
  dates?: boolean;
  /** Ô Nguồn tăng trưởng — chỉ tab Tất cả của Vận hành thương mại (OGS-304: Danh mục việc đã bỏ ô lọc + chip nguồn). */
  source?: boolean;
}

interface Chip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function WorkFilterBar({
  value,
  onChange,
  onReset,
  people,
  fields,
  resultCount,
  action,
}: {
  value: WorkTreeFilter;
  onChange: (next: WorkTreeFilter) => void;
  onReset: () => void;
  people: readonly TreePerson[];
  fields: FilterFields;
  /** Số việc chính đang hiện — nút "Xem n việc" của tấm lọc. */
  resultCount: number;
  /** Nút đặt cuối hàng tìm (vd "+ Tạo việc"). */
  action?: ReactNode;
}) {
  const t = useTranslations("components.clients.tree");
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<WorkTreeFilter>) => onChange({ ...value, ...patch });
  const searchId = useId();

  const chips: Chip[] = [];
  if (fields.customer?.selected) chips.push({ key: "customer", label: t("chipKhach", { name: fields.customer.selected }), onRemove: fields.customer.onClear });
  if (fields.brands && value.brandId) {
    const brand = fields.brands.find((b) => b.id === value.brandId);
    chips.push({ key: "brand", label: t("chipNhan", { name: brand?.label ?? value.brandId }), onRemove: () => set({ brandId: "" }) });
  }
  if (fields.dates && (value.from || value.to)) {
    const label =
      value.from && value.to
        ? t("chipHan", { from: ddmm(value.from), to: ddmm(value.to) })
        : value.from
          ? t("chipHanTu", { from: ddmm(value.from) })
          : t("chipHanDen", { to: ddmm(value.to) });
    chips.push({ key: "dates", label, onRemove: () => set({ from: "", to: "" }) });
  }
  if (value.pic) {
    const person = people.find((p) => p.id === value.pic);
    chips.push({ key: "pic", label: t("chipPic", { name: person?.name ?? "?" }), onRemove: () => set({ pic: "" }) });
  }
  if (value.status) chips.push({ key: "status", label: t("chipTrangThai", { name: t(`status.${value.status}`) }), onRemove: () => set({ status: "" }) });
  if (fields.source && value.source) chips.push({ key: "source", label: t("chipNguon", { name: GROWTH_SOURCE_LABEL[value.source] }), onRemove: () => set({ source: "" }) });
  if (value.showClosed) chips.push({ key: "closed", label: t("chipDaXong"), onRemove: () => set({ showClosed: false }) });

  return (
    <div className="space-y-2">
      <div role="search" aria-label={t("boLoc")} className="flex items-center gap-2">
        <label htmlFor={searchId} className="relative min-w-0 flex-1 md:max-w-[360px]">
          <span className="sr-only">{t("timViec")}</span>
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-os-muted" />
          <input
            id={searchId}
            type="search"
            value={value.q}
            maxLength={100}
            placeholder={t("timViecGoiY")}
            onChange={(e) => set({ q: e.target.value })}
            className={cn(OS_INPUT_CLASS, "h-9 pl-8 text-[16px] md:text-[13px]")}
          />
        </label>
        <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={BAR_BTN} data-work-filter-open>
          <SlidersHorizontal size={14} aria-hidden />
          {t("loc")}
          {chips.length > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-os-primary px-1.5 text-[11px] font-semibold tabular-nums text-white">
              {chips.length}
            </span>
          )}
        </button>
        {action}
      </div>
      {chips.length > 0 && (
        <ul aria-label={t("dangLoc")} className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li key={c.key}>
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-os-line bg-os-surface py-0.5 pl-2.5 pr-1 text-[12px] text-os-ink">
                <span className="min-w-0 truncate">{c.label}</span>
                <button
                  type="button"
                  onClick={c.onRemove}
                  aria-label={t("boLocChip", { name: c.label })}
                  className={cn("inline-flex size-5 shrink-0 items-center justify-center rounded-full text-os-muted hover:bg-os-page hover:text-os-ink", FOCUS)}
                >
                  <X size={12} aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && (
        <MobileSheet title={t("boLoc")} onClose={() => setOpen(false)}>
          <FilterFieldsForm value={value} set={set} people={people} fields={fields} />
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={onReset} className={cn(BAR_BTN, "h-11 flex-1 justify-center md:h-9")}>
              {t("xoaLoc")}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={cn(
                "inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-os-primary px-3 text-[13px] font-semibold text-white hover:bg-os-primary-hover md:h-9",
                FOCUS,
              )}
            >
              {t("xemSoViec", { n: resultCount })}
            </button>
          </div>
        </MobileSheet>
      )}
    </div>
  );
}

function FilterFieldsForm({
  value,
  set,
  people,
  fields,
}: {
  value: WorkTreeFilter;
  set: (patch: Partial<WorkTreeFilter>) => void;
  people: readonly TreePerson[];
  fields: FilterFields;
}) {
  const t = useTranslations("components.clients.tree");
  const picId = useId();
  const statusId = useId();
  const sourceId = useId();
  const brandId = useId();
  const fromId = useId();
  const toId = useId();
  const closedId = useId();
  const label = (id: string, text: string) => (
    <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-os-muted">
      {text}
    </label>
  );
  return (
    <div className="space-y-3">
      {fields.customer && <div>{fields.customer.picker}</div>}
      {fields.brands && (
        <div>
          {label(brandId, t("nhanHang"))}
          <CustomSelect
            id={brandId}
            size="sm"
            value={value.brandId}
            onChange={(v) => set({ brandId: v })}
            options={[{ value: "", label: t("tatCaNhan") }, ...fields.brands.map((b) => ({ value: b.id, label: b.label }))]}
          />
        </div>
      )}
      {fields.dates && (
        <div className="grid grid-cols-2 gap-3">
          <div>
            {label(fromId, t("tuNgay"))}
            <DmyDatePicker id={fromId} value={value.from} onChange={(v) => set({ from: v as WorkTreeFilter["from"] })} placeholder={t("dinhDangNgay")} clearLabel={t("boNgay")} />
          </div>
          <div>
            {label(toId, t("denNgay"))}
            <DmyDatePicker id={toId} value={value.to} onChange={(v) => set({ to: v as WorkTreeFilter["to"] })} placeholder={t("dinhDangNgay")} clearLabel={t("boNgay")} />
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          {label(picId, t("pic"))}
          <CustomSelect
            id={picId}
            size="sm"
            value={value.pic}
            onChange={(v) => set({ pic: v })}
            options={[{ value: "", label: t("tatCaPic") }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </div>
        <div>
          {label(statusId, t("trangThai"))}
          <CustomSelect
            id={statusId}
            size="sm"
            value={value.status}
            onChange={(v) => set({ status: v as WorkTreeFilter["status"] })}
            options={[{ value: "", label: t("tatCaTrangThai") }, ...TREE_STATUS_OPTIONS.map((s) => ({ value: s, label: t(`status.${s}`) }))]}
          />
        </div>
      </div>
      {fields.source && (
        <div>
          {label(sourceId, t("nguonTangTruong"))}
          <CustomSelect
            id={sourceId}
            size="sm"
            value={value.source}
            onChange={(v) => set({ source: v as WorkTreeFilter["source"] })}
            options={[{ value: "", label: t("tatCaNguon") }, ...GROWTH_SOURCES.map((s) => ({ value: s, label: GROWTH_SOURCE_LABEL[s] }))]}
          />
        </div>
      )}
      <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-os-line-soft px-3 py-2">
        <span id={closedId} className="text-[13px] text-os-ink">
          {t("hienDaXong")}
        </span>
        <Switch checked={value.showClosed} onChange={(v) => set({ showClosed: v })} aria-labelledby={closedId} />
      </div>
    </div>
  );
}

// ---------- Danh sách việc ----------

export function WorkList({
  spaceId,
  rows,
  today,
  showSource,
  sourceLinks,
}: {
  spaceId: string;
  rows: readonly WorkListRow[];
  today: Ymd;
  /** Hiện chip Nguồn tăng trưởng. */
  showSource: boolean;
  /** Chip nguồn bấm được (mở tab Vận hành thương mại) — CEO, Manager, Staff; Finance không. */
  sourceLinks: boolean;
}) {
  return (
    <ul className="divide-y divide-os-line-soft overflow-hidden rounded-xl border border-os-line bg-os-surface" data-work-list>
      {rows.map((row) => (
        <WorkRow key={row.task.id} row={row} spaceId={spaceId} today={today} showSource={showSource} sourceLinks={sourceLinks} />
      ))}
    </ul>
  );
}

function WorkRow({ row, spaceId, today, showSource, sourceLinks }: { row: WorkListRow; spaceId: string; today: Ymd; showSource: boolean; sourceLinks: boolean }) {
  const t = useTranslations("components.clients.tree");
  const { task, dimmed } = row;
  // Việc chính chỉ hiện vì có việc con khớp → mở sẵn việc con.
  const [expanded, setExpanded] = useState(dimmed);
  const subsId = useId();
  const href = workItemHref(task.spaceId || spaceId, task.id);
  const source = showSource ? task.source : null;
  const meta = [row.brand?.name, row.project?.name, task.code].filter(Boolean).join(" · ");
  return (
    <li>
      <div className={cn("relative flex items-start gap-2.5 px-3 py-2.5 hover:bg-os-page", dimmed && "opacity-55")}>
        <StatusDot status={task.status} className="mt-[7px]" />
        <div className="min-w-0 flex-1">
          <Link href={href} className={cn("line-clamp-2 break-words text-[14px] font-medium leading-5 text-os-ink after:absolute after:inset-0 after:content-['']", FOCUS)}>
            {task.title}
          </Link>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 text-[12px] leading-4 text-os-muted">
            {meta && <span className="min-w-0 truncate">{meta}</span>}
            {source && <span className="md:hidden">· {GROWTH_SOURCE_LABEL[source]}</span>}
            {task.subtasks.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-controls={subsId}
                className={cn("relative z-[1] inline-flex items-center gap-0.5 rounded font-medium text-os-accent-ink hover:underline", FOCUS)}
              >
                <ChevronRight size={12} aria-hidden className={cn("transition-transform", expanded && "rotate-90")} />
                {t("soViecCon", { n: task.subtasks.length })}
              </button>
            )}
          </div>
        </div>
        <Due due={task.due} overdue={row.overdue} />
        <Pic person={task.assignee} />
        {showSource && (
          <span className="hidden w-[132px] shrink-0 justify-end md:flex">{source && <SourceChip spaceId={spaceId} source={source} link={sourceLinks} />}</span>
        )}
      </div>
      {expanded && task.subtasks.length > 0 && (
        <ul id={subsId} className="border-t border-os-line-soft bg-os-page/50">
          {task.subtasks.map((sub) => (
            <SubtaskRow key={sub.id} sub={sub} href={href} today={today} showSource={showSource} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Việc con: thụt lề, chữ nhỏ hơn; bấm mở việc chính (việc con nằm trong chi tiết việc chính). */
function SubtaskRow({ sub, href, today, showSource }: { sub: TreeSubtask; href: string; today: Ymd; showSource: boolean }) {
  return (
    <li className="relative flex items-start gap-2.5 py-2 pl-8 pr-3 hover:bg-os-page">
      <StatusDot status={sub.status} className="mt-[6px]" />
      <div className="min-w-0 flex-1">
        <Link href={href} className={cn("line-clamp-2 break-words text-[13px] leading-5 text-os-ink after:absolute after:inset-0 after:content-['']", FOCUS)}>
          {sub.title}
        </Link>
        {sub.code && <p className="text-[11px] leading-4 text-os-muted">{sub.code}</p>}
      </div>
      <Due due={sub.due} overdue={isOverdue(sub, today)} />
      <Pic person={sub.assignee} />
      {showSource && <span aria-hidden className="hidden w-[132px] shrink-0 md:block" />}
    </li>
  );
}

function StatusDot({ status, className }: { status: string; className?: string }) {
  const t = useTranslations("components.clients.tree");
  const label = t.has(`status.${status}`) ? t(`status.${status}`) : status;
  return (
    <span title={label} className={cn("inline-flex shrink-0", className)}>
      <span aria-hidden className={cn("size-2 rounded-full", statusDot(status))} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

function Due({ due, overdue }: { due: string | null; overdue: boolean }) {
  const t = useTranslations("components.clients.tree");
  return (
    <span className={cn("w-11 shrink-0 pt-0.5 text-right text-[12px] tabular-nums", overdue ? "font-semibold text-os-danger" : "text-os-muted")}>
      {due ? (
        <>
          <span className="sr-only">{overdue ? t("hanTre") : t("han")} </span>
          {ddmm(due)}
        </>
      ) : (
        <span aria-hidden>—</span>
      )}
    </span>
  );
}

function Pic({ person }: { person: TreePerson | null }) {
  const t = useTranslations("components.clients.tree");
  if (!person) {
    return (
      <span title={t("chuaGiao")} className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-os-line">
        <span className="sr-only">{t("chuaGiao")}</span>
      </span>
    );
  }
  return (
    <UserAvatar
      name={person.name}
      title={person.name}
      className={cn("size-6 rounded-full text-[10px] font-semibold", personColor(person.id).fill)}
    >
      <span className="sr-only">{t("picLa", { name: person.name })}</span>
    </UserAvatar>
  );
}

function SourceChip({ spaceId, source, link }: { spaceId: string; source: GrowthSource; link: boolean }) {
  const label = GROWTH_SOURCE_LABEL[source];
  const cls = "relative z-[1] inline-flex max-w-full items-center rounded-full bg-os-accent-soft px-2 py-0.5 text-[12px] font-medium text-os-accent-ink";
  return link ? (
    <Link href={commerceTabHref(spaceId, source)} className={cn(cls, "hover:underline", FOCUS)}>
      <span className="truncate">{label}</span>
    </Link>
  ) : (
    <span className={cls}>
      <span className="truncate">{label}</span>
    </span>
  );
}
