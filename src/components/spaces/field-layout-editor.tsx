"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { saveFieldLayout } from "@/actions/field-layout";
import { systemFieldMessageKey, type FieldLayoutItem } from "@/lib/field-layout-constants";
import { useTranslations } from "next-intl";

const SECTIONS = [
  { id: "description", label: "Description", info: "Fields shown at the top of the work item", reorderable: false },
  { id: "details", label: "Details", info: "Fields shown in the detail sidebar. Drag to reorder.", reorderable: true },
  { id: "hidden", label: "Hidden when empty", info: "Fields hidden unless they have a value", reorderable: false },
] as const;

type Section = typeof SECTIONS[number]["id"];

function FieldTypeIcon({ icon, type }: { icon: string; type: string }) {
  const colors: Record<string, string> = {
    Text: "bg-blue-100 text-blue-600",
    "Text Area": "bg-blue-100 text-blue-600",
    Number: "bg-emerald-100 text-emerald-600",
    NUMBER: "bg-emerald-100 text-emerald-600",
    Date: "bg-amber-100 text-amber-600",
    DATE: "bg-amber-100 text-amber-600",
    Select: "bg-purple-100 text-purple-600",
    SELECT: "bg-purple-100 text-purple-600",
    "Multi Select": "bg-purple-100 text-purple-600",
    MULTI_SELECT: "bg-purple-100 text-purple-600",
    User: "bg-cyan-100 text-cyan-600",
    USER: "bg-cyan-100 text-cyan-600",
    Checkbox: "bg-slate-100 text-slate-600",
    CHECKBOX: "bg-slate-100 text-slate-600",
    URL: "bg-indigo-100 text-indigo-600",
  };
  const cls = colors[type] ?? "bg-slate-100 text-slate-500";
  return (
    <div className={`flex h-6 w-6 items-center justify-center rounded text-[10px] font-bold ${cls}`}>
      {icon}
    </div>
  );
}

