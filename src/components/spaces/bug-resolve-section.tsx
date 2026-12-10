"use client";

import { useEffect, useState } from "react";
import { getWorkItemBugFields, type WorkItemBugFields } from "@/actions/work-item-bug";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { getMissingResolveFields } from "@/lib/bug-rules";
import { useTranslations } from "next-intl";

// Panel chi tiết việc — work item loại Bug: Root Cause / Solution / Expected Solve Date. Bug có bản ghi bên module Bugs
// (QC) phải đủ 3 trường mới chuyển Done được → điền ngay tại đây (lưu khi rời ô, server đồng bộ sang Bug liên kết).

type Key = "rootCause" | "solution" | "expectedSolveDate";

const LABEL: Record<Key, string> = { rootCause: "Root Cause", solution: "Solution", expectedSolveDate: "Expected Solve Date" };

export function BugResolveSection({ workItemId, canEdit, onSave }: {
  workItemId: string;
  canEdit: boolean;
  /** Lưu 1 trường (updateWorkItem) — reject khi server từ chối. */
  onSave: (patch: Partial<Record<Key, string | null>>) => Promise<void>;
}) {
  const t = useTranslations("components.spaces.bugResolveSection");
  const [saved, setSaved] = useState<WorkItemBugFields | null>(null);
  const [draft, setDraft] = useState<Record<Key, string>>({ rootCause: "", solution: "", expectedSolveDate: "" });

  useEffect(() => {
    let alive = true;
    getWorkItemBugFields(workItemId)
      .then((f) => {
        if (!alive) return;
        setSaved(f);
        setDraft({ rootCause: f.rootCause, solution: f.solution, expectedSolveDate: f.expectedSolveDate });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [workItemId]);

  if (!saved) return null;
  const missing = new Set(getMissingResolveFields(draft).map((label) => label));

  const commit = async (key: Key) => {
    const value = draft[key].trim();
    if (value === saved[key]) return;
    try {
      await onSave({ [key]: value || null });
      setSaved({ ...saved, [key]: value });
    } catch {
      setDraft((d) => ({ ...d, [key]: saved[key] }));
    }
  };

  const hint = (key: Key) =>
    saved.gated && missing.has(LABEL[key]) ? <span className="ml-1 text-[11px] font-normal text-rose-600">{t("canDeChuyenDone")}</span> : null;
  const ring = (key: Key) => (saved.gated && missing.has(LABEL[key]) ? "border-rose-300" : "");

  return (
    <Section title={t("xuLyBug")}>
      <fieldset disabled={!canEdit} className="min-w-0 space-y-3" data-bug-resolve>
        {saved.gated && missing.size > 0 && (
          <p className="rounded-md bg-rose-50 px-2.5 py-1.5 text-[12px] text-rose-700">
            {t("dienDu3TruongDuoi")}
          </p>
        )}
        {(["rootCause", "solution"] as const).map((key) => (
          <label key={key} className="block space-y-1">
            <span className="text-[12px] font-medium text-slate-600">
              {LABEL[key]}
              {hint(key)}
            </span>
            <Textarea
              value={draft[key]}
              onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
              onBlur={() => void commit(key)}
              rows={2}
              placeholder={key === "rootCause" ? t("nguyenNhanGocCuaBug") : t("daSuaTheNao")}
              className={`text-[13px] ${ring(key)}`}
            />
          </label>
        ))}
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-slate-600">
            {LABEL.expectedSolveDate}
            {hint("expectedSolveDate")}
          </span>
          <Input
            type="date"
            value={draft.expectedSolveDate}
            onChange={(e) => setDraft((d) => ({ ...d, expectedSolveDate: e.target.value }))}
            onBlur={() => void commit("expectedSolveDate")}
            className={`h-9 w-44 text-[13px] ${ring("expectedSolveDate")}`}
          />
        </label>
      </fieldset>
    </Section>
  );
}
