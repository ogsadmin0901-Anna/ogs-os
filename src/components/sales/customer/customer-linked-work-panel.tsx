"use client";

// Tab "Dự án & Việc" của hồ sơ khách (OGS-61): bảng dự án + bảng task đã gắn khách (quan hệ dữ liệu thật, gắn được khác space),
// 3 nút Gắn dự án có sẵn · Gắn task có sẵn · Tạo task, bộ lọc Hôm nay · Quá hạn · Chưa giao · Đã xong (GMT+7), đổi trạng thái / hạn
// ngay trong bảng (sửa đúng task gốc — server gọi updateWorkItem). Người không có quyền sửa ở space gốc chỉ thấy chữ + link bản gốc.
// OGS-58: bộ lọc nằm trên URL (?due=, useUrlState — đổi lọc không thêm bước lịch sử) để thẻ Tổng quan (?tab=work&due=soon|overdue)
// mở đúng danh sách đã lọc và Quay lại / Tiến giữ bộ lọc; thêm lọc "Đến hạn 7 ngày", chip đang lọc + Xoá lọc.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FolderPlus, Link2, LoaderCircle, Plus, Unlink } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { useUrlState } from "@/hooks/use-url-state";
import { ActiveFilterChip, TabEmpty, TabNoResults } from "@/components/sales/customer/customer-tab-states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { CreateCustomerTaskDialog, LinkProjectDialog, LinkTaskDialog } from "@/components/sales/customer/customer-linked-work-dialogs";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { projectHref, TASK_STATUS_DOT, TASK_STATUSES, taskStatusLabel, taskStatusTone, workItemHref } from "@/components/projects/project-ui";
import {
  getCustomerWork,
  setCustomerTaskDeadline,
  setCustomerTaskStatus,
  unlinkCustomerProject,
  unlinkCustomerTask,
  type CustomerWork,
  type CustomerWorkPerson,
  type CustomerWorkTask,
} from "@/actions/crm-customer-work";
import { actionErrorMessage } from "@/lib/action-error";
import { CHECK_IN_STATUS_HINT } from "@/lib/projects/check-in";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import {
  countCustomerWorkFilters,
  CUSTOMER_WORK_FILTERS,
  customerWorkFilterCodec,
  formatDeadline,
  matchesCustomerWorkFilter,
  parseVnDateTimeInput,
  toVnDateTimeInput,
  type CustomerWorkFilter,
} from "@/lib/crm/customer-work-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { LEGACY_CODE_LABEL } from "@/lib/work-item-task-code";
import { cn } from "@/lib/utils";

/** Làm mới mốc "bây giờ" của bộ lọc / tô đỏ quá hạn mỗi phút. */
const NOW_TICK_MS = 60_000;

type DialogKind = "project" | "task" | "create";
type Unlinking = { kind: "task" | "project"; id: string; label: string };

const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2.5 align-middle text-[13px] text-slate-700";

