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
import { ApplyTemplateButton } from "@/components/projects/apply-template-dialog";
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
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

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
  const tlCustomerWorkFilter = useTranslations("common.customerWorkFilter");
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const tr = useTranslations("components.sales.customer.customerLinkedWorkPanel");
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useUrlState<CustomerWorkFilter>(customerWorkFilterCodec);
  const filterLabel = CUSTOMER_WORK_FILTERS.map((o) => ({ ...o, label: tlCustomerWorkFilter(o.key) })).find((f) => f.key === filter)?.label ?? "";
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
      toast.error(actionErrorMessage(err, tr("khongTaiLaiDuocDanh")));
    } finally {
      setReloading(false);
    }
  }, [spaceId, customerId, tr]);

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
      toast.success(tr("daGo", { label: unlinking.label }));
      setUnlinking(null);
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("chuaGoDuocThuLai")));
    } finally {
      setUnlinkBusy(false);
    }
  };

  // OGS-131: "Áp mẫu quy trình" cho mọi thành viên Clients có quyền tạo việc (kể cả nhân viên không sửa được khách) — khách chọn sẵn.
  const actions = data.canLink || data.canApplyTemplate ? (
    <div className="flex flex-wrap gap-2">
      {data.canApplyTemplate && <ApplyTemplateButton customer={{ id: customerId }} className={BTN_OUTLINE} />}
      {data.canLink && (
        <>
          <button type="button" onClick={() => setDialog("project")} className={BTN_OUTLINE}>
            <FolderPlus size={15} aria-hidden /> {tr("ganDuAnCoSan")}
          </button>
          <button type="button" onClick={() => setDialog("task")} className={BTN_OUTLINE}>
            <Link2 size={15} aria-hidden /> {tr("ganTaskCoSan")}
          </button>
          <button type="button" onClick={() => setDialog("create")} className={BTN_SOLID}>
            <Plus size={15} aria-hidden /> {tr("taoTask")}
          </button>
        </>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <div className="flex items-center gap-2">
          <h2 className="text-[14px] font-semibold text-slate-900">{tr("duAnViec")}</h2>
          {reloading && <LoaderCircle size={14} className="animate-spin text-slate-400" aria-label={tr("dangTaiLai")} />}
        </div>
        {!empty && actions}
      </div>

      {empty ? (
        <div className={`${CARD} flex flex-col items-center gap-3 px-4 py-10 text-center`}>
          <p className="text-[13px] font-semibold text-slate-800">{tr("chuaCoDuLieu")}</p>
          <p className="-mt-2 text-[12px] text-slate-600">{tr("duAnTaskGanVoi")}</p>
          {actions ?? <p className="text-[13px] text-slate-500">{tr("banChuaCoQuyenSua")}</p>}
        </div>
      ) : (
        <>
          {data.projects.length > 0 && (
            <section className={`${CARD} overflow-hidden`} aria-label={tr("duAnCuaKhach")}>
              <h3 className="border-b border-slate-100 px-4 py-2.5 text-[13px] font-semibold text-slate-800">
                {tr("duAn")} <span className="font-normal text-slate-500">({data.projects.length})</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px]">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className={TH}>{tr("duAn")}</th>
                      <th className={TH}>{tr("dichVu")}</th>
                      <th className={TH}>PIC</th>
                      <th className={TH}>{tr("tinhTrang")}</th>
                      <th className={TH}>{tr("hanGanNhat")}</th>
                      {data.canLink && <th className={cn(TH, "w-10")}><span className="sr-only">{tr("go")}</span></th>}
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
                            <span className={cn("inline-flex rounded px-1.5 py-0.5 text-[12px] font-semibold", meta.lozenge)}>{tlCheckInStatus(p.status)}</span>
                          </td>
                          <td className={cn(TD, "whitespace-nowrap tabular-nums", overdue && "font-semibold text-red-700")}>
                            {p.nearestDue ? formatDeadline(p.nearestDue) : <Dash />}
                          </td>
                          {data.canLink && (
                            <td className={TD}>
                              <UnlinkButton label={tr("goDuAnKhoiKhach", { name: p.name })} onClick={() => setUnlinking({ kind: "project", id: p.id, label: tr("duAn2", { name: p.name }) })} />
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

          <section className={`${CARD} overflow-hidden`} aria-label={tr("taskCuaKhach")}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[13px] font-semibold text-slate-800">
                  {tr("task")} <span className="font-normal text-slate-500">({data.tasks.length})</span>
                </h3>
                {filter !== "all" && <ActiveFilterChip label={filterLabel} onClear={() => setFilter("all")} />}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("locTask")}>
                {CUSTOMER_WORK_FILTERS.map((o) => ({ ...o, label: tlCustomerWorkFilter(o.key) })).map((f) => {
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
              <TabEmpty label={tr("taskGanVoiKhach")} icon="todo" compact />
            ) : shownTasks.length === 0 ? (
              <TabNoResults compact onClear={() => setFilter("all")} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead className="bg-slate-50/70">
                    <tr>
                      <th className={cn(TH, "w-[96px]")}>{tr("ma")}</th>
                      <th className={TH}>{tr("tieuDe")}</th>
                      <th className={cn(TH, "w-[150px]")}>PIC</th>
                      <th className={cn(TH, "w-[130px]")}>{tr("han")}</th>
                      <th className={cn(TH, "w-[140px]")}>{tr("trangThai")}</th>
                      {data.canLink && <th className={cn(TH, "w-10")}><span className="sr-only">{tr("go")}</span></th>}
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
            toast.success(tr("daTao", { code: created.code }), {
              duration: 10_000,
              action: { label: tr("moTask"), onClick: () => router.push(workItemHref(created.spaceId, created.id)) },
            });
            void reload();
          }}
        />
      )}
      <ConfirmDialog
        open={unlinking !== null}
        title={unlinking ? tr("goKhoiKhach", { label: unlinking.label }) : ""}
        description={tr("chiGoLienKetVoi")}
        confirmLabel={tr("go")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={unlinkBusy}
        busyLabel={tr("dangGo")}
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
  const tr = useTranslations("components.sales.customer.customerLinkedWorkPanel");
  if (!person) return <span className="text-[12px] text-slate-500">{tr("chuaGiao")}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Avatar name={person.name} avatarUrl={person.avatarUrl} size={20} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}

function UnlinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  const tr = useTranslations("components.sales.customer.customerLinkedWorkPanel");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={tr("goLienKet")}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 ${FOCUS_RING}`}
    >
      <Unlink size={15} aria-hidden />
    </button>
  );
}

const STATUS_OPTIONS = (tStatus: Translate) => TASK_STATUSES.map((s) => ({
  value: s,
  label: taskStatusLabel(tStatus, s),
  leading: <span aria-hidden className={cn("h-2 w-2 rounded-full", TASK_STATUS_DOT[s])} />,
}));

function StatusBadge({ status, children }: { status: string; children?: ReactNode }) {
  const tWorkStatus = useTranslations("common.workStatus");
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold", taskStatusTone(status))}>
      {taskStatusLabel(tWorkStatus, status)}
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
  const tlLibText = useTranslations("common.libText");
  const tWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.sales.customer.customerLinkedWorkPanel");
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
      toast.success(`${task.code || tr("task")}: ${taskStatusLabel(tWorkStatus, saved)}`);
    } catch (err) {
      onPatch(task.id, { status: prev });
      toast.error(actionErrorMessage(err, tr("chuaDoiDuocTrangThai")));
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <tr className="hover:bg-slate-50/60">
      <td className={cn(TD, "whitespace-nowrap")}>
        <Link
          href={href}
          title={task.legacyCode && task.legacyCode !== task.code ? tr("moBanGoc", { LEGACY_CODE_LABEL: tlLibText("LEGACY_CODE_LABEL"), legacyCode: task.legacyCode }) : tr("moBanGoc2")}
          className={`font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}
        >
          {task.code || tr("mo")}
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
            options={STATUS_OPTIONS(tWorkStatus)}
            aria-label={tr("trangThai2", { value: task.code || task.title })}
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
          <span title={tr("banKhongCoQuyenSua")}>
            <StatusBadge status={task.status} />
          </span>
        )}
      </td>
      {onUnlink && (
        <td className={TD}>
          <UnlinkButton label={tr("goKhoiKhach2", { value: task.code || task.title })} onClick={onUnlink} />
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
  const tr = useTranslations("components.sales.customer.customerLinkedWorkPanel");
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
        title={tr("doiHanNgayGioGMT")}
        aria-label={tr("hanBamDeDoi", { value: task.code || task.title, value2: text ?? tr("chuaCo") })}
        className={`-mx-1 rounded px-1 py-0.5 hover:bg-slate-100 ${FOCUS_RING}`}
      >
        {text ? label : <span className="text-[12px] text-slate-500">{tr("datHan")}</span>}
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
      toast.error(actionErrorMessage(err, tr("chuaLuuDuocHanThu")));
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
        aria-label={tr("hanNgayGioGMT7", { value: task.code || task.title })}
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
          {tr("luu")}
        </button>
        {task.due && (
          <button type="button" disabled={saving} onClick={() => void save(null)} className={cn(BTN_OUTLINE, "h-7 px-2 text-[12px]")}>
            {tr("xoa")}
          </button>
        )}
        <button type="button" disabled={saving} onClick={() => setEditing(false)} className={cn(BTN_OUTLINE, "h-7 px-2 text-[12px]")}>
          {tr("huy")}
        </button>
      </div>
    </div>
  );
}
