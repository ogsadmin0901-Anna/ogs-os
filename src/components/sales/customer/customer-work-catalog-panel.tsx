"use client";

// Tab "Danh mục việc" của hồ sơ khách (OGS-210 — thay tab Dự án & Việc): cây Nhãn → Dự án → Việc → Việc con, mở / thu từng cấp, lọc
// theo cột của bảng việc (Mã / Tiêu đề · PIC · Hạn · Trạng thái — trên URL, thẻ Tổng quan dẫn tới ?tab=catalog&due=soon|overdue).
// Bấm việc / việc con → mở đúng bản ghi gốc (cùng bản ghi với màn Công việc và Dự án). Gắn / gỡ / tạo việc dùng action của OGS-61.
// Mỗi Nhãn có link mở trang Nhãn hàng (OGS-216). Luật dựng cây / lọc: src/lib/crm/customer-work-catalog-model.ts. Đang tải = khung xương của trang; lỗi = TabError của trang.

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, ExternalLink, FolderPlus, Link2, Plus, Search, Unlink } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { useUrlState } from "@/hooks/use-url-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApplyTemplateButton } from "@/components/projects/apply-template-dialog";
import { projectHref, TASK_STATUSES, taskStatusLabel, taskStatusTone, workItemHref } from "@/components/projects/project-ui";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { TabNoResults } from "@/components/sales/customer/customer-tab-states";
import { CreateCustomerTaskDialog, LinkProjectDialog, LinkTaskDialog } from "@/components/sales/customer/customer-linked-work-dialogs";
import { TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { unlinkCustomerProject, unlinkCustomerTask } from "@/actions/crm-customer-work";
import type { CustomerWorkCatalog } from "@/actions/crm-customer-work-catalog";
import { actionErrorMessage } from "@/lib/action-error";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { toProjectStatus } from "@/lib/projects/check-in";
import { CUSTOMER_WORK_FILTERS, effectiveDeadline, formatDeadline } from "@/lib/crm/customer-work-model";
import { brandPageHref } from "@/lib/crm/brand-page-model";
import {
  buildCatalogTree,
  catalogFilterCodec,
  catalogPeople,
  EMPTY_CATALOG_FILTER,
  filterCatalogTasks,
  groupTaskCount,
  isCatalogFiltered,
  PIC_NONE,
  type CatalogFilter,
  type CatalogGroupNode,
  type CatalogPerson,
  type CatalogProject,
  type CatalogSubtask,
  type CatalogTask,
} from "@/lib/crm/customer-work-catalog-model";
import { isClosedStatus, isWorkStatus } from "@/lib/work-item-status";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

const NOW_TICK_MS = 60_000;
const URL_WRITE_DELAY_MS = 250;
const ALL = "all";

type DialogKind = "project" | "task" | "create";
type Unlinking = { kind: "task" | "project"; id: string; label: string };

const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2 align-middle text-[13px] text-slate-700";

export function CustomerWorkCatalogPanel({
  spaceId,
  customerId,
  customerName,
  data,
  nowIso,
}: {
  spaceId: string;
  customerId: string;
  customerName: string;
  data: CustomerWorkCatalog;
  /** "Bây giờ" của lần render ở server — render đầu ở trình duyệt dùng cùng mốc (không lệch hydrate). */
  nowIso: string;
}) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const tFilter = useTranslations("common.customerWorkFilter");
  const tWorkStatus = useTranslations("common.workStatus");
  const router = useRouter();
  // Gõ ô tìm: lọc ngay, ghi URL sau 250 ms (không ghi mỗi phím).
  const [filter, setFilter] = useUrlState<CatalogFilter>(catalogFilterCodec, URL_WRITE_DELAY_MS);
  const [now, setNow] = useState(() => new Date(nowIso));
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [openTasks, setOpenTasks] = useState<ReadonlySet<string>>(() => new Set());
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [unlinking, setUnlinking] = useState<Unlinking | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);

  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, NOW_TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const filtered = isCatalogFiltered(filter);
  const shownTasks = useMemo(() => filterCatalogTasks(data.tasks, filter, now), [data.tasks, filter, now]);
  const groups = useMemo(() => buildCatalogTree({ brands: data.brands, projects: data.projects, tasks: shownTasks }, filtered), [data.brands, data.projects, shownTasks, filtered]);
  const people = useMemo(() => catalogPeople(data.tasks), [data.tasks]);
  const empty = data.projects.length === 0 && data.tasks.length === 0;

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const toggleTask = (id: string) =>
    setOpenTasks((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const patch = (p: Partial<CatalogFilter>) => setFilter((f) => ({ ...f, ...p }));

  const confirmUnlink = async () => {
    if (!unlinking) return;
    setUnlinkBusy(true);
    try {
      if (unlinking.kind === "task") await unlinkCustomerTask(spaceId, customerId, unlinking.id);
      else await unlinkCustomerProject(spaceId, customerId, unlinking.id);
      toast.success(tr("daGo", { label: unlinking.label }));
      setUnlinking(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("chuaGoDuoc")));
    } finally {
      setUnlinkBusy(false);
    }
  };

  const actions =
    data.canLink || data.canApplyTemplate ? (
      <div className="flex flex-wrap gap-2">
        {data.canApplyTemplate && <ApplyTemplateButton customer={{ id: customerId }} className={BTN_OUTLINE} />}
        {data.canLink && (
          <>
            <button type="button" onClick={() => setDialog("project")} className={BTN_OUTLINE}>
              <FolderPlus size={15} aria-hidden /> {tr("ganDuAn")}
            </button>
            <button type="button" onClick={() => setDialog("task")} className={BTN_OUTLINE}>
              <Link2 size={15} aria-hidden /> {tr("ganViec")}
            </button>
            <button type="button" onClick={() => setDialog("create")} className={BTN_SOLID}>
              <Plus size={15} aria-hidden /> {tr("taoViec")}
            </button>
          </>
        )}
      </div>
    ) : null;

  const statusOptions = [{ value: ALL, label: tr("tatCaTrangThai") }, ...TASK_STATUSES.map((s) => ({ value: s, label: taskStatusLabel(tWorkStatus, s) }))];
  const picOptions = [{ value: ALL, label: tr("tatCaPic") }, { value: PIC_NONE, label: tr("chuaGiao") }, ...people.map((p) => ({ value: p.id, label: p.name }))];
  const dueOptions = CUSTOMER_WORK_FILTERS.map((f) => ({ value: f.key, label: f.key === "all" ? tr("tatCaHan") : tFilter(f.key) }));
  const unlinkTask = data.canLink ? (t: CatalogTask) => setUnlinking({ kind: "task", id: t.id, label: t.code || t.title }) : undefined;
  const unlinkProject = data.canLink ? (p: CatalogProject) => setUnlinking({ kind: "project", id: p.id, label: p.name }) : undefined;

  return (
    <div className="space-y-3">
      <div className={`${CARD} flex flex-wrap items-center justify-between gap-3 px-4 py-3`}>
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-slate-900">{tr("title")}</h2>
          {!empty && <p className="text-[12px] text-slate-500">{tr("tomTat", { projects: data.projects.length, tasks: data.tasks.length })}</p>}
        </div>
        {!empty && actions}
      </div>

      {empty ? (
        <div className={`${CARD} flex flex-col items-center gap-3 px-4 py-10 text-center`}>
          <p className="text-[13px] font-semibold text-slate-800">{tr("chuaCoViec")}</p>
          <p className="-mt-2 max-w-md text-[12px] text-slate-600">{tr("chuaCoViecGoiY")}</p>
          {actions ?? <p className="text-[13px] text-slate-500">{tr("chuaCoQuyenGan")}</p>}
        </div>
      ) : (
        <>
          <div className={`${CARD} flex flex-wrap items-center gap-2 px-3 py-2.5`} role="search" aria-label={tr("locTheoCot")}>
            <label className="relative min-w-0 flex-[1_1_220px]">
              <span className="sr-only">{tr("locMaTieuDe")}</span>
              <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={filter.q}
                maxLength={100}
                onChange={(e) => patch({ q: e.target.value })}
                placeholder={tr("locMaTieuDe")}
                className="h-8 w-full rounded-md border border-slate-200 pl-8 pr-2 text-[13px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </label>
            <CustomSelect variant="filter" size="sm" label={tr("pic")} value={filter.pic || ALL} allValue={ALL} options={picOptions} onChange={(v) => patch({ pic: v === ALL ? "" : v })} aria-label={tr("locPic")} />
            <CustomSelect variant="filter" size="sm" label={tr("han")} value={filter.due} allValue={ALL} options={dueOptions} onChange={(v) => patch({ due: dueOptions.some((o) => o.value === v) ? (v as CatalogFilter["due"]) : "all" })} aria-label={tr("locHan")} />
            <CustomSelect
              variant="filter"
              size="sm"
              label={tr("trangThai")}
              value={filter.status || ALL}
              allValue={ALL}
              options={statusOptions}
              onChange={(v) => patch({ status: isWorkStatus(v) ? v : "" })}
              aria-label={tr("locTrangThai")}
            />
            {filtered && (
              <button type="button" onClick={() => setFilter(EMPTY_CATALOG_FILTER)} className={cn(BTN_OUTLINE, "h-8 px-2.5 text-[12px]")}>
                {tr("xoaLoc")}
              </button>
            )}
          </div>

          {data.truncated && <p className="px-1 text-[12px] text-amber-700">{tr("chiHienMotPhan", { count: data.tasks.length })}</p>}

          {filtered && groups.length === 0 ? (
            <div className={CARD}>
              <TabNoResults onClear={() => setFilter(EMPTY_CATALOG_FILTER)} compact />
            </div>
          ) : (
            <div className="space-y-3">
              {groups.map((g) => (
                <GroupSection
                  key={g.key}
                  group={g}
                  brandHref={g.brand ? brandPageHref(spaceId, customerId, g.brand.id) : null}
                  collapsed={collapsed}
                  onToggle={toggle}
                  openTasks={openTasks}
                  forceOpenSubtasks={filtered}
                  onToggleTask={toggleTask}
                  now={now}
                  onUnlinkTask={unlinkTask}
                  onUnlinkProject={unlinkProject}
                />
              ))}
            </div>
          )}
        </>
      )}

      {dialog === "project" && <LinkProjectDialog spaceId={spaceId} customerId={customerId} onClose={() => setDialog(null)} onLinked={() => router.refresh()} />}
      {dialog === "task" && <LinkTaskDialog spaceId={spaceId} customerId={customerId} onClose={() => setDialog(null)} onLinked={() => router.refresh()} />}
      {dialog === "create" && (
        // OGS-369: form Tạo việc chung (Khách hàng + khách này, dự án chọn sẵn khi khách có đúng 1 dự án ở Clients); cờ createStudio.task tắt
        // → hộp cũ (nhiều nhãn).
        <TaskCreateStudio
          context={{
            source: "clientStudio",
            area: "CLIENTS",
            spaceId,
            customerId,
            projectId: data.projects.filter((p) => p.spaceId === spaceId).length === 1 ? data.projects.find((p) => p.spaceId === spaceId)?.id : null,
          }}
          onClose={() => setDialog(null)}
          onCreated={() => router.refresh()}
          legacy={() => (
            <CreateCustomerTaskDialog
              spaceId={spaceId}
              customerId={customerId}
              customerName={customerName}
              projects={data.projects}
              onClose={() => setDialog(null)}
              onCreated={(list, done) => {
                if (done) setDialog(null);
                const [created] = list;
                if (list.length === 1 && done) {
                  toast.success(tr("daTao", { code: created.code }), {
                    duration: 10_000,
                    action: { label: tr("moViec"), onClick: () => router.push(workItemHref(created.spaceId, created.id)) },
                  });
                } else {
                  // OGS-332: nhiều nhãn → "Đã tạo N việc" kèm mã (và nhãn) từng việc.
                  const codes = list.map((c) => (c.brandName ? `${c.code} (${c.brandName})` : c.code)).join(", ");
                  toast.success(tr("daTaoNhieuViec", { count: list.length, codes }), { duration: 10_000 });
                }
                router.refresh();
              }}
            />
          )}
        />
      )}
      <ConfirmDialog
        open={unlinking !== null}
        title={unlinking ? tr("goKhoiKhach", { label: unlinking.label }) : ""}
        description={tr("chiGoLienKet")}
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

// ---------- Cấp 1: Nhãn / Chưa gắn nhãn ----------

interface TreeProps {
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  openTasks: ReadonlySet<string>;
  forceOpenSubtasks: boolean;
  onToggleTask: (id: string) => void;
  now: Date;
  onUnlinkTask?: (t: CatalogTask) => void;
  onUnlinkProject?: (p: CatalogProject) => void;
}

/** `brandHref` (OGS-216): link mở trang Nhãn hàng — đặt cạnh nút mở / thu (không lồng link trong nút). */
function GroupSection({ group, brandHref, ...tree }: TreeProps & { group: CatalogGroupNode; brandHref: string | null }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const key = `g:${group.key}`;
  const open = !tree.collapsed.has(key);
  const name = group.brand ? group.brand.name : tr("chuaGanNhan");
  const bodyId = `catalog-${key}`;
  const count = groupTaskCount(group);
  return (
    <section className={`${CARD} overflow-hidden`} aria-label={name}>
      <div className="flex min-w-0 items-center">
        <ToggleHeader open={open} onToggle={() => tree.onToggle(key)} controls={bodyId} name={name} className="min-w-0 flex-1 px-3 py-2.5">
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            {group.brand ? tr("nhan") : tr("nhom")}
          </span>
          <span className="min-w-0 truncate text-[14px] font-semibold text-slate-900">{name}</span>
          {group.brand?.archived && <span className="shrink-0 text-[12px] text-slate-500">· {tr("daLuuTru")}</span>}
          <span className="ml-auto shrink-0 text-[12px] tabular-nums text-slate-500">{tr("demNhom", { projects: group.projects.length, tasks: count })}</span>
        </ToggleHeader>
        {brandHref && (
          <Link
            href={brandHref}
            data-open-brand-page={group.brand?.id}
            aria-label={tr("moTrangNhanTen", { name })}
            title={tr("moTrangNhanTen", { name })}
            className={cn("mr-2 inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[12px] font-medium text-blue-700 hover:bg-blue-50", FOCUS_RING)}
          >
            <ExternalLink size={13} aria-hidden />
            <span className="hidden sm:inline">{tr("moTrangNhan")}</span>
          </Link>
        )}
      </div>
      {open && (
        <div id={bodyId} className="space-y-2 border-t border-slate-100 p-2 sm:p-3">
          {group.projects.length === 0 && group.looseTasks.length === 0 && <p className="px-2 py-3 text-[12px] text-slate-500">{tr("nhanTrong")}</p>}
          {group.projects.map((p) => (
            <ProjectNode key={p.project.id} node={p} {...tree} />
          ))}
          {group.looseTasks.length > 0 && <LooseNode groupKey={group.key} tasks={group.looseTasks} {...tree} />}
        </div>
      )}
    </section>
  );
}

// ---------- Cấp 2: Dự án / Không thuộc dự án ----------

function ProjectNode({ node, ...tree }: TreeProps & { node: CatalogGroupNode["projects"][number] }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const tCheckIn = useTranslations("common.checkInStatus");
  const p = node.project;
  const key = `p:${p.id}`;
  const open = !tree.collapsed.has(key);
  const bodyId = `catalog-${key}`;
  const status = toProjectStatus(p.status);
  return (
    <div className="rounded-lg border border-slate-200">
      <div className="flex min-w-0 items-center gap-1 pr-1">
        <ToggleHeader open={open} onToggle={() => tree.onToggle(key)} controls={bodyId} name={p.name} className="min-w-0 flex-1 px-2.5 py-2">
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{tr("duAn")}</span>
          <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{p.name}</span>
          <span className="ml-auto shrink-0 text-[12px] tabular-nums text-slate-500">{tr("demViec", { count: node.tasks.length })}</span>
        </ToggleHeader>
        {tree.onUnlinkProject && p.linked && <UnlinkButton label={tr("goNhanKhoiKhach", { label: p.name })} onClick={() => tree.onUnlinkProject?.(p)} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pb-2 text-[12px] text-slate-500">
        <Link href={projectHref(p.spaceId, p.id)} className={`font-medium text-blue-700 hover:underline ${FOCUS_RING}`}>
          {p.code ?? tr("moDuAn")}
        </Link>
        <span className="min-w-0 truncate">{p.spaceName}</span>
        <span className={cn("inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold", GOAL_STATUS_META[status].lozenge)}>{tCheckIn(status)}</span>
        {p.owner && <PersonInline person={p.owner} />}
      </div>
      {open && (
        <div id={bodyId} className="border-t border-slate-100">
          {node.tasks.length === 0 ? <p className="px-3 py-3 text-[12px] text-slate-500">{tr("duAnTrong")}</p> : <TaskTable tasks={node.tasks} {...tree} />}
        </div>
      )}
    </div>
  );
}

function LooseNode({ groupKey, tasks, ...tree }: TreeProps & { groupKey: string; tasks: CatalogTask[] }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const key = `l:${groupKey}`;
  const open = !tree.collapsed.has(key);
  const bodyId = `catalog-${key}`;
  const name = tr("khongThuocDuAn");
  return (
    <div className="rounded-lg border border-dashed border-slate-300">
      <ToggleHeader open={open} onToggle={() => tree.onToggle(key)} controls={bodyId} name={name} className="px-2.5 py-2">
        <span className="min-w-0 truncate text-[13px] font-semibold text-slate-700">{name}</span>
        <span className="ml-auto shrink-0 text-[12px] tabular-nums text-slate-500">{tr("demViec", { count: tasks.length })}</span>
      </ToggleHeader>
      {open && (
        <div id={bodyId} className="border-t border-slate-100">
          <TaskTable tasks={tasks} {...tree} />
        </div>
      )}
    </div>
  );
}

// ---------- Cấp 3–4: Việc / Việc con ----------

function TaskTable({ tasks, ...tree }: TreeProps & { tasks: CatalogTask[] }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px]">
        <thead className="bg-slate-50/70">
          <tr>
            <th className={cn(TH, "w-[132px]")}>{tr("ma")}</th>
            <th className={TH}>{tr("tieuDe")}</th>
            <th className={cn(TH, "w-[150px]")}>{tr("pic")}</th>
            <th className={cn(TH, "w-[110px]")}>{tr("han")}</th>
            <th className={cn(TH, "w-[120px]")}>{tr("trangThai")}</th>
            {tree.onUnlinkTask && (
              <th className={cn(TH, "w-10")}>
                <span className="sr-only">{tr("go")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {tasks.map((t) => (
            <TaskRows key={t.id} task={t} {...tree} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TaskRows({ task, openTasks, forceOpenSubtasks, onToggleTask, now, onUnlinkTask }: TreeProps & { task: CatalogTask }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const href = workItemHref(task.spaceId, task.id);
  const hasSubs = task.subtasks.length > 0;
  const open = hasSubs && (forceOpenSubtasks || openTasks.has(task.id));
  const overdue = task.due !== null && !isClosedStatus(task.status) && new Date(task.due).getTime() < now.getTime();
  return (
    <>
      <tr className="hover:bg-slate-50/60">
        <td className={cn(TD, "whitespace-nowrap")}>
          <span className="inline-flex items-center gap-1">
            {hasSubs ? (
              <button
                type="button"
                onClick={() => onToggleTask(task.id)}
                aria-expanded={open}
                aria-label={open ? tr("thuViecCon", { label: task.code || task.title }) : tr("moViecCon", { label: task.code || task.title })}
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 ${FOCUS_RING}`}
              >
                <ChevronRight size={14} aria-hidden className={cn("transition-transform", open && "rotate-90")} />
              </button>
            ) : (
              <span className="inline-block w-6 shrink-0" aria-hidden />
            )}
            <Link href={href} title={tr("moBanGoc")} className={`font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
              {task.code || tr("mo")}
            </Link>
          </span>
        </td>
        <td className={cn(TD, "min-w-0")}>
          <Link href={href} className={`line-clamp-2 break-words text-slate-800 hover:text-blue-700 hover:underline ${FOCUS_RING}`}>
            {task.title}
          </Link>
          <p className="mt-0.5 truncate text-[12px] text-slate-500">
            {task.spaceName}
            {hasSubs ? ` · ${tr("demViecCon", { count: task.subtasks.length })}` : ""}
          </p>
        </td>
        <td className={TD}>
          <PersonInline person={task.assignee} />
        </td>
        <td className={cn(TD, "whitespace-nowrap tabular-nums", overdue && "font-semibold text-red-700")}>{task.due ? formatDeadline(task.due) : <Dash />}</td>
        <td className={TD}>
          <StatusBadge status={task.status} />
        </td>
        {onUnlinkTask && <td className={TD}>{task.linked && <UnlinkButton label={tr("goNhanKhoiKhach", { label: task.code || task.title })} onClick={() => onUnlinkTask(task)} />}</td>}
      </tr>
      {open && task.subtasks.map((s) => <SubtaskRow key={s.id} sub={s} parent={task} now={now} withUnlinkCell={!!onUnlinkTask} />)}
    </>
  );
}

function SubtaskRow({ sub, parent, now, withUnlinkCell }: { sub: CatalogSubtask; parent: CatalogTask; now: Date; withUnlinkCell: boolean }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  const href = workItemHref(parent.spaceId, parent.id);
  const due = effectiveDeadline(sub);
  const overdue = due !== null && !isClosedStatus(sub.status) && due.getTime() < now.getTime();
  return (
    <tr className="bg-slate-50/40">
      <td className={cn(TD, "whitespace-nowrap pl-12 text-[12px] text-slate-500")}>{tr("viecCon")}</td>
      <td className={cn(TD, "min-w-0")}>
        <Link href={href} title={tr("moViecCha")} className={`line-clamp-2 break-words text-[13px] text-slate-700 hover:text-blue-700 hover:underline ${FOCUS_RING}`}>
          {sub.title}
        </Link>
      </td>
      <td className={TD}>
        <PersonInline person={sub.assignee} />
      </td>
      <td className={cn(TD, "whitespace-nowrap tabular-nums", overdue && "font-semibold text-red-700")}>{due ? formatDeadline(due) : <Dash />}</td>
      <td className={TD}>
        <StatusBadge status={sub.status} />
      </td>
      {withUnlinkCell && <td className={TD} />}
    </tr>
  );
}

// ---------- Mảnh nhỏ ----------

function ToggleHeader({ open, onToggle, controls, name, className, children }: { open: boolean; onToggle: () => void; controls: string; name: string; className?: string; children: ReactNode }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      title={open ? tr("thu", { name }) : tr("moRong", { name })}
      className={cn("flex w-full min-w-0 items-center gap-2 text-left hover:bg-slate-50", FOCUS_RING, className)}
    >
      <ChevronRight size={15} aria-hidden className={cn("shrink-0 text-slate-500 transition-transform", open && "rotate-90")} />
      {children}
    </button>
  );
}

function Dash() {
  return <span className="text-slate-400">—</span>;
}

function PersonInline({ person }: { person: CatalogPerson | null }) {
  const tr = useTranslations("components.sales.customer.customerWorkCatalog");
  if (!person) return <span className="text-[12px] text-slate-500">{tr("chuaGiao")}</span>;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <Avatar name={person.name} avatarUrl={person.avatarUrl} size={20} />
      <span className="truncate">{person.name}</span>
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const tWorkStatus = useTranslations("common.workStatus");
  return <span className={cn("inline-flex whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-semibold", taskStatusTone(status))}>{taskStatusLabel(tWorkStatus, status)}</span>;
}

function UnlinkButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-700 ${FOCUS_RING}`}
    >
      <Unlink size={15} aria-hidden />
    </button>
  );
}
