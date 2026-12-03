"use client";

import { useState, useEffect } from "react";
import { getFieldLayout } from "@/actions/field-layout";
import { FieldLayoutEditor } from "@/components/spaces/field-layout-editor";
import type { FieldLayoutItem } from "@/lib/field-layout-constants";

interface WorkItemType {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export function FieldLayoutPage({ workItemTypes, spaceId }: {
  workItemTypes: WorkItemType[];
  spaceId: string;
}) {
  const [selectedTypeId, setSelectedTypeId] = useState<string>(workItemTypes[0]?.id ?? "");
  const [layout, setLayout] = useState<FieldLayoutItem[] | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!selectedTypeId) return;
    setLoading(true);
    getFieldLayout(selectedTypeId)
      .then(setLayout)
      .finally(() => setLoading(false));
  }, [selectedTypeId]);

  if (workItemTypes.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-8 text-center text-[13px] text-slate-400">
        No work types configured. Go to Work Types settings to create one first.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Work type tabs */}
      <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {workItemTypes.map((wt) => (
          <button
            key={wt.id}
            onClick={() => setSelectedTypeId(wt.id)}
            className={`flex items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-medium transition-colors ${
              selectedTypeId === wt.id
                ? "bg-blue-50 text-blue-700 shadow-sm"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            <span>{wt.icon}</span>
            <span>{wt.name}</span>
          </button>
        ))}
      </div>

      {/* Layout editor for selected type */}
      {loading ? (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : layout ? (
        <FieldLayoutEditor
          key={selectedTypeId}
          initialLayout={layout}
          spaceId={spaceId}
          workItemTypeId={selectedTypeId}
        />
      ) : null}
    </div>
  );
}