export function CustomerLinkedWorkPanel({
  spaceId,
  customerId,
  customerName,
  initial,
  nowIso,
}: {
  spaceId: string;
  customerId: string;
  customerName: string;
  initial: CustomerWork;
  /** "Bây giờ" của lần render ở server — render đầu ở trình duyệt dùng cùng mốc (không lệch hydrate). */
  nowIso: string;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useUrlState<CustomerWorkFilter>(customerWorkFilterCodec);
  const filterLabel = CUSTOMER_WORK_FILTERS.find((f) => f.key === filter)?.label ?? "";
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [unlinking, setUnlinking] = useState<Unlinking | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [now, setNow] = useState(() => new Date(nowIso));

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, NOW_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const reload = useCallback(async () => {
    setReloading(true);
    try {
      setData(await getCustomerWork(spaceId, customerId));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tải lại được danh sách — thử tải lại trang"));
    } finally {
      setReloading(false);
    }
  }, [spaceId, customerId]);

  const patchTask = useCallback((id: string, patch: Partial<CustomerWorkTask>) => {
    setData((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  }, []);

  const counts = useMemo(() => countCustomerWorkFilters(data.tasks, now), [data.tasks, now]);
  const shownTasks = useMemo(() => data.tasks.filter((t) => matchesCustomerWorkFilter(t, filter, now)), [data.tasks, filter, now]);
  const empty = data.projects.length === 0 && data.tasks.length === 0;

  const confirmUnlink = async () => {
    if (!unlinking) return;
    setUnlinkBusy(true);
    try {
      if (unlinking.kind === "task") await unlinkCustomerTask(spaceId, customerId, unlinking.id);
      else await unlinkCustomerProject(spaceId, customerId, unlinking.id);
      setData((d) =>
        unlinking.kind === "task" ? { ...d, tasks: d.tasks.filter((t) => t.id !== unlinking.id) } : { ...d, projects: d.projects.filter((p) => p.id !== unlinking.id) },
      );
      toast.success(`Đã gỡ ${unlinking.label}`);
      setUnlinking(null);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Chưa gỡ được — thử lại"));
    } finally {
      setUnlinkBusy(false);
    }
  };

  const actions = data.canLink ? (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => setDialog("project")} className={BTN_OUTLINE}>
        <FolderPlus size={15} aria-hidden /> Gắn dự án có sẵn
      </button>
      <button type="button" onClick={() => setDialog("task")} className={BTN_OUTLINE}>
        <Link2 size={15} aria-hidden /> Gắn task có sẵn
      </button>
      <button type="button" onClick={() => setDialog("create")} className={BTN_SOLID}>
        <Plus size={15} aria-hidden /> Tạo task
      </button>
    </div>
  ) : null;

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <div className="flex items-center gap-2">
          <h2 className="text-[14px] font-semibold text-slate-900">Dự án & Việc</h2>
          {reloading && <LoaderCircle size={14} className="animate-spin text-slate-400" aria-label="Đang tải lại" />}
        </div>
        {!empty && actions}
      </div>

      {empty ? (
        <div className={`${CARD} flex flex-col items-center gap-3 px-4 py-10 text-center`}>
          <p className="text-[13px] font-semibold text-slate-800">Chưa có dữ liệu</p>
          <p className="-mt-2 text-[12px] text-slate-600">Dự án / task gắn với khách</p>
          {actions ?? <p className="text-[13px] text-slate-500">Bạn chưa có quyền sửa khách này nên chưa gắn được dự án / task.</p>}
        </div>
      ) : (
        <>
          {data.projects.length > 0 && (
            <section className={`${CARD} overflow-hidden`} aria-label="Dự án của khách">
              <h3 className="border-b border-slate-100 px-4 py-2.5 text-[13px] font-semibold text-slate-800">
                Dự án <span className="font-normal text-slate-500">({data.projects.length})</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className={TH}>Dự án</th>
                      <th className={TH}>Dịch vụ</th>
                      <th className={TH}>PIC</th>
                      <th className={TH}>Tình trạng</th>
                      <th className={TH}>Hạn gần nhất</th>
                      {data.canLink && <th className={cn(TH, "w-10")}><span className="sr-only">Gỡ</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.projects.map((p) => {
                      const meta = GOAL_STATUS_META[p.status];
                      const overdue = p.nearestDue !== null && new Date(p.nearestDue).getTime() < now.getTime();
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/60">
                          <td className={TD}>
                            <Link href={projectHref(p.spaceId, p.id)} className={`font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
                              {p.name}
                            </Link>
                            <p className="text-[12px] text-slate-500">{p.spaceName}</p>
                          </td>
                          <td className={TD}>{p.service ?? <Dash />}</td>
                          <td className={TD}>
                            <Person person={p.owner} />
                          </td>
                          <td className={TD}>
                            <span className={cn("inline-flex rounded px-1.5 py-0.5 text-[12px] font-semibold", meta.lozenge)}>{CHECK_IN_STATUS_HINT[p.status]}</span>
                          </td>
                          <td className={cn(TD, "whitespace-nowrap tabular-nums", overdue && "font-semibold text-red-700")}>
                            {p.nearestDue ? formatDeadline(p.nearestDue) : <Dash />}
                          </td>
                          {data.canLink && (
                            <td className={TD}>
                              <UnlinkButton label={`Gỡ dự án ${p.name} khỏi khách`} onClick={() => setUnlinking({ kind: "project", id: p.id, label: `dự án ${p.name}` })} />
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className={`${CARD} overflow-hidden`} aria-label="Task của khách">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[13px] font-semibold text-slate-800">
                  Task <span className="font-normal text-slate-500">({data.tasks.length})</span>
                </h3>
                {filter !== "all" && <ActiveFilterChip label={filterLabel} onClear={() => setFilter("all")} />}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc task">
                {CUSTOMER_WORK_FILTERS.map((f) => {
                  const active = filter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFilter(f.key)}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors",
                        FOCUS_RING,
                        active ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50",
                      )}
                    >
                      {f.label}
                      <span className={cn("tabular-nums", f.key === "overdue" && counts.overdue > 0 ? "font-semibold text-red-700" : "text-slate-500")}>{counts[f.key]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {data.tasks.length === 0 ? (
              <TabEmpty label="Task gắn với khách" icon="todo" compact />
            ) : shownTasks.length === 0 ? (
              <TabNoResults compact onClear={() => setFilter("all")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className={cn(TH, "w-[96px]")}>Mã</th>
                      <th className={TH}>Tiêu đề</th>
                      <th className={cn(TH, "w-[150px]")}>PIC</th>
                      <th className={cn(TH, "w-[130px]")}>Hạn</th>
                      <th className={cn(TH, "w-[140px]")}>Trạng thái</th>
                      {data.canLink && <th className={cn(TH, "w-10")}><span className="sr-only">Gỡ</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {shownTasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        now={now}
                        spaceId={spaceId}
                        customerId={customerId}
                        onPatch={patchTask}
                        onUnlink={data.canLink ? () => setUnlinking({ kind: "task", id: t.id, label: t.code || t.title }) : undefined}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {dialog === "project" && <LinkProjectDialog spaceId={spaceId} customerId={customerId} onClose={() => setDialog(null)} onLinked={reload} />}
      {dialog === "task" && <LinkTaskDialog spaceId={spaceId} customerId={customerId} onClose={() => setDialog(null)} onLinked={reload} />}
      {dialog === "create" && (
        <CreateCustomerTaskDialog
          spaceId={spaceId}
          customerId={customerId}
          customerName={customerName}
          projects={data.projects}
          onClose={() => setDialog(null)}
          onCreated={(created) => {
            setDialog(null);
            toast.success(`Đã tạo ${created.code}`, {
              duration: 10_000,
              action: { label: "Mở task", onClick: () => router.push(workItemHref(created.spaceId, created.id)) },
            });
            void reload();
          }}
        />
      )}
      <ConfirmDialog
        open={unlinking !== null}
        title={unlinking ? `Gỡ ${unlinking.label} khỏi khách?` : ""}
        description="Chỉ gỡ liên kết với khách này — bản ghi gốc giữ nguyên."
        confirmLabel="Gỡ"
        cancelLabel="Huỷ"
        variant="danger"
        busy={unlinkBusy}
        busyLabel="Đang gỡ…"
        onConfirm={confirmUnlink}
        onCancel={() => setUnlinking(null)}
      />
    </div>
  );
}

function Dash() {
  return <span className="text-slate-400">—</span>;
}

function Person({ person }: { person: CustomerWorkPerson | null }) {
  if (!person) return <span className="text-[12px] text-slate-500">Chưa giao</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar name={person.name} avatarUrl={person.avatarUrl} size={20} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}

function UnlinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title="Gỡ liên kết"
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 ${FOCUS_RING}`}
    >
      <Unlink size={15} aria-hidden />
    </button>
  );
}

const STATUS_OPTIONS = TASK_STATUSES.map((s) => ({
  value: s,
  label: taskStatusLabel(s),
  leading: <span aria-hidden className={cn("h-2 w-2 rounded-full", TASK_STATUS_DOT[s])} />,
}));

function StatusBadge({ status, children }: { status: string; children?: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold", taskStatusTone(status))}>
      {taskStatusLabel(status)}
      {children}
    </span>
  );
}

function TaskRow({
  task,
  now,
  spaceId,
  customerId,
  onPatch,
  onUnlink,
}: {
  task: CustomerWorkTask;
  now: Date;
  spaceId: string;
  customerId: string;
  onPatch: (id: string, patch: Partial<CustomerWorkTask>) => void;
  onUnlink?: () => void;
}) {
  const [savingStatus, setSavingStatus] = useState(false);
  const [askBlocked, setAskBlocked] = useState(false);
  // Đã đóng (Xong / Hủy) thì không tính quá hạn (OGS-35).
  const overdue = task.due !== null && !isClosedStatus(task.status) && new Date(task.due).getTime() < now.getTime();
  const href = workItemHref(task.spaceId, task.id);

  const changeStatus = async (next: string, blockedReason?: string) => {
    if (next === task.status || savingStatus) return;
    // Bị chặn: hỏi lý do (bắt buộc) trước khi lưu — máy chủ vẫn kiểm.
    if (next === "BLOCKED" && blockedReason === undefined) {
      setAskBlocked(true);
      return;
    }
    const prev = task.status;
    onPatch(task.id, { status: next as CustomerWorkTask["status"] });
    setSavingStatus(true);
    try {
      const saved = await setCustomerTaskStatus(spaceId, customerId, task.id, next, blockedReason);
      onPatch(task.id, { status: saved });
      toast.success(`${task.code || "Task"}: ${taskStatusLabel(saved)}`);
    } catch (err) {
      onPatch(task.id, { status: prev });
      toast.error(actionErrorMessage(err, "Chưa đổi được trạng thái — thử lại"));
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <tr className="hover:bg-slate-50/60">
      <td className={cn(TD, "whitespace-nowrap")}>
        <Link
          href={href}
          title={task.legacyCode && task.legacyCode !== task.code ? `Mở bản gốc · ${LEGACY_CODE_LABEL}: ${task.legacyCode}` : "Mở bản gốc"}
          className={`font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}
        >
          {task.code || "Mở"}
        </Link>
      </td>
      <td className={cn(TD, "min-w-0")}>
        <Link href={href} className={`line-clamp-2 text-slate-800 hover:text-blue-700 hover:underline ${FOCUS_RING}`}>
          {task.title}
        </Link>
        <p className="mt-0.5 truncate text-[12px] text-slate-500">
          {task.project ? `${task.project.name} · ` : ""}
          {task.spaceName}
        </p>
      </td>
      <td className={TD}>
        <Person person={task.assignee} />
      </td>
      <td className={TD}>
        <DeadlineCell task={task} overdue={overdue} spaceId={spaceId} customerId={customerId} onPatch={onPatch} />
      </td>
      <td className={TD}>
        <BlockedReasonDialog
          open={askBlocked}
          onCancel={() => setAskBlocked(false)}
          onConfirm={(reason) => {
            setAskBlocked(false);
            void changeStatus("BLOCKED", reason);
          }}
        />
        {task.canEdit ? (
          <CustomSelect
            value={task.status}
            onChange={(v) => void changeStatus(v)}
            options={STATUS_OPTIONS}
            aria-label={`Trạng thái ${task.code || task.title}`}
            disabled={savingStatus}
            menuMinWidth={160}
            triggerClassName={cn("inline-flex items-center rounded disabled:opacity-60", FOCUS_RING)}
            triggerContent={
              <StatusBadge status={task.status}>
                {savingStatus ? <LoaderCircle size={11} className="animate-spin" aria-hidden /> : <span aria-hidden>▾</span>}
              </StatusBadge>
            }
          />
        ) : (
          <span title="Bạn không có quyền sửa task này ở space gốc">
            <StatusBadge status={task.status} />
          </span>
        )}
      </td>
      {onUnlink && (
        <td className={TD}>
          <UnlinkButton label={`Gỡ ${task.code || task.title} khỏi khách`} onClick={onUnlink} />
        </td>
      )}
    </tr>
  );
}

/** Ô Hạn: "dd/MM HH:mm" GMT+7; người sửa được bấm để đặt / đổi / xoá "Hạn (ngày giờ)". */
function DeadlineCell({
  task,
  overdue,
  spaceId,
  customerId,
  onPatch,
}: {
  task: CustomerWorkTask;
  overdue: boolean;
  spaceId: string;
  customerId: string;
  onPatch: (id: string, patch: Partial<CustomerWorkTask>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const text = task.due ? formatDeadline(task.due) : null;
  const label = <span className={cn("whitespace-nowrap tabular-nums", overdue && "font-semibold text-red-700")}>{text ?? <Dash />}</span>;

  if (!task.canEdit) return label;
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(toVnDateTimeInput(task.due));
          setEditing(true);
        }}
        title="Đổi hạn (ngày giờ, GMT+7)"
        aria-label={`Hạn ${task.code || task.title}: ${text ?? "chưa có"} — bấm để đổi`}
        className={`-mx-1 rounded px-1 py-0.5 hover:bg-slate-100 ${FOCUS_RING}`}
      >
        {text ? label : <span className="text-[12px] text-slate-500">Đặt hạn</span>}
      </button>
    );
  }

  const parsed = parseVnDateTimeInput(value);
  const save = async (next: Date | null) => {
    setSaving(true);
    try {
      const saved = await setCustomerTaskDeadline(spaceId, customerId, task.id, next ? next.toISOString() : null);
      onPatch(task.id, saved);
      setEditing(false);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Chưa lưu được hạn — thử lại"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <input
        type="datetime-local"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-label={`Hạn (ngày giờ, GMT+7) của ${task.code || task.title}`}
        autoFocus
        disabled={saving}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            setEditing(false);
          }
        }}
        className="h-8 w-[190px] rounded-md border border-slate-200 px-2 text-[12px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
      <div className="flex gap-1">
        <button type="button" disabled={saving || parsed === undefined || parsed === null} onClick={() => parsed && void save(parsed)} className={cn(BTN_SOLID, "h-7 px-2 text-[12px]")}>
          Lưu
        </button>
        {task.due && (
          <button type="button" disabled={saving} onClick={() => void save(null)} className={cn(BTN_OUTLINE, "h-7 px-2 text-[12px]")}>
            Xoá
          </button>
        )}
        <button type="button" disabled={saving} onClick={() => setEditing(false)} className={cn(BTN_OUTLINE, "h-7 px-2 text-[12px]")}>
          Huỷ
        </button>
      </div>
    </div>
  );
}
