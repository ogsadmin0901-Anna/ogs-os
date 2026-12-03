"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateBug } from "@/actions/bugs";
import { CustomSelect } from "@/components/custom-select";
import { personOption, EmptyOptionAvatar } from "@/components/ui/person-option";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { RichTextEditor } from "@/components/rich-text-editor";
import { formatDate } from "@/lib/format-date";
import { CommentsSection } from "@/components/comments-section";
import { BugAttachments } from "@/components/bugs/bug-attachments";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { withCurrentPerson } from "@/lib/system-users";

interface Bug {
  id: string; bugNumber: number; title: string; description: string; environment: string; severity: string; status: string;
  stepsToReproduce: string | null; rootCause: string | null; solution: string | null;
  expectedSolveDate: Date | null; resolvedAt: Date | null; createdAt: Date;
  product: { id: string; name: string } | null;
  reporter: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  resolvedBy: { id: string; name: string } | null;
}

interface Props {
  bug: Bug;
  users: { id: string; name: string; avatarUrl?: string | null }[];
  products: { id: string; name: string }[];
  userRole: string;
  onClose: () => void;
}

// Severity drives pill color
const SEVERITY_PILL: Record<string, string> = {
  CRITICAL: "border-red-200 bg-red-50 text-red-700",
  MAJOR: "border-amber-200 bg-amber-50 text-amber-700",
  MINOR: "border-slate-200 bg-slate-100 text-slate-600",
};
const STATUS_PILL: Record<string, string> = {
  RESOLVED: "border-green-200 bg-green-50 text-green-700",
  IN_PROGRESS: "border-blue-200 bg-blue-50 text-blue-700",
  NEW: "border-slate-200 bg-slate-100 text-slate-600",
};
const STATUS_PILL_LABEL: Record<string, string> = { NEW: "New", IN_PROGRESS: "In Progress", RESOLVED: "Resolved" };
const SEVERITY_PILL_LABEL: Record<string, string> = { CRITICAL: "Critical", MAJOR: "Major", MINOR: "Minor" };

const COLOR_CLASS = {
  statusResolved:   "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-green-200 [&_button]:bg-green-100 [&_button]:text-green-800 [&_button]:font-semibold [&_button:hover]:bg-green-200/70",
  statusInProgress: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-100 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-200/70",
  statusNew:        "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-700 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
  severityCritical: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-red-200 [&_button]:bg-red-100 [&_button]:text-red-800 [&_button]:font-semibold [&_button:hover]:bg-red-200/70",
  severityMajor:    "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-amber-200 [&_button]:bg-amber-100 [&_button]:text-amber-800 [&_button]:font-semibold [&_button:hover]:bg-amber-200/70",
  severityMinor:    "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-700 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
  envProd:          "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-red-200 [&_button]:bg-red-50 [&_button]:text-red-800 [&_button]:font-semibold [&_button:hover]:bg-red-100",
  envBeta:          "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-purple-200 [&_button]:bg-purple-50 [&_button]:text-purple-800 [&_button]:font-semibold [&_button:hover]:bg-purple-100",
  assignee:         "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-50 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-100",
  product:          "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-amber-200 [&_button]:bg-amber-100 [&_button]:text-amber-800 [&_button]:font-semibold [&_button:hover]:bg-amber-200/70",
} as const;
const ghostClass = "[&_button]:h-8 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button:hover]:bg-slate-100 [&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400";

function Row({ label, cellClass, children }: { label: string; cellClass: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg px-1 py-1.5 transition-colors duration-150 hover:bg-slate-50/70">
      <Label className="w-[140px] shrink-0 text-[12px] font-medium text-slate-400">{label}</Label>
      <div className={`min-w-0 flex-1 ${cellClass}`}>{children}</div>
    </div>
  );
}

