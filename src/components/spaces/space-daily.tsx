"use client";

// Bảng việc hằng ngày của space (tab Daily — OGS-20). Danh sách đã chọn + sắp ở server (lib/daily-view-model.ts); ở đây: lọc Người phụ
// trách (URL ?manager= như Backlog), sửa trên dòng bằng updateWorkItem (như Backlog), xoá theo luồng xoá của Backlog
// (getWorkItemDeleteInfo → hộp xác nhận → deleteWorkItemWithRelations). Quyền: nút / ô theo quyền của space, server kiểm lại.

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { updateWorkItem } from "@/actions/work-items";
import { getWorkItemDeleteInfo } from "@/actions/work-item-delete";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { FilterAvatar } from "@/components/filters/assignee-avatar-filter";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import type { MultiSelectOption } from "@/components/filters/multi-select-menu";
import { useFormat } from "@/components/i18n/use-format";
import { useSpaceCanOn, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { TaskCode } from "@/components/spaces/task-fields/task-code";
import { useWorkItemDeleteDialog } from "@/components/spaces/work-item-actions-menu";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useBacklogFilters } from "@/hooks/use-backlog-filters";
import { actionErrorMessage } from "@/lib/action-error";
import { collectManagers, NO_ASSIGNEE, type BacklogFilters } from "@/lib/backlog-filter";
import { effectiveDeadline, parseVnDateTimeInput, toVnDateTimeInput } from "@/lib/crm/customer-work-model";
import { dailyEmptyState, dailyPointValues, isDailyOverdue, matchesDailyManagers, parseEstimateInput, DAILY_ESTIMATE_MAX } from "@/lib/daily-view-model";
import { humansOnly } from "@/lib/people-options";
import { withCurrentPerson } from "@/lib/system-users";
import { legacyCode } from "@/lib/work-item-task-code";
import { statusBadge, statusDot, WORK_ITEM_STATUSES } from "@/lib/work-item-status";

interface Person { id: string; name: string; avatarUrl?: string | null }
interface Member extends Person { isAgent?: boolean }

/** 1 dòng của bảng Daily (server đã chọn + sắp; ngày giờ dạng ISO). */
export interface DailyItem extends ItemOwners {
  id: string;
  title: string;
  status: string;
  priority: string;
  points: number;
  estimate: number | null;
  /** Ô Hạn (ngày) — ISO UTC-midnight. */
  deadline: string | null;
  /** Hạn (ngày giờ) — OGS-61. */
  deadlineAt: string | null;
  blockedReason: string | null;
  taskNumber: number | null;
  taskCode: string | null;
  workItemType: { id: string; name: string; icon: string; color: string } | null;
  manager: Person | null;
}

const PRIORITIES = [
  { value: "HIGH", icon: "↑", color: "text-red-500" },
  { value: "MEDIUM", icon: "=", color: "text-amber-500" },
  { value: "LOW", icon: "↓", color: "text-blue-400" },
] as const;

const CELL_TRIGGER = "inline-flex max-w-full items-center gap-1 rounded-md px-1.5 py-1 text-[12px] transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:cursor-default disabled:hover:bg-transparent";

