"use client";

import Link from "next/link";
import { useCallback, useId, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { Switch } from "@/components/ui/switch";
import { MobileSheet } from "@/components/mobile/mobile-ui";
import { OS_INPUT_CLASS } from "@/components/os/os-ui";
import { TaskListRow, TaskRowList } from "@/components/task-row/task-list-row";
import { useTaskRowActions, useTaskRowClock, type TaskRowActions } from "@/components/task-row/use-task-row-actions";
import { workItemHref } from "@/lib/search/global-search-model";
import { commerceTabHref } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCES, GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import type { TaskRowItem } from "@/lib/task-row/task-row-model";
import {
  TREE_STATUS_OPTIONS,
  type TreePerson,
  type TreeSubtask,
  type WorkListRow,
  type WorkTreeFilter,
} from "@/lib/crm/clients-work-tree-model";
import type { Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";

// Thanh lọc + danh sách việc dùng chung của tab "Danh mục việc" và "Vận hành thương mại" (OGS-247 → thiết kế lại gọn ở OGS-277).
//  - Thanh lọc: 1 ô tìm + nút "Lọc" (mở tấm lọc: Khách hàng / Nhãn hàng / Từ–Đến ngày tuỳ tab, PIC, Trạng thái, Nguồn tăng trưởng, công tắc
//    "Hiện việc đã xong / đã huỷ", OGS-306: "Hiện việc đã lưu trữ", Xoá lọc). Bộ lọc đang bật hiện thành chip, × trên chip bỏ đúng bộ lọc đó.
//  - Danh sách phẳng (đã xếp ở buildWorkList): OGS-306 — dòng việc dùng chung với Việc của tôi (src/components/task-row): ô tick · tên 1 dòng ·
//    "Nhãn · Dự án" + mã chữ nhỏ · hạn + chấm ưu tiên; trượt trái / ⋯ → Sửa / Lưu trữ / Xoá. Chip nguồn + nút "n việc con" ở cuối dòng phụ (nằm
//    trên lớp phủ mở việc). Chip Nguồn tăng trưởng chỉ ở tab Tất cả của Vận hành thương mại (OGS-304); Finance → chip không bấm được.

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
  const tRow = useTranslations("components.taskRow");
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
  if (value.showArchived) chips.push({ key: "archived", label: tRow("hienDaLuuTru"), onRemove: () => set({ showArchived: false }) });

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
  const archivedId = useId();
  const tRow = useTranslations("components.taskRow");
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
      {/* OGS-306: việc người xem đã lưu trữ (riêng từng người) — mặc định ẩn. */}
      <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-os-line-soft px-3 py-2">
        <span id={archivedId} className="text-[13px] text-os-ink">
          {tRow("hienDaLuuTru")}
        </span>
        <Switch checked={value.showArchived} onChange={(v) => set({ showArchived: v })} aria-labelledby={archivedId} />
      </div>
    </div>
  );
}

// ---------- Danh sách việc ----------

/** Dòng việc dùng chung (OGS-306) của 1 việc chính — dòng phụ: Nhãn · Dự án (+ mã việc chữ nhỏ). */
function taskItem(row: WorkListRow, spaceId: string): TaskRowItem {
  const { task } = row;
  return {
    kind: "item",
    id: task.id,
    workItemId: task.id,
    spaceId: task.spaceId || spaceId,
    key: task.code || null,
    title: task.title,
    status: task.status as WorkItemStatus,
    priority: task.priority ?? "MEDIUM",
    deadline: task.due,
    deadlineTime: task.deadlineTime ?? null,
    deadlineFromParent: false,
    subtitle: [row.brand?.name, row.project?.name].filter(Boolean).join(" · ") || null,
    typeName: task.typeName ?? null,
    archived: task.archived === true,
    canDelete: task.canDelete === true,
    rolloverCount: task.rolloverCount ?? 0,
    waiting: task.waiting ?? null,
  };
}

function subtaskItem(sub: TreeSubtask, parent: TaskRowItem): TaskRowItem {
  return {
    kind: "subtask",
    id: sub.id,
    workItemId: parent.id,
    spaceId: parent.spaceId,
    key: sub.code || null,
    title: sub.title,
    status: sub.status as WorkItemStatus,
    priority: sub.priority ?? "MEDIUM",
    deadline: sub.due,
    deadlineTime: null,
    deadlineFromParent: false,
    subtitle: sub.assignee?.name ?? null,
    typeName: null,
    archived: sub.archived === true,
    canDelete: sub.canDelete === true,
    rolloverCount: sub.rolloverCount ?? 0,
  };
}

