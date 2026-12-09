"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

interface ColumnDef {
  key: string;
  label: string;
  description: string;
  icon: string;
  category: "system" | "time" | "tracking" | "deal" | "custom";
}

const COLUMN_DEFS: ColumnDef[] = [
  { key: "type", label: "Work type", description: "The type of work item.", icon: "▣", category: "system" },
  { key: "key", label: "Work item key", description: "The unique identifier for the work item.", icon: "🔗", category: "system" },
  { key: "summary", label: "Summary", description: "A brief one-line summary of the work item.", icon: "ABC", category: "system" },
  { key: "description", label: "Description", description: "Detailed description of the work item.", icon: "T", category: "system" },
  { key: "status", label: "Status", description: "The stage the work item is currently at in its workflow.", icon: "⊞", category: "system" },
  { key: "assignee", label: "Assignee", description: "The person to whom the work item is currently assigned.", icon: "👤", category: "system" },
  { key: "reporter", label: "Reporter", description: "The person who created the work item.", icon: "👤", category: "system" },
  { key: "priority", label: "Priority", description: "The importance level of the work item.", icon: "≡", category: "system" },
  { key: "points", label: "Story points", description: "Measurement of complexity and/or size of a requirement.", icon: "123", category: "system" },
  { key: "epic", label: "Epic", description: "The epic this work item belongs to.", icon: "◈", category: "system" },
  { key: "sprint", label: "Sprint", description: "The sprint this work item is scheduled in.", icon: "◎", category: "system" },
  { key: "deadline", label: "Due date", description: "The date by which the work item should be completed.", icon: "📅", category: "system" },
  { key: "environment", label: "Environment", description: "The environment where this issue was found.", icon: "🌐", category: "system" },
  { key: "severity", label: "Severity", description: "The severity level of the issue.", icon: "⚡", category: "system" },
  { key: "estimate", label: "Original estimate", description: "The original time estimate for this work item.", icon: "⏱", category: "time" },
  { key: "timeSpent", label: "Time spent", description: "Total time logged on this work item.", icon: "⏱", category: "time" },
  { key: "timeRemaining", label: "Remaining estimate", description: "Estimated time remaining to complete this work item.", icon: "⏱", category: "time" },
  { key: "subtasks", label: "Subtasks", description: "Number of subtasks under this work item.", icon: "#", category: "tracking" },
  { key: "comments", label: "Comments", description: "Number of comments on this work item.", icon: "💬", category: "tracking" },
  { key: "updatedAt", label: "Updated date", description: "The date this work item was last updated.", icon: "⏱", category: "tracking" },
  { key: "createdAt", label: "Created date", description: "The date this work item was created.", icon: "⏱", category: "tracking" },
  // Deal (space CRM)
  { key: "externalKey", label: "Mã Jira", description: "Khoá issue Jira khi import file Sale Funnel.", icon: "🔗", category: "deal" },
  { key: "customer", label: "Khách hàng", description: "Khách hàng của deal.", icon: "👤", category: "deal" },
  { key: "product", label: "Sản phẩm", description: "Hàng hoá chính của deal.", icon: "▣", category: "deal" },
  { key: "productGroup", label: "Nhóm SP", description: "Nhóm hàng của sản phẩm.", icon: "▣", category: "deal" },
  { key: "dealValue", label: "Giá trị DK", description: "Giá trị dự kiến của deal (không phải doanh thu).", icon: "₫", category: "deal" },
  { key: "profit", label: "GP DK", description: "Gross Profit dự kiến của deal.", icon: "₫", category: "deal" },
  { key: "probability", label: "Win %", description: "Xác suất chốt.", icon: "%", category: "deal" },
  { key: "stage", label: "Stage", description: "Stage trên Pipeline.", icon: "⊞", category: "deal" },
  { key: "phase", label: "Phase", description: "Lead / Qualified / Won / Lost theo stage.", icon: "⊞", category: "deal" },
  { key: "leadSource", label: "Nguồn lead", description: "Kênh mang khách về.", icon: "≡", category: "deal" },
  { key: "leadBy", label: "Người mang lead về", description: "Người khai thác lead.", icon: "👤", category: "deal" },
  { key: "leadDate", label: "Ngày nhận lead", description: "Mốc xếp lead vào tuần / tháng trên dashboard.", icon: "📅", category: "deal" },
];

