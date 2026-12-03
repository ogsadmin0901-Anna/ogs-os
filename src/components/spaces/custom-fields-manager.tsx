"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createCustomField, updateCustomField, deleteCustomField } from "@/actions/custom-fields";
import { CustomSelect } from "@/components/custom-select";

const FIELD_TYPES = [
  { value: "TEXT", label: "Text", icon: "Aa", desc: "Single line text" },
  { value: "TEXTAREA", label: "Text Area", icon: "T", desc: "Multi-line text" },
  { value: "NUMBER", label: "Number", icon: "#", desc: "Numeric value" },
  { value: "DATE", label: "Date", icon: "D", desc: "Date picker" },
  { value: "SELECT", label: "Select", icon: "v", desc: "Single select from options" },
  { value: "MULTI_SELECT", label: "Multi Select", icon: "M", desc: "Multi select from options" },
  { value: "USER", label: "User", icon: "U", desc: "User picker" },
  { value: "CHECKBOX", label: "Checkbox", icon: "B", desc: "Boolean toggle" },
  { value: "URL", label: "URL", icon: "L", desc: "URL link" },
];
const FIELD_TYPE_OPTIONS = FIELD_TYPES.map((t) => ({ value: t.value, label: `${t.label} — ${t.desc}` }));

// System fields derived from WorkItem model - not editable/deletable
const SYSTEM_FIELDS: SystemField[] = [
  { name: "Summary", type: "Text", description: "Title of the work item", required: true, system: true },
  { name: "Description", type: "Text Area", description: "Detailed description", required: false, system: true },
  { name: "Status", type: "Select", description: "Current status (Todo, In Progress, Done)", required: true, system: true },
  { name: "Priority", type: "Select", description: "Priority level (Critical, High, Medium, Low)", required: true, system: true },
  { name: "Type", type: "Select", description: "Work item type (Story, Task, Bug)", required: false, system: true },
  { name: "Assignee", type: "User", description: "Person assigned to this item", required: false, system: true },
  { name: "Reporter", type: "User", description: "Person who created this item", required: false, system: true },
  { name: "Epic", type: "Select", description: "Parent epic", required: false, system: true },
  { name: "Sprint", type: "Select", description: "Sprint this item belongs to", required: false, system: true },
  { name: "Story Points", type: "Number", description: "Effort estimation in points", required: false, system: true },
  { name: "Estimate", type: "Number", description: "Original time estimate (hours)", required: false, system: true },
  { name: "Time Spent", type: "Number", description: "Total logged time (hours)", required: false, system: true },
  { name: "Time Remaining", type: "Number", description: "Remaining estimate (hours)", required: false, system: true },
  { name: "Start Date", type: "Date", description: "When work begins", required: false, system: true },
  { name: "Due Date", type: "Date", description: "When work is due", required: false, system: true },
  { name: "End Date", type: "Date", description: "Epic end date", required: false, system: true },
  { name: "Release", type: "Select", description: "Target release version", required: false, system: true },
  { name: "Labels", type: "Multi Select", description: "Labels for categorization", required: false, system: true },
  { name: "Goal", type: "Select", description: "Linked strategic goal", required: false, system: true },
  { name: "Product", type: "Select", description: "Related product", required: false, system: true },
  // Bug-specific fields
  { name: "Environment", type: "Select", description: "Bug environment (Beta, Production)", required: false, system: true },
  { name: "Severity", type: "Select", description: "Bug severity (Critical, Major, Minor)", required: false, system: true },
  { name: "Steps to Reproduce", type: "Text Area", description: "Bug reproduction steps", required: false, system: true },
  { name: "Root Cause", type: "Text Area", description: "Bug root cause analysis", required: false, system: true },
  { name: "Solution", type: "Text Area", description: "Bug solution description", required: false, system: true },
  { name: "Expected Solve Date", type: "Date", description: "Target bug resolution date", required: false, system: true },
  { name: "Resolved At", type: "Date", description: "When the bug was resolved", required: false, system: true },
  { name: "Resolved By", type: "User", description: "Person who resolved the bug", required: false, system: true },
  { name: "Created", type: "Date", description: "Date created", required: false, system: true },
  { name: "Updated", type: "Date", description: "Date last updated", required: false, system: true },
];

