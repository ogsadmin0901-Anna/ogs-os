"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateWorkItemSpec } from "@/actions/work-items";

interface Props {
  workItemId: string;
  spaceId: string;
  initialHtml: string | null;
}

export function WorkItemSpec({ workItemId, spaceId, initialHtml }: Props) {
  const router = useRouter();
  const [html, setHtml] = useState(initialHtml ?? "");
  const [editing, setEditing] = useState(!initialHtml);
  const [saving, setSaving] = useState(false);
  const [uploadError, setUploadError] = useState("");

  async function handleSave() {
    setSaving(true);
    try {
      await updateWorkItemSpec(workItemId, html || null);
      toast.success("Spec saved");
      setEditing(false);
      router.refresh();
    } catch { toast.error("Failed to save"); }
    finally { setSaving(false); }
  }

  async function handleClear() {
    if (!confirm("Delete the spec HTML? This cannot be undone.")) return;
    setSaving(true);
    try {
      await updateWorkItemSpec(workItemId, null);
      setHtml("");
      toast.success("Spec cleared");
      setEditing(true);
      router.refresh();
    } catch { toast.error("Failed"); }
    finally { setSaving(false); }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith(".html") && !file.name.endsWith(".htm")) {
      setUploadError("File must be .html or .htm");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setUploadError("File too large (max 2MB)");
      return;
    }
    setUploadError("");
    const text = await file.text();
    setHtml(text);
  }

  return (
    <div className="space-y-3">
      {/* Header actions */}
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-slate-800">Interactive Spec</h3>
        <div className="flex items-center gap-2">
          {initialHtml && !editing && (
            <>
              <Link href={`/spaces/${spaceId}/work-items/${workItemId}/spec`}
                className="flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M15 3h6v6M10 14L21 3M21 14v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h7" />
                </svg>
                Open fullscreen
              </Link>
              <button onClick={() => setEditing(true)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50">
                Edit
              </button>
              <button onClick={handleClear}
                className="rounded-md border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-500 hover:bg-red-50">
                Clear
              </button>
            </>
          )}
        </div>
      </div>

      {/* View mode: iframe preview */}
      {!editing && initialHtml && (
        <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
          <iframe
            srcDoc={initialHtml}
            sandbox="allow-scripts"
            className="w-full border-0"
            style={{ height: 520 }}
            title="Feature spec preview"
          />
        </div>
      )}

      {/* Edit mode */}
      {editing && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
              </svg>
              Upload .html file
              <input type="file" accept=".html,.htm" onChange={handleFileUpload} className="hidden" />
            </label>
            <span className="text-[11px] text-slate-400">or paste HTML below</span>
          </div>

          {uploadError && <p className="text-[11px] text-red-500">{uploadError}</p>}

          <textarea
            value={html}
            onChange={(e) => setHtml(e.target.value)}
            rows={12}
            placeholder="Paste the full HTML document here (self-contained, with inline CSS + JS)..."
            className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[12px] font-mono focus:outline-none focus:ring-1 focus:ring-blue-400 resize-none"
          />

          {html && (
            <div className="text-[11px] text-slate-500">
              {html.length.toLocaleString()} characters &middot; {(html.length / 1024).toFixed(1)} KB
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button onClick={handleSave} disabled={saving}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {saving ? "Saving..." : "Save spec"}
            </button>
            {initialHtml && (
              <button onClick={() => { setHtml(initialHtml); setEditing(false); }}
                className="text-[12px] text-slate-500 hover:text-slate-700">Cancel</button>
            )}
          </div>
        </div>
      )}

      {/* Empty state */}
      {!editing && !initialHtml && (
        <button onClick={() => setEditing(true)}
          className="w-full rounded-lg border-2 border-dashed border-slate-200 bg-white px-4 py-10 text-center hover:border-blue-300 hover:bg-blue-50/30 transition-colors">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="mx-auto mb-2 text-slate-300">
            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
            <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
          </svg>
          <p className="text-[13px] font-medium text-slate-600">Upload or paste spec HTML</p>
          <p className="text-[11px] text-slate-400 mt-1">3 tabs: User Story · Flow · Simulation</p>
        </button>
      )}
    </div>
  );
}