export function SpaceDaily({ items, members, spaceId, spaceKey, currentUserId, initialFilters, nowIso }: {
  items: DailyItem[];
  members: Member[];
  spaceId: string;
  spaceKey: string;
  currentUserId: string | null;
  initialFilters?: BacklogFilters;
  /** Giờ server lúc tải trang — tô đỏ hạn quá (cùng mốc với lúc chọn việc, không lệch giữa server / trình duyệt). */
  nowIso: string;
}) {
  const t = useTranslations("components.spaces.spaceDaily");
  const tlWorkItem = useTranslations("common.workItem");
  const router = useRouter();
  const now = useMemo(() => new Date(nowIso), [nowIso]);

  const { filters, setFilter, clearFilters } = useBacklogFilters(initialFilters, currentUserId);
  const managers = filters.managers;
  const shown = useMemo(() => items.filter((item) => matchesDailyManagers(item, managers)), [items, managers]);
  const empty = dailyEmptyState(items.length, shown.length);

  const managerPeople = useMemo(() => collectManagers(items, currentUserId), [items, currentUserId]);
  const managerOptions = useMemo<MultiSelectOption[]>(() => [
    { value: NO_ASSIGNEE, label: t("chuaChon") },
    ...managerPeople.map((p) => ({ value: p.id, label: p.id === currentUserId ? t("toi", { name: p.name }) : p.name, leading: <FilterAvatar person={p} size={20} /> })),
  ], [managerPeople, currentUserId, t]);
  const onlyMine = currentUserId !== null && managers.length === 1 && managers[0] === currentUserId;

  // Người phụ trách = người thật (như ô ở panel việc); server kiểm lại.
  const humans = useMemo(() => humansOnly(members), [members]);

  // Lỗi sửa / xoá (mất quyền, việc đã bị xoá ở chỗ khác…) → báo lỗi rồi tải lại danh sách.
  const refresh = useCallback(() => router.refresh(), [router]);
  const fail = useCallback((err: unknown, fallback: string) => {
    toast.error(actionErrorMessage(err, fallback));
    router.refresh();
  }, [router]);
  const { request: requestDelete, dialog: deleteDialog } = useWorkItemDeleteDialog(refresh, refresh);

  const save = useCallback(async (id: string, data: Record<string, unknown>) => {
    try {
      await updateWorkItem(id, data);
      router.refresh();
    } catch (err) { fail(err, t("khongLuuDuoc")); }
  }, [router, fail, t]);

  const askDelete = useCallback(async (id: string) => {
    try {
      const info = await getWorkItemDeleteInfo(id);
      if (info.canDelete) requestDelete(info);
      else toast.error(info.deniedReason ?? t("khongCoQuyenXoa"));
    } catch (err) { fail(err, t("khongKiemTraDuocQuyen")); }
  }, [requestDelete, fail, t]);

  return (
    <div className="space-y-3">
      <div role="search" aria-label={t("locBang")}
        className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/60 bg-white px-3 py-2 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <MultiSelectFilter label={tlWorkItem("MANAGER_LABEL")} options={managerOptions} selected={managers}
          onChange={(v) => setFilter("managers", v)} searchPlaceholder={t("timNguoi")} />
        {currentUserId && (
          <button type="button" aria-pressed={onlyMine} onClick={() => setFilter("managers", onlyMine ? [] : [currentUserId])}
            className={`h-8 whitespace-nowrap rounded-md px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${onlyMine ? "bg-blue-600 text-white hover:bg-blue-700" : "text-slate-600 hover:bg-slate-100"}`}>
            {t("cuaToi")}
          </button>
        )}
        {managers.length > 0 && (
          <button type="button" onClick={clearFilters}
            className="rounded-md px-2 py-1 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500">
            {t("xoaBoLoc")}
          </button>
        )}
        <span className="ml-auto text-[12px] text-slate-500 tabular-nums">
          {managers.length > 0 ? t("soViecLoc", { shown: shown.length, total: items.length }) : t("soViec", { total: items.length })}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.06)]">
        <table className="w-full min-w-[880px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-3 py-2">{t("cotTenViec")}</th>
              <th scope="col" className="w-[120px] px-2 py-2">{t("cotTrangThai")}</th>
              <th scope="col" className="w-[96px] px-2 py-2 text-right">{t("cotUocTinh")}</th>
              <th scope="col" className="w-[150px] px-2 py-2">{t("cotHan")}</th>
              <th scope="col" className="w-[72px] px-2 py-2 text-center">{t("cotDiem")}</th>
              <th scope="col" className="w-[96px] px-2 py-2">{t("cotUuTien")}</th>
              <th scope="col" className="w-[180px] px-2 py-2">{t("cotNguoiPhuTrach")}</th>
              <th scope="col" className="w-[48px] px-2 py-2"><span className="sr-only">{t("cotXoa")}</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <DailyRow key={item.id} item={item} spaceId={spaceId} spaceKey={spaceKey} humans={humans} now={now}
                onSave={save} onDelete={askDelete} />
            ))}
          </tbody>
        </table>
        {empty && (
          <p className="px-4 py-10 text-center text-[13px] text-slate-500">{empty === "empty" ? t("chuaCoViec") : t("khongCoViecKhop")}</p>
        )}
      </div>
      {deleteDialog}
    </div>
  );
}