const CATEGORIES = [
  { key: "all", label: "All" },
  { key: "system", label: "System fields" },
  { key: "time", label: "Time tracking" },
  { key: "tracking", label: "Tracking fields" },
  { key: "deal", label: "Deal (CRM)" },
  { key: "custom", label: "Custom fields" },
];

interface CustomFieldDef { id: string; name: string; type: string; options: string[] }

interface ManageColumnsModalProps {
  visibleKeys: string[];
  customFields?: CustomFieldDef[];
  onSave: (keys: string[]) => void;
  onClose: () => void;
}

export function ManageColumnsModal({ visibleKeys, customFields = [], onSave, onClose }: ManageColumnsModalProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set(visibleKeys));
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");

  function toggle(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const TYPE_ICONS: Record<string, string> = {
    TEXT: "ABC", TEXTAREA: "T", NUMBER: "123", DATE: "📅",
    SELECT: "▾", MULTI_SELECT: "☑", USER: "👤", CHECKBOX: "☐", URL: "🔗",
  };

  // Merge built-in + custom field columns
  const allDefs: ColumnDef[] = [
    ...COLUMN_DEFS,
    ...customFields.map((cf) => ({
      key: `cf_${cf.id}`,
      label: cf.name,
      description: `Custom field (${cf.type.toLowerCase().replace("_", " ")})`,
      icon: TYPE_ICONS[cf.type] ?? "▣",
      category: "custom" as const,
    })),
  ];

  const filtered = allDefs.filter((c) => {
    if (search && !c.label.toLowerCase().includes(search.toLowerCase()) && !c.description.toLowerCase().includes(search.toLowerCase())) return false;
    if (category !== "all" && c.category !== category) return false;
    return true;
  });

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-[680px] max-h-[80vh] rounded-xl border border-slate-200 bg-white shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="px-6 pt-5 pb-3">
          <h2 className="text-[18px] font-bold text-slate-900">Manage columns</h2>
        </div>

        <div className="flex flex-1 min-h-0">
          {/* Left: categories */}
          <div className="w-[180px] border-r border-slate-100 px-4 py-2 shrink-0">
            {CATEGORIES.map((cat) => (
              <button key={cat.key} onClick={() => setCategory(cat.key)}
                className={`flex w-full items-center px-3 py-2 rounded-md text-[13px] mb-0.5 ${
                  category === cat.key ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-600 hover:bg-slate-50"
                }`}>
                {cat.label}
              </button>
            ))}
          </div>

          {/* Right: search + fields list */}
          <div className="flex-1 flex flex-col min-h-0">
            {/* Search */}
            <div className="px-5 py-3 border-b border-slate-100">
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2">
                <span className="text-[13px] text-slate-400">Search fields and data</span>
                <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)}
                  className="flex-1 bg-transparent text-[13px] text-slate-800 focus:outline-none"
                  placeholder="" />
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-slate-400 shrink-0">
                  <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
                </svg>
              </div>
            </div>

            {/* Fields list */}
            <div className="flex-1 overflow-y-auto px-2 py-1">
              {filtered.length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px] text-slate-400">No fields match your search</p>
              ) : filtered.map((col) => (
                <button key={col.key} onClick={() => toggle(col.key)}
                  className="flex w-full items-center gap-3 px-4 py-3 rounded-lg hover:bg-slate-50 transition-colors">
                  {/* Icon */}
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[12px] font-bold text-slate-500">
                    {col.icon}
                  </div>
                  {/* Label + description */}
                  <div className="flex-1 text-left min-w-0">
                    <div className="text-[13px] font-medium text-slate-800">{col.label}</div>
                    <div className="text-[11px] text-slate-400 truncate">{col.description}</div>
                  </div>
                  {/* Checkmark */}
                  {selected.has(col.key) && (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-6 py-3">
          <button onClick={onClose}
            className="rounded-md border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-50">
            Cancel
          </button>
          <button onClick={() => {
              // Preserve order: use COLUMN_DEFS order for selected keys
              const ordered = allDefs.filter((c) => selected.has(c.key)).map((c) => c.key);
              onSave(ordered);
            }}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700">
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
