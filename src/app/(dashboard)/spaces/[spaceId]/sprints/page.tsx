"use client";

import { useState, useEffect, useCallback } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ChevronRight, Pencil } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatDate } from "@/lib/format-date";
import {
  getSprints,
  createSprint,
  startSprint,
  completeSprint,
  deleteSprint,
  getSprintMetrics,
  getSprintBurndown,
} from "@/actions/sprints";
import { getSpace } from "@/actions/spaces";
// ssr:false dynamic import — removes recharts from this route's First Load JS.
const SprintBurndown = dynamic(
  () => import("@/components/spaces/sprint-charts").then((m) => m.SprintBurndown),
  { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-xl bg-slate-100" /> },
);
const SprintVelocity = dynamic(
  () => import("@/components/spaces/sprint-charts").then((m) => m.SprintVelocity),
  { ssr: false, loading: () => <div className="h-72 animate-pulse rounded-xl bg-slate-100" /> },
);
import { SprintReport } from "@/components/spaces/sprint-report";
import { SprintGoalText } from "@/components/spaces/sprint-goal-text";
import { actionErrorMessage } from "@/lib/action-error";
import { useSpaceCan } from "@/components/spaces/space-permissions-context";
import { SprintBulkCreateDialog } from "@/components/spaces/sprint-bulk-create-dialog";
import { SprintEditDialog } from "@/components/spaces/sprint-edit-dialog";
import { shiftEndDate, suggestNextSprint } from "@/lib/sprint-naming";
import { isSprintShownByDefault } from "@/lib/sprint-visibility";
import { vnToday } from "@/lib/calendar-time";
import { SprintListSettings } from "@/components/spaces/sprint-list-settings";
import { SprintItemsInline, type SprintInlineItem } from "@/components/spaces/sprint-items-inline";
import { TaskPanelProvider } from "@/components/projects/tasks/task-panel";

/** Trình duyệt nhớ "Hiện cả sprint đã xong" (owner 2026-11-05: mặc định chỉ sprint đã xong ~1 tuần gần đây + hiện tại / sắp tới). */
const SHOW_ALL_COMPLETED_KEY = "sprints-show-all-completed";

const SPRINT_STATUS_BADGE: Record<string, string> = {
  PLANNING: "bg-slate-100 text-slate-600 border-slate-200",
  ACTIVE: "bg-blue-50 text-blue-700 border-blue-200",
  COMPLETED: "bg-green-50 text-green-700 border-green-200",
};

interface SprintData {
  id: string;
  name: string;
  goal: string | null;
  status: string;
  startDate: Date | string | null;
  endDate: Date | string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
  productGoals?: { productId: string; goal: string }[];
  workItems: (SprintInlineItem & { priority: string })[];
}

export default function SprintsPage() {
  const router = useRouter();
  const params = useParams<{ spaceId: string }>();
  const spaceId = params.spaceId;
  // Nút ghi theo vai trò (server vẫn kiểm): tạo / bắt đầu / hoàn thành = "sprint.manage"; xoá = "sprint.delete".
  const can = useSpaceCan(spaceId);
  const canManageSprints = can("sprint.manage");
  const canDeleteSprints = can("sprint.delete");

  const [sprints, setSprints] = useState<SprintData[]>([]);
  const [metrics, setMetrics] = useState<Awaited<ReturnType<typeof getSprintMetrics>>>([]);
  const [burndown, setBurndown] = useState<Awaited<ReturnType<typeof getSprintBurndown>>>(null);
  const [spaceName, setSpaceName] = useState("");
  const [spaceKey, setSpaceKey] = useState("");
  const [showAllCompleted, setShowAllCompleted] = useState(false);
  /** Thẻ sprint đang mở danh sách việc. */
  const [openSprints, setOpenSprints] = useState<ReadonlySet<string>>(() => new Set());
  const [loading, setLoading] = useState(true);

  // Create form
  const [showForm, setShowForm] = useState(false);
  const [formName, setFormName] = useState("");
  const [formGoal, setFormGoal] = useState("");
  const [formStartDate, setFormStartDate] = useState("");
  const [formEndDate, setFormEndDate] = useState("");
  const [creating, setCreating] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editSprint, setEditSprint] = useState<SprintData | null>(null);

  // Confirm dialogs
  const [confirmComplete, setConfirmComplete] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [sprintsData, space, metricsData] = await Promise.all([
        getSprints(spaceId),
        getSpace(spaceId),
        getSprintMetrics(spaceId),
      ]);
      setSprints(sprintsData as SprintData[]);
      setMetrics(metricsData);
      setSpaceName(space?.name ?? "");
      setSpaceKey(space?.key ?? "");

      // Real burndown for the active sprint (null when none is running)
      const activeSprint = sprintsData.find((s) => s.status === "ACTIVE");
      setBurndown(activeSprint ? await getSprintBurndown(activeSprint.id) : null);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to load sprints"));
    } finally {
      setLoading(false);
    }
  }, [spaceId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Đọc sau khi gắn vào trang (server không có localStorage); chỉ ghi khi người dùng bấm.
  useEffect(() => {
    try {
      setShowAllCompleted(window.localStorage.getItem(SHOW_ALL_COMPLETED_KEY) === "1");
    } catch {
      // Chặn đọc (chế độ riêng tư…) → mặc định ẩn sprint đã xong cũ.
    }
  }, []);

  function changeShowAllCompleted(value: boolean) {
    setShowAllCompleted(value);
    try {
      window.localStorage.setItem(SHOW_ALL_COMPLETED_KEY, value ? "1" : "0");
    } catch {
      // Chặn lưu → chỉ nhớ trong lần mở trang này.
    }
  }

  function toggleSprintItems(id: string) {
    setOpenSprints((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Mở form → điền sẵn tên + ngày nối tiếp sprint cuối (chỉ gợi ý, sửa được).
  function toggleForm() {
    if (!showForm) {
      const next = suggestNextSprint(sprints);
      setFormName(next?.name ?? "");
      setFormStartDate(next?.startDate ?? "");
      setFormEndDate(next?.endDate ?? "");
    }
    setShowForm(!showForm);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!formName.trim()) return;
    setCreating(true);
    try {
      await createSprint({
        name: formName.trim(),
        goal: formGoal.trim() || undefined,
        startDate: formStartDate || undefined,
        endDate: formEndDate || undefined,
        spaceId,
      });
      toast.success("Sprint created");
      setFormName("");
      setFormGoal("");
      setFormStartDate("");
      setFormEndDate("");
      setShowForm(false);
      await fetchData();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to create sprint"));
    } finally {
      setCreating(false);
    }
  }

  async function handleStart(id: string) {
    try {
      await startSprint(id);
      toast.success("Sprint started");
      await fetchData();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to start sprint"));
    }
  }

  async function handleComplete(id: string) {
    setConfirmComplete(null);
    try {
      await completeSprint(id);
      toast.success("Sprint completed");
      await fetchData();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to complete sprint"));
    }
  }

  async function handleDelete(id: string) {
    setConfirmDelete(null);
    try {
      await deleteSprint(id);
      toast.success("Sprint deleted");
      await fetchData();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to delete sprint"));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-[13px] text-slate-400">
        Loading...
      </div>
    );
  }

  const today = vnToday();
  const shownSprints = showAllCompleted ? sprints : sprints.filter((s) => isSprintShownByDefault(s, today));
  const hiddenCount = sprints.length - shownSprints.length;

  return (
    <TaskPanelProvider onClose={() => void fetchData()}>
      <div className="space-y-6 animate-fade-in">
        {/* Back link */}
        <button
          type="button"
          onClick={() => router.push(`/spaces/${spaceId}`)}
          className="inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-700 transition-colors"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to {spaceName || "Space"}
        </button>

        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Sprints</h1>
            <p className="mt-1 text-[14px] text-slate-500">
              Plan and manage sprints for {spaceName}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <SprintListSettings showAll={showAllCompleted} hiddenCount={hiddenCount} onShowAllChange={changeShowAllCompleted} />
            {canManageSprints && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setBulkOpen(true)}
                  className="h-9 border-slate-200 px-4 text-[13px] font-medium text-slate-700"
                >
                  Tạo hàng loạt
                </Button>
                <Button
                  type="button"
                  onClick={toggleForm}
                  className="h-9 bg-blue-600 px-4 text-[13px] font-medium shadow-sm hover:bg-blue-700"
                >
                  {showForm ? "Cancel" : "New Sprint"}
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Create sprint form */}
        {showForm && canManageSprints && (
          <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
            <CardContent className="pt-5">
              <form onSubmit={handleCreate} className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[13px] font-medium text-slate-700">Sprint Name</Label>
                  <Input
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="e.g. Sprint 1"
                    required
                    autoFocus
                    className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div className="space-y-2">
                  <Label className="text-[13px] font-medium text-slate-700">Goal (optional)</Label>
                  <Input
                    value={formGoal}
                    onChange={(e) => setFormGoal(e.target.value)}
                    placeholder="Sprint goal..."
                    className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-[13px] font-medium text-slate-700">Start Date</Label>
                    <Input
                      type="date"
                      value={formStartDate}
                      onChange={(e) => {
                        setFormEndDate(shiftEndDate(formStartDate, formEndDate, e.target.value));
                        setFormStartDate(e.target.value);
                      }}
                      className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-[13px] font-medium text-slate-700">End Date</Label>
                    <Input
                      type="date"
                      value={formEndDate}
                      onChange={(e) => setFormEndDate(e.target.value)}
                      className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={creating}
                    className="h-9 bg-blue-600 px-5 text-[13px] font-medium shadow-sm hover:bg-blue-700"
                  >
                    {creating ? "Creating..." : "Create Sprint"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Sprint list */}
        {sprints.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-slate-400">
            No sprints yet. Create your first sprint to get started.
          </div>
        ) : (
          <div className="space-y-4">
            {shownSprints.map((sprint) => {
              const totalStories = sprint.workItems.length;
              const doneStories = sprint.workItems.filter((s) => s.status === "DONE").length;
              const totalPoints = sprint.workItems.reduce((sum, s) => sum + (s.points ?? 0), 0);
              const progress = totalStories > 0 ? Math.round((doneStories / totalStories) * 100) : 0;
              const isActive = sprint.status === "ACTIVE";
              const itemsOpen = openSprints.has(sprint.id);
              const itemsId = `sprint-items-${sprint.id}`;

              return (
                <Card
                  key={sprint.id}
                  className={`border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)] transition-all ${
                    isActive ? "ring-2 ring-blue-200" : ""
                  }`}
                >
                  <CardContent className="space-y-3 pt-4">
                    {/* Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <h3 className="min-w-0 text-[14px] font-semibold text-slate-900 [overflow-wrap:anywhere]">
                          <Link href={`/spaces/${spaceId}/sprints/${sprint.id}`} className="rounded-sm hover:text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50">
                            {sprint.name}
                          </Link>
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            SPRINT_STATUS_BADGE[sprint.status] ?? "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {sprint.status}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600">
                            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-blue-500" />
                            Active
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/spaces/${spaceId}/sprints/${sprint.id}`}
                          className="rounded-md px-2 py-1 text-[12px] font-medium text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                        >
                          Chi tiết
                        </Link>
                        {canManageSprints && (
                          <button
                            type="button"
                            onClick={() => setEditSprint(sprint)}
                            aria-label={`Sửa ${sprint.name}`}
                            title="Sửa sprint"
                            className="rounded-md p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                          >
                            <Pencil size={14} aria-hidden />
                          </button>
                        )}
                        {canManageSprints && sprint.status === "PLANNING" && (
                          <Button
                            type="button"
                            onClick={() => handleStart(sprint.id)}
                            className="h-7 bg-blue-600 px-3 text-[11px] font-medium shadow-sm hover:bg-blue-700"
                          >
                            Start Sprint
                          </Button>
                        )}
                        {canManageSprints && sprint.status === "ACTIVE" && (
                          <Button
                            type="button"
                            onClick={() => setConfirmComplete(sprint.id)}
                            className="h-7 bg-green-600 px-3 text-[11px] font-medium shadow-sm hover:bg-green-700"
                          >
                            Complete Sprint
                          </Button>
                        )}
                        {canDeleteSprints && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(sprint.id)}
                            aria-label={`Xoá ${sprint.name}`}
                            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-500"
                          >
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                              <path d="M4 4L12 12M12 4L4 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Goal */}
                    {sprint.goal && (
                      <SprintGoalText key={sprint.id} goal={sprint.goal} textClassName="text-[13px] leading-5" />
                    )}

                    {/* Date range + stats */}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-500">
                      {sprint.startDate && (
                        <span>
                          {formatDate(sprint.startDate).split(" ").slice(1).join(" ")}
                          {sprint.endDate && ` - ${formatDate(sprint.endDate).split(" ").slice(1).join(" ")}`}
                        </span>
                      )}
                      <span>
                        {totalStories} stor{totalStories !== 1 ? "ies" : "y"}
                      </span>
                      <span>{totalPoints} points</span>
                      <button
                        type="button"
                        data-sprint-items-toggle
                        aria-expanded={itemsOpen}
                        aria-controls={itemsId}
                        onClick={() => toggleSprintItems(sprint.id)}
                        className="-my-0.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-blue-700 transition-colors hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                      >
                        <ChevronRight size={14} aria-hidden className={`transition-transform duration-150 motion-reduce:transition-none ${itemsOpen ? "rotate-90" : ""}`} />
                        {itemsOpen ? "Ẩn việc" : `Xem ${totalStories} việc`}
                      </button>
                    </div>

                    {/* Progress bar */}
                    {totalStories > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-slate-500">
                            {doneStories}/{totalStories} done
                          </span>
                          <span className="font-medium text-slate-700">{progress}%</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full w-full rounded-full bg-blue-500 transition-transform"
                            style={{ transform: `scaleX(${progress / 100})`, transformOrigin: "left" }}
                          />
                        </div>
                      </div>
                    )}

                    {itemsOpen && <SprintItemsInline id={itemsId} items={sprint.workItems} spaceId={spaceId} spaceKey={spaceKey} />}
                  </CardContent>
                </Card>
              );
            })}
            {hiddenCount > 0 && (
              <p data-sprint-hidden className="flex flex-wrap items-center justify-center gap-x-2 text-center text-[13px] text-slate-500">
                Đang ẩn {hiddenCount} sprint đã xong cũ hơn 1 tuần.
                <button
                  type="button"
                  onClick={() => changeShowAllCompleted(true)}
                  className="rounded font-semibold text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                >
                  Hiện cả sprint đã xong
                </button>
              </p>
            )}
          </div>
        )}

        {/* Charts */}
        {metrics.length > 0 && (
          <div className="grid gap-5 md:grid-cols-2">
            <SprintBurndown
              name={sprints.find((s) => s.status === "ACTIVE")?.name ?? "Sprint"}
              data={burndown}
            />
            <SprintVelocity metrics={metrics} />
          </div>
        )}

        {/* Sprint Reports for completed sprints */}
        {shownSprints.filter((s) => s.status === "COMPLETED").map((sprint) => (
          <SprintReport
            key={sprint.id}
            sprint={sprint as SprintData}
            spaceKey={spaceName}
          />
        ))}

        {editSprint && (
          <SprintEditDialog
            sprint={editSprint}
            onClose={() => setEditSprint(null)}
            onSaved={() => {
              setEditSprint(null);
              fetchData();
            }}
          />
        )}

        {bulkOpen && (
          <SprintBulkCreateDialog
            spaceId={spaceId}
            sprints={sprints}
            onClose={() => setBulkOpen(false)}
            onCreated={() => {
              setBulkOpen(false);
              fetchData();
            }}
          />
        )}

        <ConfirmDialog
          open={confirmComplete !== null}
          title="Complete this sprint?"
          description="Việc chưa xong sẽ chuyển sang sprint kế tiếp (chưa có sprint kế tiếp thì về Backlog)."
          confirmLabel="Complete"
          onConfirm={() => {
            if (confirmComplete) handleComplete(confirmComplete);
          }}
          onCancel={() => setConfirmComplete(null)}
        />

        <ConfirmDialog
          open={confirmDelete !== null}
          title="Delete this sprint?"
          description="Stories will be unassigned."
          confirmLabel="Delete"
          variant="danger"
          onConfirm={() => {
            if (confirmDelete) handleDelete(confirmDelete);
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      </div>
    </TaskPanelProvider>
  );
}
