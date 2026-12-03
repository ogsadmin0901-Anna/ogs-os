"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomSelect } from "@/components/custom-select";
import { personOption, EmptyOptionAvatar } from "@/components/ui/person-option";
import { updateBug, deleteBug } from "@/actions/bugs";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { SEVERITY_BADGE } from "@/lib/constants";
import { actionErrorMessage } from "@/lib/action-error";

const STATUS_PILL: Record<string, string> = {
  RESOLVED: "border-green-200 bg-green-50 text-green-700",
  IN_PROGRESS: "border-blue-200 bg-blue-50 text-blue-700",
  NEW: "border-slate-200 bg-slate-100 text-slate-600",
};
const STATUS_PILL_LABEL: Record<string, string> = { NEW: "New", IN_PROGRESS: "In Progress", RESOLVED: "Resolved" };
const SEVERITY_PILL_LABEL: Record<string, string> = { CRITICAL: "Critical", MAJOR: "Major", MINOR: "Minor" };

interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
}

interface User {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

interface Product {
  id: string;
  name: string;
}

interface BugHistoryEntry {
  id: string;
  fromStatus: string;
  toStatus: string;
  note: string | null;
  createdAt: Date;
  changedBy: { id: string; name: string; avatarUrl?: string | null };
}

interface Bug {
  id: string;
  bugNumber: number;
  title: string;
  description: string;
  productId: string | null;
  environment: string;
  severity: string;
  status: string;
  stepsToReproduce: string | null;
  rootCause: string | null;
  solution: string | null;
  expectedSolveDate?: Date | null;
  resolvedAt: Date | null;
  resolvedBy: { id: string; name: string } | null;
  assigneeId: string | null;
  createdAt: Date;
  reporter: { id: string; name: string };
  attachments: Attachment[];
  history: BugHistoryEntry[];
}

interface Props {
  bug: Bug;
  users: User[];
  products: Product[];
  userRole: string;
}

export function BugDetailEditor({ bug, users, products, userRole }: Props) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [title, setTitle] = useState(bug.title);
  const [description, setDescription] = useState(bug.description);
  const [productId, setProductId] = useState(bug.productId ?? "");
  const [environment, setEnvironment] = useState(bug.environment);
  const [severity, setSeverity] = useState(bug.severity);
  const [status, setStatus] = useState(bug.status);
  const [stepsToReproduce, setStepsToReproduce] = useState(bug.stepsToReproduce ?? "");
  const [rootCause, setRootCause] = useState(bug.rootCause ?? "");
  const [solution, setSolution] = useState(bug.solution ?? "");
  const [assigneeId, setAssigneeId] = useState(bug.assigneeId ?? "");
  const [expectedSolveDate, setExpectedSolveDate] = useState(
    bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toISOString().split("T")[0] : ""
  );

  const isDev = userRole === "DEV";