/**
 * OGS-306: mỗi việc 1 dòng dùng chung với Việc của tôi (src/components/task-row) — ô tick · tên · Nhãn · Dự án + mã · hạn + chấm ưu tiên; trượt
 * trái (điện thoại) / ⋯ (máy tính) → Sửa / Lưu trữ / Xoá. Việc con thụt lề dưới việc chính (mở / thu bằng nút "n việc con"), cũng tick / trượt
 * được. `data` = dữ liệu máy chủ (đổi khi tải lại) · `showArchived` = công tắc "Hiện việc đã lưu trữ" của bộ lọc.
 */
export function WorkList({
  spaceId,
  rows,
  showSource,
  sourceLinks,
  data,
  showArchived,
  expandSubtasks = false,
}: {
  spaceId: string;
  rows: readonly WorkListRow[];
  /** Hiện chip Nguồn tăng trưởng. */
  showSource: boolean;
  /** Chip nguồn bấm được (mở tab Vận hành thương mại) — CEO, Manager, Staff; Finance không. */
  sourceLinks: boolean;
  data: unknown;
  showArchived: boolean;
  /** OGS-358: mở sẵn việc con (đang lọc Trạng thái — việc con khớp hiện ngay). */
  expandSubtasks?: boolean;
}) {
  const router = useRouter();
  const { now, today } = useTaskRowClock();
  const onOpen = useCallback((r: TaskRowItem) => router.push(workItemHref(r.spaceId, r.workItemId)), [router]);
  const watchIds = useMemo(() => rows.flatMap((r) => [r.task.id, ...r.task.subtasks.map((sub) => sub.id)]), [rows]);
  const actions = useTaskRowActions({ data, onOpen, watchIds });
  return (
    <>
      <TaskRowList>
        {rows.map((row) => {
          const item = taskItem(row, spaceId);
          if (!actions.shown(item, showArchived)) return null;
          return (
            <WorkRow
              key={row.task.id}
              row={row}
              item={actions.view(item)}
              actions={actions}
              showArchived={showArchived}
              spaceId={spaceId}
              today={today}
              now={now}
              showSource={showSource}
              sourceLinks={sourceLinks}
              expand={expandSubtasks}
            />
          );
        })}
      </TaskRowList>
      {actions.dialogs}
    </>
  );
}

function WorkRow({
  row,
  item,
  actions,
  showArchived,
  spaceId,
  today,
  now,
  showSource,
  sourceLinks,
  expand = false,
}: {
  row: WorkListRow;
  item: TaskRowItem;
  actions: TaskRowActions;
  showArchived: boolean;
  spaceId: string;
  today: Ymd;
  now: Date;
  showSource: boolean;
  sourceLinks: boolean;
  expand?: boolean;
}) {
  const t = useTranslations("components.clients.tree");
  const { task, dimmed } = row;
  // Việc chính chỉ hiện vì có việc con khớp (hoặc đang lọc Trạng thái — OGS-358) → mở sẵn việc con.
  const [expanded, setExpanded] = useState(dimmed || expand);
  const href = workItemHref(item.spaceId, task.id);
  const source = showSource ? task.source : null;
  const subs = task.subtasks.map((s) => subtaskItem(s, item)).filter((s) => actions.shown(s, showArchived));
  const meta = (
    <>
      {source && <SourceChip spaceId={spaceId} source={source} link={sourceLinks} />}
      {subs.length > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={cn("relative z-[1] inline-flex shrink-0 items-center gap-0.5 rounded font-medium text-os-accent-ink hover:underline", FOCUS)}
        >
          <ChevronRight size={12} aria-hidden className={cn("transition-transform", expanded && "rotate-90")} />
          {t("soViecCon", { n: subs.length })}
        </button>
      )}
    </>
  );
  return (
    <>
      <TaskListRow
        row={item}
        today={today}
        now={now}
        href={href}
        complete={actions.complete(item)}
        controls={actions.controls}
        meta={meta}
        dimmed={dimmed}
      />
      {expanded &&
        subs.map((sub) => {
          const shown = actions.view(sub);
          return (
            <TaskListRow
              key={sub.id}
              row={shown}
              today={today}
              now={now}
              href={href}
              complete={actions.complete(shown)}
              controls={actions.controls}
              nested
            />
          );
        })}
    </>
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
