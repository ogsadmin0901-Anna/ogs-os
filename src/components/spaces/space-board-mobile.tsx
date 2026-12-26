"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { Switch } from "@/components/ui/switch";
import { UserAvatar } from "@/components/ui/user-avatar";
import { MobileSheet } from "@/components/mobile/mobile-ui";
import { MobileSearchBar, type MobileFilterChip } from "@/components/my-tasks/my-tasks-mobile-filters";
import { WorkStageChip } from "@/components/spaces/work-stage-chip";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { STATUS_DOT, isClosedStatus, isWorkStatus } from "@/lib/work-item-status";
import type { WorkStageTone } from "@/lib/work-stage-model";
import {
  UNASSIGNED_LANE,
  defaultStatusCollapsed,
  groupByPerson,
  groupByStatus,
  isCollapsed,
  moveTargets,
  personGroupKey,
  statusGroupKey,
} from "@/lib/board-mobile-model";

// OGS-281 — tab Bảng trên điện thoại (≤ 768px; SpaceBoard chọn bản này theo BOARD_MOBILE_QUERY). Không kéo thả: các nhóm trạng thái thu
// gọn được (có số việc; Hoàn thành / Hủy / nhóm rỗng mặc định thu gọn), mỗi việc 1 dòng kiểu Việc của tôi (OGS-278): ô tick · tên 1 dòng
// cắt … · chấm ưu tiên · giai đoạn AI · avatar · menu ⋯ (Chuyển sang… các trạng thái khác). Bật "Chia theo người" → nhóm ngoài là từng
// người (Chưa giao cuối), dòng có thêm chấm trạng thái. Ô tìm + nút Lọc (tấm kéo lên) + chip bộ lọc đang bật — dùng lại của OGS-278.
// Luật thuần: src/lib/board-mobile-model.ts.

export interface BoardMobileItem {
  id: string;
  title: string;
  status: string;
  priority: string;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  workStage?: { label: string; tone: WorkStageTone; hint?: string } | null;
  workItemType?: { name: string } | null;
  atRisk?: boolean;
  riskNote?: string | null;
}

interface Member { id: string; name: string; avatarUrl?: string | null }

const PRIORITY_DOT: Record<string, string> = {
  CRITICAL: "bg-red-500",
  HIGH: "bg-orange-500",
  MEDIUM: "bg-amber-400",
  LOW: "bg-slate-300",
};
const PRIORITY_FILTERS = ["all", "HIGH", "MEDIUM", "LOW"] as const;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40";
const SHEET_BTN = cn(
  "inline-flex h-11 items-center justify-center rounded-lg border px-3 text-[14px] font-medium transition-colors",
  FOCUS,
);

const statusDot = (status: string) => (isWorkStatus(status) ? STATUS_DOT[status] : "bg-slate-300");

function SheetSection({ label, labelId, children }: { label: string; labelId?: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5 py-3 first:pt-1">
      <h3 id={labelId} className="text-[12px] font-medium text-os-muted">{label}</h3>
      {children}
    </section>
  );
}

function GroupHeader({
  collapsed,
  onToggle,
  count,
  children,
  groupKey,
}: {
  collapsed: boolean;
  onToggle: () => void;
  count: number;
  children: ReactNode;
  groupKey: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      data-board-mobile-group-toggle={groupKey}
      className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left", FOCUS)}
    >
      <ChevronRight size={16} aria-hidden className={cn("shrink-0 text-os-muted transition-transform", !collapsed && "rotate-90")} />
      <span className="flex min-w-0 flex-1 items-center gap-2 text-[14px] font-semibold text-os-ink">{children}</span>
      <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-os-page px-1.5 text-[12px] font-semibold tabular-nums text-os-muted">
        {count}
      </span>
    </button>
  );
}

