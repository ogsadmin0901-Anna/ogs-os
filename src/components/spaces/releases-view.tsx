"use client";

import { useState, useCallback, lazy } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { getWorkItem } from "@/actions/work-items";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";

const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));
import {
  createRelease, updateRelease, deleteRelease, releaseVersion,
  mergeRelease, assignToRelease,
} from "@/actions/releases";
import { WORK_ITEM_STATUS_BADGE, PRIORITY_BADGE } from "@/lib/constants";
import { CustomSelect } from "@/components/custom-select";
import { SidePanel } from "@/components/side-panel";
import { useSpaceCan, useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { formatDate } from "@/lib/format-date";

const STATUS_BADGE: Record<string, string> = {
  PLANNING: "bg-slate-100 text-slate-600 border-slate-200",
  IN_PROGRESS: "bg-blue-50 text-blue-700 border-blue-200",
  RELEASED: "bg-green-50 text-green-700 border-green-200",
};

const STATUS_LABELS: Record<string, string> = {
  PLANNING: "Unreleased",
  IN_PROGRESS: "In Progress",
  RELEASED: "Released",
};

interface Story {
  id: string; title: string; status: string; priority: string; points: number; taskNumber: number | null;
  assignee: { id: string; name: string } | null;
  // Người tạo / phụ trách / owner — việc "của mình" (quyền "Sửa việc của mình").
  reporterId?: string | null; assigneeId?: string | null; ownerId?: string | null;
  workItemType: { id: string; name: string; icon: string; color: string } | null;
  /** Cờ rủi ro + mô tả (EXC-1786). */
  atRisk?: boolean; riskNote?: string | null;
}
interface Release {
  id: string; name: string; description: string | null; status: string;
  startDate: Date | null; releaseDate: Date | null;
  workItems: Story[];
}

// ========== Modal Backdrop ==========
function Modal({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-full max-w-lg rounded-lg bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body
  );
}

export function ReleasesView({ releases, allStories, spaceId, spaceKey }: {
  releases: Release[]; allStories: Story[]; spaceId: string; spaceKey: string;
}) {
  const router = useRouter();
  // Tạo / sửa / phát hành = "release.manage"; xoá / gộp = "release.delete" (server vẫn kiểm).
  const canManageReleases = useSpaceCan(spaceId)("release.manage");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [panelRelease, setPanelRelease] = useState<Release | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  // Modal states
  const [showCreate, setShowCreate] = useState(false);
  const [editingRelease, setEditingRelease] = useState<Release | null>(null);
  const [mergeReleaseSrc, setMergeReleaseSrc] = useState<Release | null>(null);
  const [releaseToRelease, setReleaseToRelease] = useState<Release | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Release | null>(null);

  // Work item panel (opened from release panel)
  const [workItemPanelOpen, setWorkItemPanelOpen] = useState(false);
  const [panelWorkItem, setPanelWorkItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [workItemLoading, setWorkItemLoading] = useState(false);

  const openWorkItemPanel = useCallback(async (itemId: string) => {
    setWorkItemLoading(true); setWorkItemPanelOpen(true);
    try { setPanelWorkItem(await getWorkItem(itemId)); }
    catch { setWorkItemPanelOpen(false); }
    finally { setWorkItemLoading(false); }
  }, []);

  // Add work item
  const [addingStoryTo, setAddingStoryTo] = useState<string | null>(null);
  const [selectedStory, setSelectedStory] = useState("");

  const assignedIds = new Set(releases.flatMap((r) => r.workItems.map((s) => s.id)));

  const filtered = releases.filter((r) => {
    if (statusFilter !== "all" && r.status !== statusFilter) return false;
    if (search && !r.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const totalCount = releases.length;
  const unreleasedCount = releases.filter((r) => r.status !== "RELEASED").length;

  function taskKey(s: Story) { return s.taskNumber ? `${spaceKey}-${s.taskNumber}` : null; }

  function getProgress(r: Release) {
    if (r.workItems.length === 0) return { done: 0, inProgress: 0, todo: 0, pct: 0, totalPts: 0, donePts: 0 };
    const done = r.workItems.filter((s) => s.status === "DONE").length;
    const inProgress = r.workItems.filter((s) => s.status === "IN_PROGRESS").length;
    const todo = r.workItems.filter((s) => s.status === "TODO").length;
    const totalPts = r.workItems.reduce((a, s) => a + s.points, 0);
    const donePts = r.workItems.filter((s) => s.status === "DONE").reduce((a, s) => a + s.points, 0);
    return { done, inProgress, todo, pct: Math.round((done / r.workItems.length) * 100), totalPts, donePts };
  }

  async function handleAssign(releaseId: string) {
    if (!selectedStory) return;
    try { await assignToRelease(selectedStory, releaseId); toast.success("Added"); setSelectedStory(""); setAddingStoryTo(null); router.refresh(); }
    catch { toast.error("Failed"); }
  }

  async function handleUnassign(itemId: string) {
    try { await assignToRelease(itemId, null); toast.success("Removed"); router.refresh(); }
    catch { toast.error("Failed"); }
  }

  return (
    <div className="space-y-4">
      {/* Header bar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative max-w-[200px]">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search releases"
            className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>

        <div className="w-[150px]">
          <CustomSelect value={statusFilter} onChange={setStatusFilter} options={[
            { value: "all", label: "All statuses" },
            { value: "PLANNING", label: "Unreleased" },
            { value: "IN_PROGRESS", label: "In Progress" },
            { value: "RELEASED", label: "Released" },
          ]} />
        </div>

        <div className="flex-1" />

        <span className="text-[12px] text-slate-400">
          {totalCount} releases ({unreleasedCount} unreleased)
        </span>

        {canManageReleases && (
          <button onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
            Create release
          </button>
        )}
      </div>

      {/* Releases table */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Release</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[100px]">Status</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[200px]">Progress</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[100px]">Start date</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[100px]">Release date</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide max-w-[200px]">Description</th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[80px]">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-[13px] text-slate-400">No releases found</td></tr>
            ) : (
              filtered.map((release) => {
                const p = getProgress(release);

                return (
                  <ReleaseTableRow
                    key={release.id}
                    release={release} progress={p}
                    menuOpen={menuOpenId === release.id}
                    spaceId={spaceId}
                    onRowClick={() => setPanelRelease(release)}
                    onMenuToggle={() => setMenuOpenId(menuOpenId === release.id ? null : release.id)}
                    onEdit={() => { setEditingRelease(release); setMenuOpenId(null); }}
                    onRelease={() => { setReleaseToRelease(release); setMenuOpenId(null); }}
                    onMerge={() => { setMergeReleaseSrc(release); setMenuOpenId(null); }}
                    onDelete={() => { setDeleteTarget(release); setMenuOpenId(null); }}
                  />
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ===== MODALS ===== */}
      {showCreate && <CreateReleaseModal spaceId={spaceId} onClose={() => setShowCreate(false)} onSuccess={() => { setShowCreate(false); router.refresh(); }} />}
      {editingRelease && <EditReleaseModal release={editingRelease} onClose={() => setEditingRelease(null)} onSuccess={() => { setEditingRelease(null); router.refresh(); }} />}
      {mergeReleaseSrc && <MergeReleaseModal source={mergeReleaseSrc} releases={releases} onClose={() => setMergeReleaseSrc(null)} onSuccess={() => { setMergeReleaseSrc(null); router.refresh(); }} />}
      {releaseToRelease && <ReleaseConfirmModal release={releaseToRelease} onClose={() => setReleaseToRelease(null)} onSuccess={() => { setReleaseToRelease(null); router.refresh(); }} />}
      {deleteTarget && <DeleteReleaseModal release={deleteTarget} onClose={() => setDeleteTarget(null)} onSuccess={() => { setDeleteTarget(null); router.refresh(); }} />}

      {/* ===== SIDE PANEL ===== */}
      <SidePanel open={!!panelRelease} onClose={() => setPanelRelease(null)} title={panelRelease?.name ?? "Release"}
        headerExtra={panelRelease ? <Link href={`/spaces/${spaceId}/releases/${panelRelease.id}`} className="text-[11px] text-blue-600 hover:underline">Open full page →</Link> : undefined}>
        {panelRelease && (
          <ReleasePanelContent
            release={panelRelease}
            spaceId={spaceId}
            spaceKey={spaceKey}
            allStories={allStories}
            assignedIds={assignedIds}
            onUnassign={handleUnassign}
            onAssign={handleAssign}
            addingStoryTo={addingStoryTo}
            setAddingStoryTo={setAddingStoryTo}
            selectedStory={selectedStory}
            setSelectedStory={setSelectedStory}
            taskKey={taskKey}
            onOpenWorkItem={openWorkItemPanel}
          />
        )}
      </SidePanel>

      {/* ===== WORK ITEM SIDE PANEL ===== */}
      <SidePanel open={workItemPanelOpen} onClose={() => { setWorkItemPanelOpen(false); setPanelWorkItem(null); }} title={panelWorkItem?.title ?? "Work Item"}
        headerExtra={panelWorkItem ? <Link href={`/spaces/${spaceId}/work-items/${panelWorkItem.id}`} className="text-[11px] text-blue-600 hover:underline">Open full page →</Link> : undefined}>
        {workItemLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelWorkItem ? (
          <WorkItemDetailPanel item={panelWorkItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={[]} epics={[]} workItemTypes={[]} spaceId={spaceId} spaceKey={spaceKey} onOpenItem={openWorkItemPanel}
            onDeleted={() => { setWorkItemPanelOpen(false); setPanelWorkItem(null); }} />
        ) : null}
      </SidePanel>
    </div>
  );
}

// ========== Create Release Modal ==========
function CreateReleaseModal({ spaceId, onClose, onSuccess }: { spaceId: string; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [startDate, setStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [relDate, setRelDate] = useState(new Date().toISOString().split("T")[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Release name is required"); return; }
    setSaving(true);
    try {
      await createRelease({ name: name.trim(), description: desc || undefined, startDate: startDate || undefined, releaseDate: relDate || undefined, spaceId });
      toast.success("Release created");
      onSuccess();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-[16px] font-bold text-slate-900">Create release</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <p className="text-[12px] text-slate-500">Required fields are marked with an asterisk <span className="text-red-500">*</span></p>

          <div>
            <label className="text-[13px] font-medium text-slate-700">Release name <span className="text-red-500">*</span></label>
            <input value={name} onChange={(e) => { setName(e.target.value); setError(""); }}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-blue-400" autoFocus />
            {error && <p className="mt-1 flex items-center gap-1 text-[12px] text-red-500">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
              {error}
            </p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[13px] font-medium text-slate-700">Start date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <div>
              <label className="text-[13px] font-medium text-slate-700">Release date</label>
              <input type="date" value={relDate} onChange={(e) => setRelDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
          </div>

          <div>
            <label className="text-[13px] font-medium text-slate-700">Description</label>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} placeholder="Describe this release..."
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400 resize-none" />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ========== Edit Release Modal ==========
function EditReleaseModal({ release, onClose, onSuccess }: { release: Release; onClose: () => void; onSuccess: () => void }) {
  const [name, setName] = useState(release.name);
  const [desc, setDesc] = useState(release.description ?? "");
  const [status, setStatus] = useState(release.status);
  const [startDate, setStartDate] = useState(release.startDate ? new Date(release.startDate).toISOString().split("T")[0] : "");
  const [relDate, setRelDate] = useState(release.releaseDate ? new Date(release.releaseDate).toISOString().split("T")[0] : "");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await updateRelease(release.id, { name: name.trim(), description: desc, status, startDate: startDate || null, releaseDate: relDate || null });
      toast.success("Updated");
      onSuccess();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose}>
      <form onSubmit={handleSubmit}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-[16px] font-bold text-slate-900">Edit {release.name}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div>
            <label className="text-[13px] font-medium text-slate-700">Release name <span className="text-red-500">*</span></label>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-[13px] font-medium text-slate-700">Start date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
            <div>
              <label className="text-[13px] font-medium text-slate-700">Release date</label>
              <input type="date" value={relDate} onChange={(e) => setRelDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400" />
            </div>
          </div>
          <div>
            <label className="text-[13px] font-medium text-slate-700">Status</label>
            <div className="mt-1">
              <CustomSelect value={status} onChange={setStatus} options={[
                { value: "PLANNING", label: "Unreleased" },
                { value: "IN_PROGRESS", label: "In Progress" },
                { value: "RELEASED", label: "Released" },
              ]} />
            </div>
          </div>
          <div>
            <label className="text-[13px] font-medium text-slate-700">Description</label>
            <textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-blue-400 resize-none" />
          </div>
        </div>
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
          <button type="button" onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
          <button type="submit" disabled={saving}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ========== Merge Release Modal ==========
function MergeReleaseModal({ source, releases, onClose, onSuccess }: { source: Release; releases: Release[]; onClose: () => void; onSuccess: () => void }) {
  const [targetId, setTargetId] = useState("");
  const [saving, setSaving] = useState(false);
  const targets = releases.filter((r) => r.id !== source.id);

  async function handleMerge() {
    if (!targetId) return;
    setSaving(true);
    try {
      await mergeRelease(source.id, targetId);
      toast.success("Merged");
      onSuccess();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose}>
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /><path d="M12 9v4M12 17h.01" /></svg>
          <h2 className="text-[16px] font-bold text-slate-900">Merge {source.name}</h2>
        </div>
        <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
      <div className="px-6 py-5 space-y-4">
        <p className="text-[13px] text-slate-600">
          You can merge this version into another in your space. You can&apos;t undo this.
        </p>
        {source.workItems.length > 0 && (
          <p className="text-[12px] text-amber-700 bg-amber-50 rounded-md px-3 py-2 border border-amber-200">
            {source.workItems.length} work items will be moved to the target release.
          </p>
        )}
        <div>
          <label className="text-[13px] font-medium text-slate-700">Merge {source.name} into <span className="text-red-500">*</span></label>
          <div className="mt-1">
            <CustomSelect value={targetId} onChange={setTargetId} placeholder="Select version"
              options={targets.map((r) => ({ value: r.id, label: r.name }))} />
          </div>
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
        <button onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
        <button onClick={handleMerge} disabled={!targetId || saving}
          className="rounded-md bg-amber-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
          {saving ? "Merging..." : "Merge"}
        </button>
      </div>
    </Modal>
  );
}

// ========== Release Confirm Modal ==========
function ReleaseConfirmModal({ release, onClose, onSuccess }: { release: Release; onClose: () => void; onSuccess: () => void }) {
  const [saving, setSaving] = useState(false);

  async function handleRelease() {
    setSaving(true);
    try {
      await releaseVersion(release.id);
      toast.success("Released!");
      onSuccess();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  const p = release.workItems.length > 0
    ? { done: release.workItems.filter((s) => s.status === "DONE").length, total: release.workItems.length }
    : { done: 0, total: 0 };

  return (
    <Modal onClose={onClose}>
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
        <h2 className="text-[16px] font-bold text-slate-900">Release {release.name}</h2>
        <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
      <div className="px-6 py-5 space-y-3">
        <p className="text-[13px] text-slate-600">
          Mark <strong>{release.name}</strong> as Released? The release date will be set to today.
        </p>
        {p.total > 0 && p.done < p.total && (
          <p className="text-[12px] text-amber-700 bg-amber-50 rounded-md px-3 py-2 border border-amber-200">
            Warning: {p.total - p.done} of {p.total} work items are not yet done.
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
        <button onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
        <button onClick={handleRelease} disabled={saving}
          className="rounded-md bg-green-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-green-700 disabled:opacity-50">
          {saving ? "Releasing..." : "Release"}
        </button>
      </div>
    </Modal>
  );
}

// ========== Delete Release Modal ==========
function DeleteReleaseModal({ release, onClose, onSuccess }: { release: Release; onClose: () => void; onSuccess: () => void }) {
  const [saving, setSaving] = useState(false);

  async function handleDelete() {
    setSaving(true);
    try {
      await deleteRelease(release.id);
      toast.success("Deleted");
      onSuccess();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  return (
    <Modal onClose={onClose}>
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
        <h2 className="text-[16px] font-bold text-red-600">Delete {release.name}</h2>
        <button onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>
      </div>
      <div className="px-6 py-5 space-y-3">
        <p className="text-[13px] text-slate-600">
          Are you sure you want to delete <strong>{release.name}</strong>? This action cannot be undone.
        </p>
        {release.workItems.length > 0 && (
          <p className="text-[12px] text-red-700 bg-red-50 rounded-md px-3 py-2 border border-red-200">
            {release.workItems.length} work items will be unassigned from this release.
          </p>
        )}
      </div>
      <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100">
        <button onClick={onClose} className="rounded-md px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">Cancel</button>
        <button onClick={handleDelete} disabled={saving}
          className="rounded-md bg-red-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50">
          {saving ? "Deleting..." : "Delete"}
        </button>
      </div>
    </Modal>
  );
}

// ========== Release Table Row ==========
function ReleaseTableRow({ release, progress: p, menuOpen, spaceId, onRowClick, onMenuToggle, onEdit, onRelease, onMerge, onDelete }: {
  release: Release; progress: { done: number; inProgress: number; todo: number; pct: number; totalPts: number; donePts: number };
  menuOpen: boolean; spaceId: string;
  onRowClick: () => void; onMenuToggle: () => void; onEdit: () => void; onRelease: () => void;
  onMerge: () => void; onDelete: () => void;
}) {
  const can = useSpaceCan(spaceId);
  const canManage = can("release.manage");
  const canDelete = can("release.delete");
  return (
    <tr className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors cursor-pointer" onClick={onRowClick}>
      <td className="px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-blue-600 hover:underline cursor-pointer">{release.name}</span>
        </div>
      </td>
      <td className="px-4 py-3">
        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${STATUS_BADGE[release.status] ?? ""}`}>
          {STATUS_LABELS[release.status] ?? release.status}
        </span>
      </td>
      <td className="px-4 py-3">
        {release.workItems.length === 0 ? (
          <span className="text-[11px] text-slate-400">No work items</span>
        ) : (
          <div className="flex items-center gap-2">
            <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden flex">
              {p.done > 0 && <div className="h-full bg-green-500" style={{ width: `${(p.done / release.workItems.length) * 100}%` }} />}
              {p.inProgress > 0 && <div className="h-full bg-blue-400" style={{ width: `${(p.inProgress / release.workItems.length) * 100}%` }} />}
            </div>
            <span className="text-[10px] text-slate-500 shrink-0 w-[60px] text-right">{p.done}/{release.workItems.length} done</span>
          </div>
        )}
      </td>
      <td className="px-4 py-3 text-[12px] text-slate-500">{release.startDate ? formatDate(release.startDate) : "—"}</td>
      <td className="px-4 py-3 text-[12px] text-slate-500">{release.releaseDate ? formatDate(release.releaseDate) : "—"}</td>
      <td className="px-4 py-3 text-[12px] text-slate-500 max-w-[200px] truncate">{release.description || "—"}</td>
      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-end relative">
          {(canManage || canDelete) && <button onClick={onMenuToggle} aria-label="Release options" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" />
            </svg>
          </button>}
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={onMenuToggle} />
              <div className="absolute right-0 top-8 z-40 w-40 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
                {canManage && release.status !== "RELEASED" && (
                  <button onClick={onRelease} className="w-full px-3 py-2 text-left text-[12px] text-slate-700 hover:bg-slate-50">Release</button>
                )}
                {canDelete && <button onClick={onMerge} className="w-full px-3 py-2 text-left text-[12px] text-slate-700 hover:bg-slate-50">Merge</button>}
                {canManage && <button onClick={onEdit} className="w-full px-3 py-2 text-left text-[12px] text-slate-700 hover:bg-slate-50">Edit</button>}
                {canDelete && <button onClick={onDelete} className="w-full px-3 py-2 text-left text-[12px] text-red-600 hover:bg-red-50">Delete</button>}
              </div>
            </>
          )}
        </div>
      </td>
    </tr>
  );
}

// ========== Release Side Panel Content ==========
function ReleasePanelContent({ release, spaceId, spaceKey, allStories, assignedIds, onUnassign, onAssign, addingStoryTo, setAddingStoryTo, selectedStory, setSelectedStory, taskKey, onOpenWorkItem }: {
  release: Release; spaceId: string; spaceKey: string;
  allStories: Story[]; assignedIds: Set<string>;
  onUnassign: (id: string) => void; onAssign: (releaseId: string) => void;
  addingStoryTo: string | null; setAddingStoryTo: (v: string | null) => void;
  selectedStory: string; setSelectedStory: (v: string) => void;
  taskKey: (s: Story) => string | null;
  onOpenWorkItem: (id: string) => void;
}) {
  const router = useRouter();
  // Sửa release = "release.manage"; gán / gỡ việc khỏi release = sửa CHÍNH việc đó: "issue.edit", hoặc "issue.edit_own"
  // khi là việc của mình (server vẫn kiểm).
  const can = useSpaceCan(spaceId);
  const canOn = useSpaceCanOn(spaceId);
  const canManage = can("release.manage");
  const canAssignAny = can("issue.edit") || can("issue.edit_own");
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(release.status);
  const [description, setDescription] = useState(release.description ?? "");
  const [startDate, setStartDate] = useState(release.startDate ? new Date(release.startDate).toISOString().split("T")[0] : "");
  const [relDate, setRelDate] = useState(release.releaseDate ? new Date(release.releaseDate).toISOString().split("T")[0] : "");

  const done = release.workItems.filter((s) => s.status === "DONE").length;
  const inProgress = release.workItems.filter((s) => s.status === "IN_PROGRESS").length;
  const todo = release.workItems.filter((s) => s.status === "TODO").length;
  const totalPts = release.workItems.reduce((a, s) => a + s.points, 0);
  const donePts = release.workItems.filter((s) => s.status === "DONE").reduce((a, s) => a + s.points, 0);
  const pct = release.workItems.length > 0 ? Math.round((done / release.workItems.length) * 100) : 0;
  const addingHere = addingStoryTo === release.id;
  // Chỉ đưa vào ô chọn việc người xem sửa được.
  const unassignedWorkItems = allStories.filter((s) => !assignedIds.has(s.id) && canOn("issue.edit", s));

  async function handleSave() {
    setSaving(true);
    try {
      await updateRelease(release.id, {
        status, description,
        startDate: startDate || null,
        releaseDate: relDate || null,
      });
      toast.success("Saved"); router.refresh();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  return (
    <div className="p-5 space-y-5">
      {/* Editable fields — không có "release.manage" → khoá cả khối */}
      <fieldset disabled={!canManage} className="min-w-0 space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] text-slate-500">Status</label>
          <CustomSelect value={status} onChange={setStatus} options={[
            { value: "PLANNING", label: "Unreleased" },
            { value: "IN_PROGRESS", label: "In Progress" },
            { value: "RELEASED", label: "Released" },
          ]} />
        </div>
        <div className="space-y-1 col-span-1" />
        <div className="space-y-1">
          <label className="text-[11px] text-slate-500">Start date</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] text-slate-500">Release date</label>
          <input type="date" value={relDate} onChange={(e) => setRelDate(e.target.value)}
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-[11px] text-slate-500">Description</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Add a description..."
          className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none" />
      </div>
      </fieldset>

      {/* Progress */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12px] font-semibold text-slate-700">Progress</span>
          <span className="text-[12px] font-bold text-slate-600">{pct}%</span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
          {done > 0 && <div className="h-full bg-green-500" style={{ width: `${(done / release.workItems.length) * 100}%` }} />}
          {inProgress > 0 && <div className="h-full bg-blue-400" style={{ width: `${(inProgress / release.workItems.length) * 100}%` }} />}
        </div>
        <div className="flex items-center gap-4 text-[11px]">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" /> Done: {done}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-400" /> In progress: {inProgress}</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-slate-300" /> To do: {todo}</span>
        </div>
        {totalPts > 0 && <div className="text-[11px] text-slate-400">{donePts}/{totalPts} story points</div>}
      </div>

      {/* Work items */}
      <div>
        <h3 className="text-[13px] font-semibold text-slate-800 mb-2">Work Items ({release.workItems.length})</h3>

        {release.workItems.length > 0 ? (
          <div className="rounded-lg border border-slate-200 overflow-hidden">
            {release.workItems.map((item) => {
              const key = taskKey(item);
              return (
                <div key={item.id} className="group flex items-center gap-2 px-3 py-2 border-b border-slate-100 last:border-0 hover:bg-slate-50/80">
                  {item.workItemType && <WorkItemTypeIcon type={item.workItemType} size={14} />}
                  {key && <button onClick={() => onOpenWorkItem(item.id)} className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-500 hover:text-blue-600">{key}</button>}
                  <RiskFlagBadge item={item} />
                  <button onClick={() => onOpenWorkItem(item.id)} className="flex-1 min-w-0 truncate text-left text-[12px] font-medium text-slate-800 hover:text-blue-600">{item.title}</button>
                  <span className={`shrink-0 inline-flex rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${WORK_ITEM_STATUS_BADGE[item.status] ?? ""}`}>{item.status.replace(/_/g, " ")}</span>
                  {canOn("issue.edit", item) && <button onClick={() => onUnassign(item.id)} className="shrink-0 opacity-0 group-hover:opacity-100 rounded p-0.5 text-slate-300 hover:text-red-500 transition-opacity" title="Remove">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
                  </button>}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="py-4 text-center text-[12px] text-slate-400 rounded-lg border border-dashed border-slate-200">No work items</p>
        )}

        {addingHere ? (
          <div className="flex items-center gap-2 mt-2">
            <div className="flex-1">
              <CustomSelect value={selectedStory} onChange={setSelectedStory} placeholder="Select work item..."
                options={unassignedWorkItems.map((s) => ({ value: s.id, label: `${s.taskNumber ? spaceKey + "-" + s.taskNumber + " " : ""}${s.title}` }))} />
            </div>
            <button onClick={() => onAssign(release.id)} disabled={!selectedStory}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Add</button>
            <button onClick={() => { setAddingStoryTo(null); setSelectedStory(""); }} className="text-[11px] text-slate-500 hover:text-slate-700">Cancel</button>
          </div>
        ) : canAssignAny && (
          <button onClick={() => setAddingStoryTo(release.id)} className="mt-2 flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
            Add work item
          </button>
        )}
      </div>

      {/* Save */}
      {canManage && <div className="sticky bottom-0 bg-white border-t border-slate-100 pt-3 -mx-5 px-5 pb-3">
        <button onClick={handleSave} disabled={saving}
          className="h-9 w-full rounded-md bg-blue-600 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {saving ? "Saving..." : "Save Changes"}
        </button>
      </div>}
    </div>
  );
}