interface SystemField {
  name: string;
  type: string;
  description: string;
  required: boolean;
  system: true;
}

interface WorkItemType { id: string; name: string; icon: string }
interface CustomField {
  id: string; name: string; description: string | null; type: string;
  options: string | null; required: boolean; sortOrder: number;
  workItemTypes: { workItemType: { id: string; name: string; icon: string } }[];
}

function FieldTypeIcon({ type }: { type: string }) {
  const colors: Record<string, string> = {
    Text: "bg-blue-100 text-blue-600",
    "Text Area": "bg-blue-100 text-blue-600",
    Number: "bg-emerald-100 text-emerald-600",
    Date: "bg-amber-100 text-amber-600",
    Select: "bg-purple-100 text-purple-600",
    "Multi Select": "bg-purple-100 text-purple-600",
    User: "bg-cyan-100 text-cyan-600",
    Checkbox: "bg-slate-100 text-slate-600",
    URL: "bg-indigo-100 text-indigo-600",
  };
  const abbr: Record<string, string> = {
    Text: "Aa", "Text Area": "T", Number: "#", Date: "D",
    Select: "v", "Multi Select": "M", User: "U", Checkbox: "B", URL: "L",
  };
  const cls = colors[type] ?? "bg-slate-100 text-slate-500";
  return (
    <div className={`flex h-7 w-7 items-center justify-center rounded text-[11px] font-bold ${cls}`}>
      {abbr[type] ?? "?"}
    </div>
  );
}

