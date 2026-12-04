"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addWorkItemAttachment, deleteWorkItemAttachment } from "@/actions/work-item-attachments";
import { safeHttpUrl } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { MAX_UPLOAD_BYTES } from "@/lib/upload-guard";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";

const MAX_UPLOAD_MB = Math.round(MAX_UPLOAD_BYTES / (1024 * 1024));

interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
  createdAt: Date;
  uploadedBy: { id: string; name: string };
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WorkItemAttachments({ attachments: initial, workItemId }: { attachments: Attachment[]; workItemId: string }) {
  const router = useRouter();
  const [attachments, setAttachments] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);

  if (initial !== attachments && !uploading) setAttachments(initial);

  const processFile = useCallback(async (file: File) => {
    if (file.size > MAX_UPLOAD_BYTES) { toast.error(`File quá lớn (tối đa ${MAX_UPLOAD_MB}MB)`); return; }
    setUploading(true);
    try {
      const data = await uploadEntityFile("workItem", workItemId, file);
      await addWorkItemAttachment({ workItemId, fileName: data.fileName, fileUrl: data.fileUrl, fileSize: data.fileSize, mimeType: data.mimeType });
      toast.success("File uploaded");
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE)); }
    finally { setUploading(false); }
  }, [workItemId, router]);

  async function handleDelete(id: string) {
    try {
      await deleteWorkItemAttachment(id);
      toast.success("Deleted");
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  function getFileIconColor(mimeType: string): string {
    if (mimeType.startsWith("image/")) return "#3b82f6";
    if (mimeType === "application/pdf") return "#ef4444";
    if (mimeType.includes("word") || mimeType.includes("document") || mimeType.includes("text")) return "#22c55e";
    return "#64748b";
  }

  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-semibold text-slate-800">Attachments ({attachments.length})</h3>

      {/* File list */}
      {attachments.map((att) => {
        const iconColor = getFileIconColor(att.mimeType);
        return (
          <div key={att.id} className="group flex items-center gap-2.5 rounded-lg border border-slate-100 hover:border-slate-200 px-3 py-2.5 transition-colors">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={iconColor} strokeWidth="1.5" strokeLinecap="round" className="shrink-0">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" /><path d="M14 2v6h6" />
            </svg>
            <a href={safeHttpUrl(att.fileUrl)} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 text-[12px] font-medium text-blue-600 truncate hover:underline">
              {att.fileName}
            </a>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{formatFileSize(att.fileSize)}</span>
            <button onClick={() => handleDelete(att.id)} className="shrink-0 opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition-all duration-200 hover:scale-110">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        );
      })}

      {/* Upload zone */}
      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files[0]; if (f) processFile(f); }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-4 transition-all duration-200 ${
          dragging ? "border-blue-400 bg-blue-50/60 scale-[1.01]" : "border-slate-200 hover:border-blue-300 hover:bg-blue-50/30"
        }`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={dragging ? "var(--brand-500)" : "#94a3b8"} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="transition-colors">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        <span className="text-[11px] font-medium text-slate-500">{uploading ? "Uploading..." : "Drop file or click to upload"}</span>
        <input type="file" onChange={(e) => { const f = e.target.files?.[0]; if (f) processFile(f); e.target.value = ""; }} disabled={uploading} className="hidden" />
      </label>
    </div>
  );
}