export function SpaceBoardMobile<T extends BoardMobileItem>({
  items,
  statuses,
  statusLabel,
  spaceId,
  members,
  search,
  onSearch,
  filterAssignee,
  onFilterAssignee,
  filterPriority,
  onFilterPriority,
  swimlane,
  onSwimlane,
  kindSwitch,
  kindChip,
  onClearFilters,
  canClear,
  savingIds,
  onMove,
  renderTick,
  isAgent,
  before,
  toolbar = null,
}: {
  /** Việc đã lọc (ô tìm, người làm, ưu tiên, Người / Agent AI). */
  items: readonly T[];
  statuses: readonly string[];
  /** Tên trạng thái theo space (HR & FIN có tên riêng). */
  statusLabel: (status: string) => string;
  spaceId: string;
  members: readonly Member[];
  search: string;
  onSearch: (value: string) => void;
  filterAssignee: string;
  onFilterAssignee: (value: string) => void;
  filterPriority: string;
  onFilterPriority: (value: string) => void;
  swimlane: boolean;
  onSwimlane: (on: boolean) => void;
  /** Bộ chuyển Người / Agent AI / Tất cả (null = không hiện). */
  kindSwitch: ReactNode;
  /** Chip của bộ chuyển khi khác mặc định (null = không có). */
  kindChip: MobileFilterChip | null;
  onClearFilters: () => void;
  canClear: boolean;
  /** Việc đang lưu đổi trạng thái — dòng mờ, không bấm được. */
  savingIds: ReadonlySet<string>;
  onMove: (item: T, status: string) => void;
  renderTick: (item: T) => ReactNode;
  isAgent: (item: T) => boolean;
  /** Khối trạng thái màn (trống / không kết quả / câu rỗng Agent AI) — hiện dưới thanh lọc, thay danh sách khi có. */
  before?: ReactNode;
  /** OGS-284: thanh lọc chung của space Dự án — thay ô tìm + tấm Lọc riêng của bản này. */
  toolbar?: ReactNode;
}) {
  const t = useTranslations("components.spaces.spaceBoardMobile");
  const tBoard = useTranslations("components.spaces.spaceBoard");
  const tPriority = useTranslations("common.priority");
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<T | null>(null);
  const assigneeId = useId();
  const priorityId = useId();
  const swimlaneId = useId();

  const toggle = (key: string, current: boolean) => setOverrides((o) => ({ ...o, [key]: !current }));
  const priorityLabel = (p: string) => (["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(p) ? tPriority(p) : p);

  const statusGroups = useMemo(() => groupByStatus(items, statuses), [items, statuses]);
  const lanes = useMemo(() => (swimlane ? groupByPerson(items, statuses) : []), [items, statuses, swimlane]);
  const personOf = (id: string) => members.find((m) => m.id === id) ?? items.find((i) => i.assignee?.id === id)?.assignee ?? null;

  const chips: MobileFilterChip[] = [];
  if (filterAssignee !== "all") {
    chips.push({ key: "assignee", label: t("chipNguoiLam", { name: personOf(filterAssignee)?.name ?? tBoard("unknownPerson") }), onRemove: () => onFilterAssignee("all") });
  }
  if (filterPriority !== "all") {
    chips.push({ key: "priority", label: t("chipUuTien", { name: priorityLabel(filterPriority) }), onRemove: () => onFilterPriority("all") });
  }
  if (kindChip) chips.push(kindChip);
  if (swimlane) chips.push({ key: "swimlane", label: tBoard("swimlanes"), onRemove: () => onSwimlane(false) });

  function renderRow(item: T) {
    const saving = savingIds.has(item.id);
    const closed = isClosedStatus(item.status);
    const priority = priorityLabel(item.priority);
    return (
      <li
        key={item.id}
        aria-busy={saving || undefined}
        className={cn("relative flex min-h-[52px] items-center gap-2.5 bg-os-surface py-2 pl-3 pr-1 transition-opacity", saving && "pointer-events-none opacity-50")}
        data-board-mobile-row={item.id}
      >
        {/* Ô tick, avatar, ⋯ nằm trên lớp phủ mở việc (relative z-[1]). */}
        <span className="relative z-[1] flex shrink-0 items-center">{renderTick(item)}</span>
        {swimlane && (
          <span title={statusLabel(item.status)} className="inline-flex shrink-0">
            <span aria-hidden className={cn("size-2 rounded-full", statusDot(item.status))} />
            <span className="sr-only">{t("trangThaiAria", { name: statusLabel(item.status) })}</span>
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Link
            href={`/spaces/${spaceId}/work-items/${item.id}`}
            title={item.title}
            className={cn(
              "min-w-0 truncate text-[14px] font-medium leading-5 after:absolute after:inset-0 after:content-['']",
              closed ? "text-os-muted line-through decoration-slate-300" : "text-os-ink",
              FOCUS,
            )}
            data-board-mobile-open
          >
            {item.title}
          </Link>
          <span title={t("uuTienAria", { name: priority })} className="inline-flex shrink-0">
            <span aria-hidden className={cn("size-2 rounded-full", PRIORITY_DOT[item.priority] ?? "bg-slate-300")} />
            <span className="sr-only">{t("uuTienAria", { name: priority })}</span>
          </span>
          <span className="relative z-[1] inline-flex shrink-0"><RiskFlagBadge item={item} /></span>
          <WorkStageChip stage={item.workStage} />
        </div>
        {item.assignee && (
          <span className="relative z-[1] flex shrink-0 items-center gap-1">
            {isAgent(item) && <AiChip />}
            <UserAvatar
              name={item.assignee.name}
              avatarUrl={item.assignee.avatarUrl}
              title={item.assignee.name}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-[9px] font-bold text-slate-700"
            />
          </span>
        )}
        <button
          type="button"
          onClick={() => setMenuFor(item)}
          aria-haspopup="dialog"
          aria-label={t("thaoTacAria", { title: item.title })}
          className={cn("relative z-[1] inline-flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-os-muted hover:bg-os-page hover:text-os-ink", FOCUS)}
          data-board-mobile-menu
        >
          <MoreHorizontal size={18} aria-hidden />
        </button>
      </li>
    );
  }

  function renderList(list: readonly T[]) {
    if (list.length === 0) {
      return <p className="rounded-xl border border-dashed border-os-line px-3 py-3 text-center text-[13px] text-os-muted">{tBoard("noTasks")}</p>;
    }
    return (
      <ul className="divide-y divide-os-line-soft overflow-hidden rounded-xl border border-os-line bg-os-surface">
        {list.map(renderRow)}
      </ul>
    );
  }

  let body: ReactNode;
  if (before) body = before;
  else if (swimlane) {
    body = lanes.map((lane) => {
      const key = personGroupKey(lane.id);
      const collapsed = isCollapsed(key, false, overrides);
      const unassigned = lane.id === UNASSIGNED_LANE;
      const person = unassigned ? null : personOf(lane.id);
      const name = unassigned ? tBoard("unassigned") : (person?.name ?? tBoard("unknownPerson"));
      return (
        <section key={key} data-board-mobile-lane={lane.id}>
          <GroupHeader collapsed={collapsed} onToggle={() => toggle(key, collapsed)} count={lane.items.length} groupKey={key}>
            <UserAvatar
              name={name}
              avatarUrl={person?.avatarUrl ?? null}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-[9px] font-bold text-slate-700"
            />
            <span className="min-w-0 truncate">{name}</span>
            {lane.items[0] && !unassigned && isAgent(lane.items[0]) && <AiChip />}
          </GroupHeader>
          {!collapsed && renderList(lane.items)}
        </section>
      );
    });
  } else {
    body = statusGroups.map((group) => {
      const key = statusGroupKey(group.status);
      const collapsed = isCollapsed(key, defaultStatusCollapsed(group.status, group.items.length), overrides);
      return (
        <section key={key} data-board-mobile-group={group.status}>
          <GroupHeader collapsed={collapsed} onToggle={() => toggle(key, collapsed)} count={group.items.length} groupKey={key}>
            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", statusDot(group.status))} />
            <span className="min-w-0 truncate">{statusLabel(group.status)}</span>
          </GroupHeader>
          {!collapsed && renderList(group.items)}
        </section>
      );
    });
  }

  return (
    <div className="space-y-3" data-board-mobile>
      {toolbar ?? <MobileSearchBar search={search} onSearch={onSearch} chips={chips} onOpenFilters={() => setFilterOpen(true)} />}
      <div className="space-y-1">{body}</div>

      {filterOpen && (
        <MobileSheet title={t("boLoc")} onClose={() => setFilterOpen(false)}>
          <div className="divide-y divide-os-line-soft" data-board-mobile-filter-sheet>
            <SheetSection label={t("nguoiLam")} labelId={assigneeId}>
              <CustomSelect
                size="md"
                value={filterAssignee}
                onChange={onFilterAssignee}
                options={[{ value: "all", label: tBoard("allAssignees") }, ...members.map((m) => personOption(m))]}
                aria-labelledby={assigneeId}
                fullWidth
              />
            </SheetSection>
            <SheetSection label={t("uuTien")} labelId={priorityId}>
              <div role="radiogroup" aria-labelledby={priorityId} className="grid grid-cols-2 gap-1.5">
                {PRIORITY_FILTERS.map((p) => {
                  const on = filterPriority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => onFilterPriority(p)}
                      className={cn(SHEET_BTN, "h-10 text-[13px]", on ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page")}
                    >
                      {p === "all" ? tBoard("allPriorities") : priorityLabel(p)}
                    </button>
                  );
                })}
              </div>
            </SheetSection>
            {kindSwitch && <SheetSection label={t("nguoiHayAgent")}>{kindSwitch}</SheetSection>}
            <section className="flex items-center gap-3 py-3">
              <span id={swimlaneId} className="min-w-0 flex-1 text-[14px] font-medium text-os-ink">{tBoard("swimlanes")}</span>
              <Switch checked={swimlane} onChange={onSwimlane} aria-labelledby={swimlaneId} />
            </section>
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={onClearFilters}
              disabled={!canClear}
              className={cn(SHEET_BTN, "flex-1 border-os-line bg-os-surface text-os-ink disabled:opacity-50")}
            >
              {tBoard("clearFilters")}
            </button>
            <button
              type="button"
              onClick={() => setFilterOpen(false)}
              className={cn("inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-os-primary px-3 text-[14px] font-semibold text-white hover:bg-os-primary-hover", FOCUS)}
            >
              {t("xong")}
            </button>
          </div>
        </MobileSheet>
      )}

      {menuFor && (
        <MobileSheet title={menuFor.title} onClose={() => setMenuFor(null)}>
          <p className="pb-1 text-[12px] font-medium text-os-muted">{t("chuyenSang")}</p>
          <ul className="divide-y divide-os-line-soft" data-board-mobile-move>
            {moveTargets(menuFor.status, statuses).map((status) => (
              <li key={status}>
                <button
                  type="button"
                  onClick={() => {
                    const item = menuFor;
                    setMenuFor(null);
                    onMove(item, status);
                  }}
                  className={cn("flex min-h-12 w-full items-center gap-2.5 px-1 text-left text-[15px] text-os-ink hover:bg-os-page", FOCUS)}
                  data-board-mobile-move-to={status}
                >
                  <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", statusDot(status))} />
                  {statusLabel(status)}
                </button>
              </li>
            ))}
          </ul>
          <Link
            href={`/spaces/${spaceId}/work-items/${menuFor.id}`}
            className={cn(SHEET_BTN, "mt-3 w-full border-os-line bg-os-surface text-os-ink hover:bg-os-page")}
          >
            {t("moChiTiet")}
          </Link>
        </MobileSheet>
      )}
    </div>
  );
}