export function FieldLayoutEditor({ initialLayout, spaceId, workItemTypeId }: {
  initialLayout: FieldLayoutItem[];
  spaceId: string;
  workItemTypeId: string;
}) {
  const router = useRouter();
  // Tên ô hệ thống qua i18n (common.systemFields — OGS-132); ô tuỳ chỉnh giữ tên người đặt.
  const tSystemField = useTranslations("common.systemFields");
  const fieldLabel = (field: FieldLayoutItem) => {
    const key = field.isCustom ? null : systemFieldMessageKey(field.fieldKey);
    return key && tSystemField.has(key) ? tSystemField(key) : field.name;
  };
  const [fields, setFields] = useState<FieldLayoutItem[]>(initialLayout);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dragItem, setDragItem] = useState<string | null>(null);
  const [dragOverItem, setDragOverItem] = useState<string | null>(null);
  const [dragOverSection, setDragOverSection] = useState<string | null>(null);

  const getFieldsInSection = useCallback((section: string) => {
    return fields
      .filter((f) => f.section === section)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [fields]);

  function moveField(fieldKey: string, direction: "up" | "down") {
    const field = fields.find((f) => f.fieldKey === fieldKey);
    if (!field) return;

    const sectionFields = getFieldsInSection(field.section);
    const idx = sectionFields.findIndex((f) => f.fieldKey === fieldKey);
    if (direction === "up" && idx <= 0) return;
    if (direction === "down" && idx >= sectionFields.length - 1) return;

    const swapIdx = direction === "up" ? idx - 1 : idx + 1;
    const swapField = sectionFields[swapIdx];

    setFields(fields.map((f) => {
      if (f.fieldKey === fieldKey) return { ...f, sortOrder: swapField.sortOrder };
      if (f.fieldKey === swapField.fieldKey) return { ...f, sortOrder: field.sortOrder };
      return f;
    }));
    setDirty(true);
  }

  function moveToSection(fieldKey: string, targetSection: string) {
    const sectionFields = getFieldsInSection(targetSection);
    const maxOrder = sectionFields.length > 0
      ? Math.max(...sectionFields.map((f) => f.sortOrder)) + 1
      : 0;

    setFields(fields.map((f) =>
      f.fieldKey === fieldKey ? { ...f, section: targetSection, sortOrder: maxOrder } : f
    ));
    setDirty(true);
  }

  // Drag handlers
  function handleDragStart(fieldKey: string) {
    setDragItem(fieldKey);
  }

  function handleDragOver(e: React.DragEvent, fieldKey: string, section: string) {
    e.preventDefault();
    setDragOverItem(fieldKey);
    setDragOverSection(section);
  }

  function handleSectionDragOver(e: React.DragEvent, section: string) {
    e.preventDefault();
    setDragOverSection(section);
    setDragOverItem(null);
  }

  function handleDrop(e: React.DragEvent, targetSection: string) {
    e.preventDefault();
    if (!dragItem) return;

    const dragField = fields.find((f) => f.fieldKey === dragItem);
    if (!dragField) return;

    const updated = fields.map((f) => ({ ...f }));
    const dragIdx = updated.findIndex((f) => f.fieldKey === dragItem);

    if (dragOverItem && dragOverItem !== dragItem) {
      // Drop onto a specific field - insert before/after it
      const targetIdx = updated.findIndex((f) => f.fieldKey === dragOverItem);
      updated[dragIdx].section = targetSection;

      // Reorder within section
      const sectionFields = updated
        .filter((f) => f.section === targetSection && f.fieldKey !== dragItem);
      const insertPos = sectionFields.findIndex((f) => f.fieldKey === dragOverItem);
      sectionFields.splice(insertPos, 0, updated[dragIdx]);
      sectionFields.forEach((f, i) => { f.sortOrder = i; });
    } else {
      // Drop into section (at end)
      updated[dragIdx].section = targetSection;
      const sectionFields = updated.filter((f) => f.section === targetSection);
      sectionFields.forEach((f, i) => { f.sortOrder = i; });
    }

    setFields(updated);
    setDirty(true);
    setDragItem(null);
    setDragOverItem(null);
    setDragOverSection(null);
  }

  function handleDragEnd() {
    setDragItem(null);
    setDragOverItem(null);
    setDragOverSection(null);
  }

  async function handleSave() {
    setSaving(true);
    try {
      await saveFieldLayout(
        spaceId,
        workItemTypeId,
        fields.map((f) => ({ fieldKey: f.fieldKey, section: f.section, sortOrder: f.sortOrder, width: f.width }))
      );
      toast.success("Layout saved");
      setDirty(false);
      router.refresh();
    } catch {
      toast.error("Failed to save layout");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setFields(initialLayout);
    setDirty(false);
  }

  // Summary field is locked at top of description
  const summaryKey = "sys:summary";

  return (
    <div className="space-y-4">
      {/* Save bar */}
      {dirty && (
        <div className="sticky top-0 z-10 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5">
          <span className="text-[13px] font-medium text-amber-800">You have unsaved layout changes</span>
          <div className="flex items-center gap-2">
            <button onClick={handleReset}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">
              Reset
            </button>
            <button onClick={handleSave} disabled={saving}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {saving ? "Saving..." : "Save layout"}
            </button>
          </div>
        </div>
      )}

      {/* Layout sections */}
      <div className="space-y-6">
        {SECTIONS.map((section) => {
          const sectionFields = getFieldsInSection(section.id);
          const isDropTarget = dragOverSection === section.id && dragItem && section.reorderable;

          return (
            <div key={section.id}
              onDragOver={(e) => section.reorderable && handleSectionDragOver(e, section.id)}
              onDrop={(e) => section.reorderable && handleDrop(e, section.id)}
            >
              {/* Section header */}
              <div className="flex items-center gap-2 mb-2">
                <h3 className="text-[14px] font-semibold text-slate-800">{section.label}</h3>
                {!section.reorderable && (
                  <span className="text-[10px] uppercase tracking-wide text-slate-400 font-medium">Fixed order</span>
                )}
                <div className="group relative">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-400 cursor-help">
                    <circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" />
                  </svg>
                  <div className="absolute left-5 top-0 hidden group-hover:block z-20 w-56 rounded-md border border-slate-200 bg-white p-2 text-[11px] text-slate-500 shadow-lg">
                    {section.info}
                  </div>
                </div>
              </div>

              {/* Fields list — single column */}
              <div className={`rounded-lg border bg-white overflow-hidden transition-colors ${
                isDropTarget ? "border-blue-300 bg-blue-50/30" : "border-slate-200"
              }`}>
                {sectionFields.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[12px] text-slate-400">
                    {section.reorderable ? "Drag fields here or use the menu to move fields to this section" : "No fields"}
                  </div>
                ) : (
                  sectionFields.map((field, idx) => {
                    const isLocked = field.fieldKey === summaryKey;
                    const canDrag = section.reorderable && !isLocked;
                    const isDragging = dragItem === field.fieldKey;
                    const isDragOver = dragOverItem === field.fieldKey && section.reorderable;

                    return (
                      <div
                        key={field.fieldKey}
                        draggable={canDrag}
                        onDragStart={() => canDrag && handleDragStart(field.fieldKey)}
                        onDragOver={(e) => canDrag && handleDragOver(e, field.fieldKey, section.id)}
                        onDragEnd={handleDragEnd}
                        className={`group flex items-center gap-3 px-4 py-2.5 border-b border-slate-100 last:border-b-0 transition-all ${
                          canDrag ? "cursor-grab active:cursor-grabbing hover:bg-slate-50/80" : "bg-slate-50/40"
                        } ${isDragging ? "opacity-40" : ""} ${isDragOver ? "border-t-2 border-t-blue-400" : ""}`}
                      >
                        {/* Drag handle */}
                        {canDrag ? (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-slate-300 shrink-0 group-hover:text-slate-400">
                            <circle cx="9" cy="5" r="1.5" /><circle cx="15" cy="5" r="1.5" />
                            <circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" />
                            <circle cx="9" cy="19" r="1.5" /><circle cx="15" cy="19" r="1.5" />
                          </svg>
                        ) : (
                          <div className="w-3 shrink-0" />
                        )}

                        {/* Icon + Name */}
                        <FieldTypeIcon icon={field.icon} type={field.type} />
                        <span className="text-[13px] font-medium text-slate-700 flex-1">{fieldLabel(field)}</span>

                        {/* Type label */}
                        <span className="rounded bg-slate-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-slate-400">{field.type}</span>

                        {/* Custom badge */}
                        {field.isCustom && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[9px] font-bold text-indigo-500 uppercase">Custom</span>
                        )}

                        {/* Actions */}
                        {canDrag && (
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => moveField(field.fieldKey, "up")}
                              disabled={idx === 0}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Move up"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 15l-6-6-6 6" /></svg>
                            </button>
                            <button
                              onClick={() => moveField(field.fieldKey, "down")}
                              disabled={idx === sectionFields.length - 1}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-30 disabled:cursor-not-allowed"
                              title="Move down"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
                            </button>
                            <FieldSectionMenu
                              currentSection={section.id}
                              onMove={(target) => moveToSection(field.fieldKey, target)}
                            />
                          </div>
                        )}
                        {!canDrag && !isLocked && section.id !== "description" && (
                          <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                            <FieldSectionMenu
                              currentSection={section.id}
                              onMove={(target) => moveToSection(field.fieldKey, target)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FieldSectionMenu({ currentSection, onMove }: {
  currentSection: string;
  onMove: (section: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const options = [
    { id: "description", label: "Description" },
    { id: "details", label: "Details" },
    { id: "hidden", label: "Hidden when empty" },
  ].filter((o) => o.id !== currentSection);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        title="Move to section"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-slate-400">
          <circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" />
        </svg>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-7 z-40 w-48 rounded-md border border-slate-200 bg-white py-1 shadow-lg">
            <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase">Move to</div>
            {options.map((o) => (
              <button
                key={o.id}
                onClick={() => { onMove(o.id); setOpen(false); }}
                className="w-full px-3 py-2 text-left text-[12px] text-slate-700 hover:bg-slate-50"
              >
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