  async function handleSave() {
    setSaving(true);
    try {
      if (isDev) {
        await updateBug(bug.id, {
          status,
          rootCause: rootCause || undefined,
          solution: solution || undefined,
          expectedSolveDate: expectedSolveDate || undefined,
        });
      } else {
        await updateBug(bug.id, {
          title,
          description,
          productId: productId || undefined,
          environment,
          severity,
          status,
          stepsToReproduce: stepsToReproduce || undefined,
          rootCause: rootCause || undefined,
          solution: solution || undefined,
          assigneeId: assigneeId || null,
          expectedSolveDate: expectedSolveDate || undefined,
        });
      }
      toast.success("Saved");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Delete this bug?")) return;
    setDeleting(true);
    try {
      await deleteBug(bug.id);
      toast.success("Deleted");
      router.push("/bugs");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to delete"));
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-1 bg-white p-4">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/bugs")}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
              <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <p className="text-[12px] text-slate-400">
            Reported by{" "}
            <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="hover:underline">
              {bug.reporter.name}
            </UserCardTrigger>{" "}
            · {formatDate(bug.createdAt)}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={handleSave}
            disabled={saving}
            className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
          >
            {saving ? "Saving..." : "Save"}
          </Button>
          {!isDev && (
            <Button
              variant="outline"
              onClick={handleDelete}
              disabled={deleting}
              className="h-9 border-red-200 text-[13px] font-medium text-red-500 hover:bg-red-50"
            >
              {deleting ? "..." : "Delete"}
            </Button>
          )}
        </div>
      </div>

      {/* Hero — phẳng, không card/strip màu */}
      <div className="space-y-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[severity] ?? "border-slate-200 bg-slate-100 text-slate-600"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
            {SEVERITY_PILL_LABEL[severity] ?? severity}
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_PILL[status] ?? "border-slate-200 bg-slate-100 text-slate-600"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
            {STATUS_PILL_LABEL[status] ?? status}
          </span>
          <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-tight text-red-600">BUG-{bug.bugNumber}</span>
        </div>
        <h1 className="text-[20px] font-bold leading-tight tracking-[-0.01em] text-slate-900">{title || "Untitled bug"}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
          <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="gap-1.5 font-medium text-slate-600 hover:underline">
            {bug.reporter.name}
          </UserCardTrigger>
          <span className="inline-flex items-center gap-1.5">{formatDate(bug.createdAt)}</span>
          {bug.resolvedBy && bug.resolvedAt && (
            <span className="inline-flex items-center gap-1.5">Resolved by{" "}
              <UserCardTrigger userId={bug.resolvedBy.id} name={bug.resolvedBy.name} className="hover:underline">
                <strong className="font-medium text-slate-600">{bug.resolvedBy.name}</strong>
              </UserCardTrigger>
            </span>
          )}
        </div>
      </div>

      {/* Basic Info */}
      <Section title="Details" accent="blue">
        <div className="space-y-4">
          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-slate-400">Title</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isDev}
              className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white disabled:opacity-60"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-5">
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Product</Label>
              <CustomSelect
                value={productId}
                onChange={setProductId}
                disabled={isDev}
                placeholder="Select product"
                options={[{ value: "", label: "No product" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Environment</Label>
              <CustomSelect
                value={environment}
                onChange={setEnvironment}
                disabled={isDev}
                options={[{ value: "PRODUCTION", label: "Production" }, { value: "BETA", label: "Beta" }]}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Severity</Label>
              <CustomSelect
                value={severity}
                onChange={setSeverity}
                disabled={isDev}
                options={[{ value: "CRITICAL", label: "Critical" }, { value: "MAJOR", label: "Major" }, { value: "MINOR", label: "Minor" }]}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Status</Label>
              <CustomSelect
                value={status}
                onChange={setStatus}
                options={[{ value: "NEW", label: "New" }, { value: "IN_PROGRESS", label: "In Progress" }, { value: "RESOLVED", label: "Resolved" }]}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">PIC</Label>
              <CustomSelect
                value={assigneeId}
                onChange={setAssigneeId}
                disabled={isDev}
                placeholder="Unassigned"
                options={[{ value: "", label: "Unassigned", leading: <EmptyOptionAvatar /> }, ...users.map((u) => personOption(u))]}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-slate-400">Description</Label>
            <RichTextEditor value={description} onChange={setDescription} placeholder="Describe the bug..." readOnly={isDev} upload={{ kind: "bug", entityId: bug.id }} />
          </div>

          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-slate-400">Steps to Reproduce</Label>
            <Textarea
              value={stepsToReproduce}
              onChange={(e) => setStepsToReproduce(e.target.value)}
              disabled={isDev}
              rows={3}
              placeholder="1. Go to...&#10;2. Click on...&#10;3. Observe..."
              className="border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white disabled:opacity-60"
            />
          </div>
        </div>
      </Section>

      {/* Fix Info */}
      <Section title="Root cause & solution" accent="emerald">
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Root Cause</Label>
              <Textarea
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                rows={3}
                placeholder="What caused this bug?"
                className="border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Solution</Label>
              <Textarea
                value={solution}
                onChange={(e) => setSolution(e.target.value)}
                rows={3}
                placeholder="How was this fixed?"
                className="border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Expected Solve Date</Label>
              <Input
                type="date"
                value={expectedSolveDate}
                onChange={(e) => setExpectedSolveDate(e.target.value)}
                className="h-10 w-[180px] border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white"
              />
            </div>
            {expectedSolveDate && bug.status !== "RESOLVED" && (() => {
              const isOverdue = new Date(expectedSolveDate) < new Date();
              return (
                <span className={`mt-6 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${isOverdue ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                  {isOverdue ? "Overdue" : "On Track"}
                </span>
              );
            })()}
          </div>

          {bug.resolvedBy && bug.resolvedAt && (
            <div className="rounded-lg border border-green-200 bg-green-50/50 p-3">
              <p className="text-[13px] text-green-700">
                Resolved by{" "}
                <UserCardTrigger userId={bug.resolvedBy.id} name={bug.resolvedBy.name} className="hover:underline">
                  <span className="font-semibold">{bug.resolvedBy.name}</span>
                </UserCardTrigger>{" "}
                at {formatDate(bug.resolvedAt)}
              </p>
            </div>
          )}
        </div>
      </Section>

      {/* History Log */}
      <Section title={`History (${bug.history.length})`} accent="amber">
        {bug.history.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" className="text-slate-300">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
              <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="text-[13px] text-slate-400">No status changes yet</p>
          </div>
        ) : (
          <div className="space-y-2">
              {bug.history.map((h) => (
                <div key={h.id} className="flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2 transition-colors duration-150 hover:bg-slate-50/70">
                  <UserCardTrigger userId={h.changedBy.id} name={h.changedBy.name} className="shrink-0">
                    <UserAvatar name={h.changedBy.name} avatarUrl={h.changedBy.avatarUrl} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[9px] font-bold text-slate-500" />
                  </UserCardTrigger>
                  <div className="flex-1 text-[12px] text-slate-600">
                    <UserCardTrigger userId={h.changedBy.id} name={h.changedBy.name} className="font-medium text-slate-800 hover:underline">
                      {h.changedBy.name}
                    </UserCardTrigger>
                    {" changed status "}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">{h.fromStatus}</span>
                    {" → "}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">{h.toStatus}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">{formatDate(h.createdAt)}</span>
                </div>
              ))}
          </div>
        )}
      </Section>

    </div>
  );
}