export function CustomFieldsManager({ fields, workItemTypes, spaceId }: {
  fields: CustomField[]; workItemTypes: WorkItemType[]; spaceId: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterRequired, setFilterRequired] = useState(false);
  const [filterSystem, setFilterSystem] = useState(false);
  const [activeTypeTab, setActiveTypeTab] = useState<string>("all");
  const [confirmTarget, setConfirmTarget] = useState<{ id: string; name: string } | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [type, setType] = useState("TEXT");
  const [description, setDescription] = useState("");
  const [required, setRequired] = useState(false);
  const [defaultValue, setDefaultValue] = useState("");
  const [options, setOptions] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);

  function resetForm() {
    setName(""); setType("TEXT"); setDescription(""); setRequired(false); setDefaultValue(""); setOptions(""); setSelectedTypes([]);
  }

  function startEdit(field: CustomField) {
    setEditingId(field.id);
    setName(field.name);
    setType(field.type);
    setDescription(field.description ?? "");
    setRequired(field.required);
    setDefaultValue((field as unknown as { defaultValue?: string | null }).defaultValue ?? "");
    setOptions(field.options ? JSON.parse(field.options).join(", ") : "");
    setSelectedTypes(field.workItemTypes.map((t) => t.workItemType.id));
    setAdding(false);
  }

  function startAdd() {
    resetForm();
    // Pre-select the active type tab so new field defaults to that type
    if (activeTypeTab !== "all") setSelectedTypes([activeTypeTab]);
    setAdding(true);
    setEditingId(null);
  }

  async function handleSave() {
    if (!name.trim()) { toast.error("Field name is required"); return; }
    const opts = (type === "SELECT" || type === "MULTI_SELECT")
      ? options.split(",").map((o) => o.trim()).filter(Boolean)
      : undefined;
    if ((type === "SELECT" || type === "MULTI_SELECT") && (!opts || opts.length === 0)) {
      toast.error("At least one option is required for select fields");
      return;
    }

    try {
      if (editingId) {
        await updateCustomField(editingId, {
          name: name.trim(), type, description: description.trim() || undefined,
          options: opts, required, defaultValue: defaultValue.trim() || undefined,
          workItemTypeIds: selectedTypes.length > 0 ? selectedTypes : undefined,
        });
        toast.success("Field updated");
      } else {
        await createCustomField({
          spaceId, name: name.trim(), type, description: description.trim() || undefined,
          options: opts, required, defaultValue: defaultValue.trim() || undefined,
          workItemTypeIds: selectedTypes.length > 0 ? selectedTypes : undefined,
        });
        toast.success("Field created");
      }
      setAdding(false); setEditingId(null); resetForm();
      router.refresh();
    } catch { toast.error("Failed"); }
  }

  async function handleDelete(id: string) {
    setConfirmTarget(null);
    try {
      await deleteCustomField(id);
      toast.success("Field deleted");
      router.refresh();
    } catch { toast.error("Failed"); }
  }

  const isEditing = adding || editingId;

  // Build combined list: system fields + custom fields
  const customFieldsMapped = fields.map((f) => {
    const ft = FIELD_TYPES.find((t) => t.value === f.type);
    return {
      id: f.id,
      name: f.name,
      type: ft?.label ?? f.type,
      description: f.description ?? "",
      required: f.required,
      system: false as const,
      appliesTo: f.workItemTypes,
      raw: f,
    };
  });

  const allFields = [
    ...SYSTEM_FIELDS.map((sf) => ({
      id: `sys-${sf.name}`,
      name: sf.name,
      type: sf.type,
      description: sf.description,
      required: sf.required,
      system: true as const,
      appliesTo: [] as CustomField["workItemTypes"],
      raw: null as CustomField | null,
    })),
    ...customFieldsMapped,
  ];

  // Filter
  const filtered = allFields.filter((f) => {
    if (search && !f.name.toLowerCase().includes(search.toLowerCase()) && !f.description.toLowerCase().includes(search.toLowerCase())) return false;
    if (filterRequired && !f.required) return false;
    if (filterSystem && !f.system) return false;
    if (activeTypeTab !== "all") {
      // System fields always visible under every type tab (handled by sys field layout per type elsewhere)
      if (f.system) return true;
      // Custom field: global (no appliesTo entries) or explicitly assigned to selected type
      const appliesToIds = f.appliesTo.map((t) => t.workItemType.id);
      if (appliesToIds.length > 0 && !appliesToIds.includes(activeTypeTab)) return false;
    }
    return true;
  });

  const systemCount = SYSTEM_FIELDS.length;
  const customCount = fields.length;
  const totalCount = systemCount + customCount;

  return (
    <div className="space-y-4">
      {/* Type tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          onClick={() => setActiveTypeTab("all")}
          className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-[12px] font-semibold transition-colors ${
            activeTypeTab === "all"
              ? "border-blue-500 text-blue-700"
              : "border-transparent text-slate-500 hover:text-slate-700"
          }`}
        >
          All
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{allFields.length}</span>
        </button>
        {workItemTypes.map((t) => {
          const count = allFields.filter((f) => {
            if (f.system) return true;
            const ids = f.appliesTo.map((w) => w.workItemType.id);
            return ids.length === 0 || ids.includes(t.id);
          }).length;
          const active = activeTypeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTypeTab(t.id)}
              className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-[12px] font-semibold transition-colors ${
                active
                  ? "border-blue-500 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              <span>{t.icon}</span>
              <span>{t.name}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Search + filters + Add field */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-[280px]">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search for a field"
            className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
          />
        </div>

        <button
          onClick={() => setFilterRequired(!filterRequired)}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
            filterRequired ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"
          }`}
        >
          Only required
          <ToggleIcon on={filterRequired} />
        </button>

        <button
          onClick={() => setFilterSystem(!filterSystem)}
          className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
            filterSystem ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"
          }`}
        >
          System only
          <ToggleIcon on={filterSystem} />
        </button>

        <div className="flex-1" />

        <span className="text-[12px] text-slate-400">
          {totalCount} fields ({systemCount} system, {customCount} custom)
        </span>

        <button onClick={startAdd}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          Add field
        </button>
      </div>

      {/* Add/Edit form */}
      {isEditing && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? "Edit Field" : "New Custom Field"}</h4>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                placeholder="Field name" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">Type</label>
              <div className="mt-1">
                <CustomSelect size="sm" value={type} onChange={setType} options={FIELD_TYPE_OPTIONS} aria-label="Field type" />
              </div>
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder="Optional description" />
          </div>
          {(type === "SELECT" || type === "MULTI_SELECT") && (
            <div>
              <label className="text-[11px] font-medium text-slate-500 uppercase">Options (comma separated)</label>
              <input value={options} onChange={(e) => setOptions(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
                placeholder="Option 1, Option 2, Option 3" />
            </div>
          )}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Applies to (empty = all types)</label>
            <div className="mt-1 flex flex-wrap gap-2">
              {workItemTypes.map((t) => (
                <label key={t.id} className="flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-[12px] cursor-pointer hover:bg-slate-50">
                  <input type="checkbox" checked={selectedTypes.includes(t.id)}
                    onChange={(e) => setSelectedTypes(e.target.checked ? [...selectedTypes, t.id] : selectedTypes.filter((id) => id !== t.id))}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
                  <span>{t.icon}</span>
                  <span>{t.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Default value (applied on create)</label>
            <input value={defaultValue} onChange={(e) => setDefaultValue(e.target.value)}
              placeholder="Leave empty for no default"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          </div>
          <label className="flex items-center gap-2 text-[12px] text-slate-700">
            <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
            Required field — must be filled before saving
          </label>
          <div className="flex items-center gap-2 pt-1">
            <button onClick={handleSave}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
              {editingId ? "Save changes" : "Create field"}
            </button>
            <button onClick={() => { setAdding(false); setEditingId(null); resetForm(); }}
              className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Fields table */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80">
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Name</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Description</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Type</th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Applies to</th>
              <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Required</th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[13px] text-slate-400">
                  No fields match your search.
                </td>
              </tr>
            ) : (
              filtered.map((field) => (
                <tr key={field.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <FieldTypeIcon type={field.type} />
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13px] font-medium text-slate-800">{field.name}</span>
                          {field.system && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400 uppercase">System</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-slate-500 max-w-[240px] truncate">
                    {field.description || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-[12px] text-slate-600">{field.type}</td>
                  <td className="px-4 py-2.5">
                    {field.system ? (
                      <span className="text-[11px] text-slate-400">All types</span>
                    ) : field.appliesTo.length === 0 ? (
                      <span className="text-[11px] text-slate-400">All types</span>
                    ) : (
                      <div className="flex items-center gap-1">
                        {field.appliesTo.map((t) => (
                          <span key={t.workItemType.id} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {t.workItemType.icon} {t.workItemType.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    {field.required ? (
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-100 text-blue-600">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-300">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {field.system ? (
                      <div className="flex items-center justify-end">
                        <span className="rounded bg-slate-50 px-2 py-0.5 text-[10px] text-slate-400">Locked</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-end gap-1">
                        <button onClick={() => startEdit(field.raw!)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="Edit">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                        </button>
                        <button onClick={() => setConfirmTarget({ id: field.id, name: field.name })} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500" title="Delete">
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete field?"
        description={
          confirmTarget
            ? `Delete field "${confirmTarget.name}"? All values will be lost.`
            : undefined
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          if (confirmTarget) handleDelete(confirmTarget.id);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}

function ToggleIcon({ on }: { on: boolean }) {
  return (
    <div className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${on ? "bg-blue-600" : "bg-slate-300"}`}>
      <div className={`inline-block h-3 w-3 rounded-full bg-white transition-transform ${on ? "translate-x-3.5" : "translate-x-0.5"}`} />
    </div>
  );
}