export function BugDetailPanel({ bug, users, products, userRole }: Props) {
  const router = useRouter();
  // DEV may only edit status, root cause, solution, and expected solve date
  // (mirrors updateBug server-side allowedKeys). Other controls are greyed out.
  const isDev = userRole === "DEV";
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(bug.status);
  const [severity, setSeverity] = useState(bug.severity);
  const [environment, setEnvironment] = useState(bug.environment);
  const [assigneeId, setAssigneeId] = useState(bug.assignee?.id ?? "");
  const [productId, setProductId] = useState(bug.product?.id ?? "");
  const [description, setDescription] = useState(bug.description ?? "");
  const [savedDescription, setSavedDescription] = useState(bug.description ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  const [stepsToReproduce, setStepsToReproduce] = useState(bug.stepsToReproduce ?? "");
  const [savedSteps, setSavedSteps] = useState(bug.stepsToReproduce ?? "");
  const [editingSteps, setEditingSteps] = useState(false);
  const [rootCause, setRootCause] = useState(bug.rootCause ?? "");
  const [savedRootCause, setSavedRootCause] = useState(bug.rootCause ?? "");
  const [editingRootCause, setEditingRootCause] = useState(false);
  const [solution, setSolution] = useState(bug.solution ?? "");
  const [savedSolution, setSavedSolution] = useState(bug.solution ?? "");
  const [editingSolution, setEditingSolution] = useState(false);
  const [expectedSolveDate, setExpectedSolveDate] = useState(bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toISOString().split("T")[0] : "");

  async function autoSave(patch: Record<string, unknown>) {
    try { await updateBug(bug.id, patch); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }
  const onStatusChange      = (v: string) => { setStatus(v);            autoSave({ status: v }); };
  const onSeverityChange    = (v: string) => { setSeverity(v);          autoSave({ severity: v }); };
  const onEnvironmentChange = (v: string) => { setEnvironment(v);       autoSave({ environment: v }); };
  const onAssigneeChange    = (v: string) => { setAssigneeId(v);        autoSave({ assigneeId: v || null }); };
  const onProductChange     = (v: string) => { setProductId(v);         autoSave({ productId: v || null }); };
  const onExpectedSolveChange = (v: string) => { setExpectedSolveDate(v); autoSave({ expectedSolveDate: v || undefined }); };

  function makeRichSaver(field: string, value: string, savedValue: string, setSaved: (v: string) => void, setEditing: (v: boolean) => void) {
    const dirty = value !== savedValue;
    return {
      dirty,
      save: async () => {
        setSaving(true);
        try {
          await updateBug(bug.id, { [field]: value || null });
          setSaved(value); setEditing(false);
          toast.success("Saved"); router.refresh();
        } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
        finally { setSaving(false); }
      },
    };
  }

  const desc  = makeRichSaver("description",      description,      savedDescription, setSavedDescription, setEditingDescription);
  const steps = makeRichSaver("stepsToReproduce", stepsToReproduce, savedSteps,       setSavedSteps,       setEditingSteps);
  const cause = makeRichSaver("rootCause",        rootCause,        savedRootCause,   setSavedRootCause,   setEditingRootCause);
  const sol   = makeRichSaver("solution",         solution,         savedSolution,    setSavedSolution,    setEditingSolution);

  function statusColor(s: string): string {
    if (s === "RESOLVED") return COLOR_CLASS.statusResolved;
    if (s === "IN_PROGRESS") return COLOR_CLASS.statusInProgress;
    return COLOR_CLASS.statusNew;
  }
  function severityColor(s: string): string {
    if (s === "CRITICAL") return COLOR_CLASS.severityCritical;
    if (s === "MAJOR") return COLOR_CLASS.severityMajor;
    return COLOR_CLASS.severityMinor;
  }
  function envColor(e: string): string {
    return e === "PRODUCTION" ? COLOR_CLASS.envProd : COLOR_CLASS.envBeta;
  }

  function RichField({ label, value, savedValue, setValue, editing, setEditing, saver, placeholder, readOnly = false }: {
    label: string; value: string; savedValue: string; setValue: (v: string) => void;
    editing: boolean; setEditing: (v: boolean) => void;
    saver: { dirty: boolean; save: () => Promise<void> };
    placeholder: string;
    readOnly?: boolean;
  }) {
    return (
      <div>
        <Label className="block mb-1.5 text-[12px] font-semibold text-slate-700">{label}</Label>
        {editing && !readOnly ? (
          <>
            <RichTextEditor value={value} onChange={setValue} placeholder={placeholder} autoFocus upload={{ kind: "bug", entityId: bug.id }} />
            <div className="mt-2 flex items-center gap-2">
              <Button onClick={saver.save} disabled={saving || !saver.dirty} className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700 disabled:opacity-50">{saving ? "Saving..." : "Save"}</Button>
              <button onClick={() => { setValue(savedValue); setEditing(false); }} className="text-[12px] text-slate-500 hover:text-slate-700">Cancel</button>
            </div>
          </>
        ) : (
          <button onClick={readOnly ? undefined : () => setEditing(true)} disabled={readOnly}
            className={`block w-full rounded-lg border border-transparent px-2 py-2 text-left text-[13px] text-slate-700 transition-colors duration-150 min-h-[60px] ${readOnly ? "cursor-default opacity-70" : "hover:border-slate-200 hover:bg-slate-50/70"}`}>
            {savedValue
              ? <RichTextEditor value={savedValue} readOnly />
              : (
                <span className="flex flex-col items-center justify-center gap-1.5 py-6 text-center text-[13px] text-slate-400">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="opacity-50"><path d="M12 5v14M5 12h14" strokeLinecap="round" /></svg>
                  {placeholder}
                </span>
              )}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1 bg-white p-4">
      {/* === Hero (flat) === */}
      <div className="space-y-2.5 pb-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/bugs/${bug.id}`} className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200 transition-colors hover:bg-slate-100">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="#ef4444" strokeWidth="1.5"><circle cx="8" cy="8" r="6.25" /><path d="M8 5v3.5M8 11h.01" strokeLinecap="round" /></svg>
            <span className="font-mono text-[11px] font-bold tracking-tight text-red-600">BUG-{bug.bugNumber}</span>
          </Link>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_PILL[severity] ?? "border-slate-200 bg-slate-100 text-slate-600"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
            {SEVERITY_PILL_LABEL[severity] ?? severity}
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_PILL[status] ?? "border-slate-200 bg-slate-100 text-slate-600"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
            {STATUS_PILL_LABEL[status] ?? status}
          </span>
          <Link href={`/bugs/${bug.id}`} target="_blank" rel="noopener noreferrer" title="Mở trang chi tiết"
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700">
            Mở trang
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
          </Link>
        </div>
        <h1 className="text-[20px] font-bold leading-tight tracking-[-0.01em] text-slate-900">{bug.title}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
          <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="gap-1.5">
            <span className="font-medium text-slate-600 hover:underline">{bug.reporter.name}</span>
          </UserCardTrigger>
          <span className="inline-flex items-center gap-1.5">{formatDate(bug.createdAt)}</span>
          {bug.product && <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">{bug.product.name}</span>}
        </div>
      </div>

      {/* === Description === */}
      <Section title="Description" accent="cyan">
        <RichField label="" value={description} savedValue={savedDescription} setValue={setDescription} editing={editingDescription} setEditing={setEditingDescription} saver={desc} placeholder="Describe the bug..." readOnly={isDev} />
      </Section>

      {/* === Card 2: Details === */}
      <Section title="Details" accent="blue">
        <div className="-mx-1 space-y-1">
          <Row label="Status" cellClass={statusColor(status)}>
            <CustomSelect value={status} onChange={onStatusChange} options={[
              { value: "NEW", label: "New" }, { value: "IN_PROGRESS", label: "In Progress" }, { value: "RESOLVED", label: "Resolved" },
            ]} />
          </Row>
          <Row label="Severity" cellClass={severityColor(severity)}>
            <CustomSelect value={severity} onChange={onSeverityChange} disabled={isDev} options={[
              { value: "CRITICAL", label: "Critical" }, { value: "MAJOR", label: "Major" }, { value: "MINOR", label: "Minor" },
            ]} />
          </Row>
          <Row label="Environment" cellClass={envColor(environment)}>
            <CustomSelect value={environment} onChange={onEnvironmentChange} disabled={isDev} options={[
              { value: "BETA", label: "Beta" }, { value: "PRODUCTION", label: "Production" },
            ]} />
          </Row>
          <Row label="Assignee" cellClass={COLOR_CLASS.assignee}>
            <CustomSelect value={assigneeId} onChange={onAssigneeChange} disabled={isDev} placeholder="Unassigned" options={[{ value: "", label: "Unassigned", leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(users, bug.assignee).map((u) => personOption(u))]} />
          </Row>
          <Row label="Product" cellClass={COLOR_CLASS.product}>
            <CustomSelect value={productId} onChange={onProductChange} disabled={isDev} placeholder="None" options={[{ value: "", label: "None" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
          </Row>
          <Row label="Expected Solve Date" cellClass={ghostClass}>
            <Input type="date" value={expectedSolveDate} onChange={(e) => onExpectedSolveChange(e.target.value)} className="h-9 text-[13px]" />
          </Row>
        </div>
      </Section>

      {/* === Card 3: Steps to Reproduce === */}
      <Section title="Steps to reproduce" accent="amber">
        <RichField label="" value={stepsToReproduce} savedValue={savedSteps} setValue={setStepsToReproduce} editing={editingSteps} setEditing={setEditingSteps} saver={steps} placeholder="Steps to reproduce..." readOnly={isDev} />
      </Section>

      {/* === Card 4: Root Cause + Solution === */}
      <Section title="Root cause & solution" accent="emerald">
        <div className="space-y-4">
          <RichField label="Root Cause" value={rootCause} savedValue={savedRootCause} setValue={setRootCause} editing={editingRootCause} setEditing={setEditingRootCause} saver={cause} placeholder="What caused this bug?" />
          <RichField label="Solution" value={solution} savedValue={savedSolution} setValue={setSolution} editing={editingSolution} setEditing={setEditingSolution} saver={sol} placeholder="How was it fixed?" />
        </div>
      </Section>

      {/* === Card 4b: Attachments (upload file/ảnh) === */}
      <BugAttachments bugId={bug.id} userRole={userRole} />

      {/* === Card 5: Comments === */}
      <Section title="Comments" accent="indigo">
        <CommentsSection bugId={bug.id} />
      </Section>

      {/* === Meta footer === */}
      <Section>
        <div className="grid grid-cols-2 gap-2 text-[12px] text-slate-500">
          <div>
            Reporter:{" "}
            <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="hover:underline">
              <strong className="text-slate-700">{bug.reporter.name}</strong>
            </UserCardTrigger>
          </div>
          <div>Created: <strong className="text-slate-700">{formatDate(bug.createdAt)}</strong></div>
          {bug.resolvedBy && (
            <div>
              Resolved by:{" "}
              <UserCardTrigger userId={bug.resolvedBy.id} name={bug.resolvedBy.name} className="hover:underline">
                <strong className="text-slate-700">{bug.resolvedBy.name}</strong>
              </UserCardTrigger>
            </div>
          )}
          {bug.resolvedAt && <div>Resolved at: <strong className="text-slate-700">{formatDate(bug.resolvedAt)}</strong></div>}
        </div>
      </Section>
    </div>
  );
}
