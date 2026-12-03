"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateWorkItem, getWorkItem } from "@/actions/work-items";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { SidePanel } from "@/components/side-panel";
import { lazy } from "react";
const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { Pagination } from "@/components/pagination";
import { WORK_ITEM_STATUS_BADGE, SEVERITY_BADGE, ENV_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface BugStory {
  id: string; title: string; status: string; priority: string;
  environment: string | null; severity: string | null;
  rootCause: string | null; solution: string | null;
  expectedSolveDate: Date | null; resolvedAt: Date | null;
  createdAt: Date; taskNumber: number | null;
  product: { id: string; name: string } | null;
  reporter: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
  resolvedBy: { id: string; name: string } | null;
  workItemType: { id: string; name: string; icon: string; color: string } | null;
  _count: { comments: number; subtasks: number };
}

export function BugWorkItemsView({ bugs, userRole, users, products, spaceId, spaceKey = "", bugTypeId }: {
  bugs: BugStory[];
  userRole: string;
  users: { id: string; name: string; avatarUrl?: string | null }[];
  products: { id: string; name: string }[];
  spaceId: string;
  spaceKey?: string;
  bugTypeId?: string;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 15;

  // Panel
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);

  async function openItemPanel(id: string) {
    setPanelLoading(true); setPanelOpen(true);
    try { setPanelItem(await getWorkItem(id)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }

  // Inline edit
  async function handleEdit(id: string, field: string, value: string) {
    try {
      const data: Record<string, unknown> = {};
      if (field === "severity" || field === "environment" || field === "status" || field === "rootCause" || field === "solution") data[field] = value;
      else if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "productId") data.productId = value || null;
      else if (field === "expectedSolveDate") data.expectedSolveDate = value ? new Date(value) : null;
      await updateWorkItem(id, data);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  const filtered = bugs.filter((b) => {
    if (search && !b.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (envFilter !== "all" && b.environment !== envFilter) return false;
    if (severityFilter !== "all" && b.severity !== severityFilter) return false;
    if (statusFilter !== "all" && b.status !== statusFilter) return false;
    if (productFilter !== "all" && b.product?.id !== productFilter) return false;
    return true;
  });

  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const STATUS_MAP: Record<string, string> = { TODO: "NEW", IN_PROGRESS: "IN PROGRESS", DONE: "RESOLVED" };

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" strokeLinecap="round" /></svg>
          <Input placeholder="Search bugs..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px]" />
        </div>
        <div className="w-[120px]"><CustomSelect value={statusFilter} onChange={setStatusFilter} options={[{ value: "all", label: "All Status" }, { value: "TODO", label: "New" }, { value: "IN_PROGRESS", label: "In Progress" }, { value: "DONE", label: "Resolved" }]} /></div>
        <div className="w-[120px]"><CustomSelect value={severityFilter} onChange={setSeverityFilter} options={[{ value: "all", label: "All Severity" }, { value: "CRITICAL", label: "Critical" }, { value: "MAJOR", label: "Major" }, { value: "MINOR", label: "Minor" }]} /></div>
        <div className="w-[130px]"><CustomSelect value={envFilter} onChange={setEnvFilter} options={[{ value: "all", label: "All Env" }, { value: "PRODUCTION", label: "Production" }, { value: "BETA", label: "Beta" }]} /></div>
        {products.length > 0 && (
          <div className="w-[140px]"><CustomSelect value={productFilter} onChange={setProductFilter} options={[{ value: "all", label: "All Products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} /></div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <table className="w-full">
          <thead>
            <tr className="border-slate-100 bg-slate-50/50">
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">ID</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Title</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Product</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Env</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Severity</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Status</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">PIC</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Solve Date</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 max-w-[120px]">Root Cause</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400 max-w-[120px]">Solution</th>
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">Created</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={11} className="py-12 text-center text-[13px] text-slate-400">No bugs found</td></tr>
            ) : paginated.map((bug) => (
              <tr key={bug.id} className="border-t border-slate-100 hover:bg-slate-50/80 cursor-pointer transition-colors" onClick={() => openItemPanel(bug.id)}>
                <td className="px-3 py-2.5">
                  <span className="inline-flex rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-red-600">{bug.taskNumber != null ? `${spaceKey}-${bug.taskNumber}` : "—"}</span>
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <WorkItemTypeIcon type={bug.workItemType} size={14} />
                    <span className="text-[13px] font-medium text-blue-600">{bug.title}</span>
                  </div>
                </td>
                <td className="px-3 py-2.5 text-[13px] text-slate-700">{bug.product?.name ?? "—"}</td>
                <td className="px-3 py-2.5">
                  {bug.environment ? (
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${ENV_BADGE[bug.environment] ?? ""}`}>{bug.environment}</span>
                  ) : <span className="text-slate-300">—</span>}
                </td>
                <td className="px-3 py-2.5">
                  {bug.severity ? (
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${SEVERITY_BADGE[bug.severity] ?? ""}`}>{bug.severity}</span>
                  ) : <span className="text-slate-300">—</span>}
                </td>
                <td className="px-3 py-2.5">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${WORK_ITEM_STATUS_BADGE[bug.status] ?? ""}`}>
                    {STATUS_MAP[bug.status] ?? bug.status}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-[13px] text-slate-600">
                  {bug.assignee ? (
                    <UserCardTrigger userId={bug.assignee.id} name={bug.assignee.name} className="hover:underline">
                      {bug.assignee.name}
                    </UserCardTrigger>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-2.5 text-[12px] text-slate-500">{bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toLocaleDateString("vi-VN") : <span className="text-slate-300">—</span>}</td>
                <td className="px-3 py-2.5 text-[12px] text-slate-500 max-w-[120px] truncate">{bug.rootCause || <span className="text-slate-300">—</span>}</td>
                <td className="px-3 py-2.5 text-[12px] text-slate-500 max-w-[120px] truncate">{bug.solution || <span className="text-slate-300">—</span>}</td>
                <td className="px-3 py-2.5 text-[13px] text-slate-400">{formatDate(bug.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination totalItems={filtered.length} pageSize={pageSize} currentPage={currentPage} onPageChange={setCurrentPage} />

      {/* Side panel — reuse WorkItemDetailPanel */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelItem(null); }} title={panelItem?.title ?? "Bug"} width="w-[560px]">
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelItem ? (
          <WorkItemDetailPanel item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={users} epics={[]} workItemTypes={[]} spaceId={spaceId} onOpenItem={openItemPanel}
            onDeleted={() => { setPanelOpen(false); setPanelItem(null); }} />
        ) : null}
      </SidePanel>
    </div>
  );
}