function DailyRow({ item, spaceId, spaceKey, humans, now, onSave, onDelete }: {
  item: DailyItem;
  spaceId: string;
  spaceKey: string;
  humans: readonly Member[];
  now: Date;
  onSave: (id: string, data: Record<string, unknown>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const t = useTranslations("components.spaces.spaceDaily");
  const tlWorkStatus = useTranslations("common.workStatus");
  const tlPriority = useTranslations("common.priority");
  const fmt = useFormat();
  const canOn = useSpaceCanOn(spaceId);
  const canEdit = canOn("issue.edit", item);
  const canDelete = canOn("issue.delete", item);
  const [editing, setEditing] = useState<"estimate" | "deadline" | null>(null);
  const [blockedOpen, setBlockedOpen] = useState(false);

  const overdue = isDailyOverdue(item, now);
  const due = effectiveDeadline(item);
  const deadlineText = item.deadlineAt
    ? `${fmt.dayMonth(item.deadlineAt)} ${fmt.time(item.deadlineAt)}`
    : item.deadline ? fmt.dayMonth(item.deadline) : null;

  const statusOptions = useMemo<CustomSelectOption[]>(() => WORK_ITEM_STATUSES.map((s) => ({
    value: s, label: tlWorkStatus(s), leading: <span className={`h-2 w-2 rounded-full ${statusDot(s)}`} />,
  })), [tlWorkStatus]);
  const priorityOptions = useMemo<CustomSelectOption[]>(() => PRIORITIES.map((p) => ({
    value: p.value, label: tlPriority(p.value), leading: <span className={`w-3 text-center text-[14px] font-bold ${p.color}`}>{p.icon}</span>,
  })), [tlPriority]);
  const pointOptions = useMemo<CustomSelectOption[]>(
    () => dailyPointValues(item.points).map((v) => ({ value: String(v), label: v === 0 ? t("khongDiem") : String(v) })),
    [item.points, t],
  );
  const managerOptions = useMemo<CustomSelectOption[]>(() => [
    { value: "", label: t("chuaChon") },
    ...withCurrentPerson(humans, item.manager).map((m) => ({
      value: m.id, label: m.name,
      leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white" />,
    })),
  ], [humans, item.manager, t]);
  const priority = PRIORITIES.find((p) => p.value === item.priority);

  function saveEstimate(text: string) {
    setEditing(null);
    const hours = parseEstimateInput(text);
    if (hours === undefined) { toast.error(t("uocTinhKhongHopLe", { max: DAILY_ESTIMATE_MAX })); return; }
    if (hours === (item.estimate ?? null)) return;
    void onSave(item.id, { estimate: hours });
  }

  function saveDeadline(text: string) {
    setEditing(null);
    const at = parseVnDateTimeInput(text);
    if (at === undefined) { toast.error(t("hanKhongHopLe")); return; }
    // Không đổi gì (kể cả việc chỉ có ngày: ô mở sẵn 23:59 của ngày đó) → không lưu.
    if ((at?.getTime() ?? null) === (due?.getTime() ?? null)) return;
    void onSave(item.id, { deadlineAt: at ? at.toISOString() : null });
  }

  return (
    <tr className="group border-b border-slate-100 last:border-b-0 hover:bg-slate-50/60">
      <td className="px-3 py-1.5">
        <Link href={`/spaces/${spaceId}/work-items/${item.id}`} className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-slate-800 hover:text-blue-600">
          <WorkItemTypeIcon type={item.workItemType} size={14} />
          <TaskCode taskCode={item.taskCode} legacy={legacyCode(spaceKey, item.taskNumber)} className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-600" />
          <span className="min-w-0 truncate" title={item.title}>{item.title}</span>
        </Link>
      </td>

      <td className="px-2 py-1.5">
        <BlockedReasonDialog open={blockedOpen} initialReason={item.blockedReason ?? ""} onCancel={() => setBlockedOpen(false)}
          onConfirm={(reason) => { setBlockedOpen(false); void onSave(item.id, { status: "BLOCKED", blockedReason: reason }); }} />
        <CustomSelect value={item.status} options={statusOptions} disabled={!canEdit} aria-label={t("cotTrangThai")}
          onChange={(v) => { if (v === item.status) return; if (v === "BLOCKED") setBlockedOpen(true); else void onSave(item.id, { status: v }); }}
          triggerClassName={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold disabled:cursor-default ${statusBadge(item.status)}`}
          triggerContent={<span title={item.status === "BLOCKED" && item.blockedReason ? item.blockedReason : undefined}>{tlWorkStatus(item.status)}</span>} />
      </td>

      <td className="px-2 py-1.5 text-right">
        {editing === "estimate" ? (
          <input type="text" inputMode="decimal" autoFocus defaultValue={item.estimate ?? ""} aria-label={t("cotUocTinh")}
            className="h-7 w-[64px] rounded border border-blue-400 bg-white px-1.5 text-right text-[12px] text-slate-700 focus:outline-none"
            onBlur={(e) => saveEstimate(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} />
        ) : (
          <button type="button" disabled={!canEdit} onClick={() => setEditing("estimate")} aria-label={t("suaUocTinh")}
            className={`${CELL_TRIGGER} justify-end tabular-nums text-slate-600`}>
            {item.estimate ? fmt.number(item.estimate) : <span className="text-slate-300">—</span>}
          </button>
        )}
      </td>

      <td className="px-2 py-1.5">
        {editing === "deadline" ? (
          <input type="datetime-local" autoFocus defaultValue={toVnDateTimeInput(due)} aria-label={t("cotHan")}
            className="h-7 w-[180px] rounded border border-blue-400 bg-white px-1.5 text-[12px] text-slate-700 focus:outline-none"
            onBlur={(e) => saveDeadline(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} />
        ) : (
          <button type="button" disabled={!canEdit} onClick={() => setEditing("deadline")} aria-label={t("suaHan")}
            title={overdue ? t("quaHan") : undefined}
            className={`${CELL_TRIGGER} tabular-nums ${overdue ? "bg-red-50 font-semibold text-red-600 hover:bg-red-100" : "text-slate-600"}`}>
            {deadlineText ?? <span className="text-slate-300">—</span>}
            {overdue && <span className="sr-only"> · {t("quaHan")}</span>}
          </button>
        )}
      </td>

      <td className="px-2 py-1.5 text-center">
        <CustomSelect value={String(item.points)} options={pointOptions} disabled={!canEdit} aria-label={t("cotDiem")} menuMinWidth={96}
          onChange={(v) => { if (Number(v) !== item.points) void onSave(item.id, { points: Number(v) }); }}
          triggerClassName="inline-flex h-[22px] min-w-[28px] items-center justify-center rounded-full bg-slate-100 px-2 text-[11px] font-bold text-slate-600 hover:bg-blue-100 hover:text-blue-600 disabled:cursor-default disabled:hover:bg-slate-100 disabled:hover:text-slate-600"
          triggerContent={item.points || "—"} />
      </td>

      <td className="px-2 py-1.5">
        <CustomSelect value={item.priority} options={priorityOptions} disabled={!canEdit} aria-label={t("cotUuTien")} menuMinWidth={140}
          onChange={(v) => { if (v !== item.priority) void onSave(item.id, { priority: v }); }}
          triggerClassName={CELL_TRIGGER}
          triggerContent={<>
            <span className={`text-[14px] font-bold ${priority?.color ?? "text-slate-300"}`} aria-hidden>{priority?.icon ?? "—"}</span>
            <span className="text-slate-600">{tlPriority(item.priority)}</span>
          </>} />
      </td>

      <td className="px-2 py-1.5">
        <CustomSelect value={item.manager?.id ?? ""} options={managerOptions} disabled={!canEdit} aria-label={t("cotNguoiPhuTrach")} menuMinWidth={220}
          onChange={(v) => { if (v !== (item.manager?.id ?? "")) void onSave(item.id, { managerId: v || null }); }}
          triggerClassName={`${CELL_TRIGGER} min-w-0`}
          triggerContent={item.manager ? <>
            <UserAvatar name={item.manager.name} avatarUrl={item.manager.avatarUrl} className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white" />
            <span className="min-w-0 truncate text-slate-700">{item.manager.name}</span>
          </> : <span className="text-slate-400">{t("chuaChon")}</span>} />
      </td>

      <td className="px-2 py-1.5 text-center">
        {canDelete && (
          <button type="button" onClick={() => void onDelete(item.id)} aria-label={t("xoaViec", { title: item.title })} title={t("cotXoa")}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-red-500">
            <Trash2 size={14} strokeWidth={2} />
          </button>
        )}
      </td>
    </tr>
  );
}
