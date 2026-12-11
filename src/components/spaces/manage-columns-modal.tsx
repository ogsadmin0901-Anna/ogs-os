"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

interface ColumnDef {
  key: string;
  label: string;
  description: string;
  icon: string;
  category: "system" | "time" | "tracking" | "deal" | "custom";
}

const COLUMN_DEFS = (t: Translate): ColumnDef[] => ([
  { key: "type", label: t("workType"), description: t("theTypeOfWorkItem"), icon: "▣", category: "system" },
  { key: "key", label: t("workItemKey"), description: t("theUniqueIdentifierForThe"), icon: "🔗", category: "system" },
  { key: "summary", label: t("summary"), description: t("aBriefOneLineSummary"), icon: "ABC", category: "system" },
  { key: "description", label: t("description"), description: t("detailedDescriptionOfTheWork"), icon: "T", category: "system" },
  { key: "status", label: t("status"), description: t("theStageTheWorkItem"), icon: "⊞", category: "system" },
  { key: "assignee", label: t("assignee"), description: t("thePersonToWhomThe"), icon: "👤", category: "system" },
  { key: "reporter", label: t("reporter"), description: t("thePersonWhoCreatedThe"), icon: "👤", category: "system" },
  { key: "priority", label: t("priority"), description: t("theImportanceLevelOfThe"), icon: "≡", category: "system" },
  { key: "points", label: t("storyPoints"), description: t("measurementOfComplexityAndOr"), icon: "123", category: "system" },
  { key: "epic", label: t("epic"), description: t("theEpicThisWorkItem"), icon: "◈", category: "system" },
  { key: "sprint", label: t("sprint"), description: t("theSprintThisWorkItem"), icon: "◎", category: "system" },
  { key: "deadline", label: t("dueDate"), description: t("theDateByWhichThe"), icon: "📅", category: "system" },
  { key: "environment", label: t("environment"), description: t("theEnvironmentWhereThisIssue"), icon: "🌐", category: "system" },
  { key: "severity", label: t("severity"), description: t("theSeverityLevelOfThe"), icon: "⚡", category: "system" },
  { key: "estimate", label: t("originalEstimate"), description: t("theOriginalTimeEstimateFor"), icon: "⏱", category: "time" },
  { key: "timeSpent", label: t("timeSpent"), description: t("totalTimeLoggedOnThis"), icon: "⏱", category: "time" },
  { key: "timeRemaining", label: t("remainingEstimate"), description: t("estimatedTimeRemainingToComplete"), icon: "⏱", category: "time" },
  { key: "subtasks", label: t("subtasks"), description: t("numberOfSubtasksUnderThis"), icon: "#", category: "tracking" },
  { key: "comments", label: t("comments"), description: t("numberOfCommentsOnThis"), icon: "💬", category: "tracking" },
  { key: "updatedAt", label: t("updatedDate"), description: t("theDateThisWorkItem"), icon: "⏱", category: "tracking" },
  { key: "createdAt", label: t("createdDate"), description: t("theDateThisWorkItemB"), icon: "⏱", category: "tracking" },
  // Deal (space CRM)
  { key: "externalKey", label: t("maJira"), description: t("khoaIssueJiraKhiImport"), icon: "🔗", category: "deal" },
  { key: "customer", label: t("khachHang"), description: t("khachHangCuaDeal"), icon: "👤", category: "deal" },
  { key: "product", label: t("sanPham"), description: t("hangHoaChinhCuaDeal"), icon: "▣", category: "deal" },
  { key: "productGroup", label: t("nhomSP"), description: t("nhomHangCuaSanPham"), icon: "▣", category: "deal" },
  { key: "dealValue", label: t("giaTriDK"), description: t("giaTriDuKienCua"), icon: "₫", category: "deal" },
  { key: "profit", label: "GP DK", description: t("grossProfitDuKienCua"), icon: "₫", category: "deal" },
  { key: "probability", label: t("win"), description: t("xacSuatChot"), icon: "%", category: "deal" },
  { key: "stage", label: t("stage"), description: t("stageTrenPipeline"), icon: "⊞", category: "deal" },
  { key: "phase", label: t("phase"), description: t("leadQualifiedWonLostTheo"), icon: "⊞", category: "deal" },
  { key: "leadSource", label: t("nguonLead"), description: t("kenhMangKhachVe"), icon: "≡", category: "deal" },
  { key: "leadBy", label: t("nguoiMangLeadVe"), description: t("nguoiKhaiThacLead"), icon: "👤", category: "deal" },
  { key: "leadDate", label: t("ngayNhanLead"), description: t("mocXepLeadVaoTuan"), icon: "📅", category: "deal" },
]);

const CATEGORIES = (t: Translate) => ([
  { key: "all", label: t("all") },
  { key: "system", label: t("systemFields") },
  { key: "time", label: t("timeTracking") },
  { key: "tracking", label: t("trackingFields") },
  { key: "deal", label: t("dealCRM") },
  { key: "custom", label: t("customFields") },
]);

interface CustomFieldDef { id: string; name: string; type: string; options: string[] }

interface ManageColumnsModalProps {
  visibleKeys: string[];
  customFields?: CustomFieldDef[];
  onSave: (keys: string[]) => void;
  onClose: () => void;
}

export function ManageColumnsModal({ visibleKeys, customFields = [], onSave, onClose }: ManageColumnsModalProps) {
  const t = useTranslations("components.spaces.manageColumnsModal");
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
    ...COLUMN_DEFS(t),
    ...customFields.map((cf) => ({
      key: `cf_${cf.id}`,
      label: cf.name,
      description: t("customField", { value: cf.type.toLowerCase().replace("_", " ") }),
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
          <h2 className="text-[18px] font-bold text-slate-900">{t("manageColumns")}</h2>
        </div>

        <div className="flex flex-1 min-h-0">
          {/* Left: categories */}
          <div className="w-[180px] border-r border-slate-100 px-4 py-2 shrink-0">
            {CATEGORIES(t).map((cat) => (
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
                <span className="text-[13px] text-slate-400">{t("searchFieldsAndData")}</span>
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
                <p className="px-5 py-8 text-center text-[13px] text-slate-400">{t("noFieldsMatchYourSearch")}</p>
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
            {t("cancel")}
          </button>
          <button onClick={() => {
              // Preserve order: use COLUMN_DEFS order for selected keys
              const ordered = allDefs.filter((c) => selected.has(c.key)).map((c) => c.key);
              onSave(ordered);
            }}
            className="rounded-md bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700">
            {t("save")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
