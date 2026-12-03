"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addAttachment, getBugAttachments } from "@/actions/bugs";
import { safeHttpUrl } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";

interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
}

interface BugAttachmentsProps {
  bugId: string;
  /** Bỏ trống → component tự nạp (dùng cho side-panel không truyền sẵn attachments). */
  attachments?: Attachment[];
  userRole: string;
}

export function BugAttachments({ bugId, attachments: initial, userRole }: BugAttachmentsProps) {
  const router = useRouter();
  const [attachments, setAttachments] = useState<Attachment[]>(initial ?? []);
  const [uploading, setUploading] = useState(false);

  // Side-panel không truyền attachments → tự nạp.
  useEffect(() => {
    if (initial !== undefined) return;
    let alive = true;
    getBugAttachments(bugId).then((rows) => { if (alive) setAttachments(rows); }).catch(() => {});
    return () => { alive = false; };
  }, [bugId, initial]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files?.length) return;

    setUploading(true);
    for (const file of Array.from(files)) {
      try {
        const { fileUrl, fileName, fileSize, mimeType } = await uploadEntityFile("bug", bugId, file);
        const attachment = await addAttachment({ bugId, fileName, fileUrl, fileSize, mimeType });
        setAttachments((prev) => [...prev, attachment]);
        toast.success(`Uploaded ${file.name}`);
      } catch (err) {
        toast.error(`${file.name}: ${actionErrorMessage(err, UPLOAD_FAILED_MESSAGE)}`);
      }
    }
    setUploading(false);
    e.target.value = "";
    router.refresh();
  }

  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold text-slate-900">
          Attachments {attachments.length > 0 && `(${attachments.length})`}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {attachments.map((att) => {
          const isImage = att.mimeType.startsWith("image/");
          return (
            <a
              key={att.id}
              href={safeHttpUrl(att.fileUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 rounded-lg border border-slate-200/60 bg-slate-50/30 px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/30"
            >
              <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${isImage ? "bg-violet-100" : "bg-blue-100"}`}>
                {isImage ? (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" className="text-violet-600">
                    <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="1.5"/>
                    <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
                    <path d="M21 15l-5-5L5 21" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" className="text-blue-600">
                    <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                    <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-medium text-slate-700">{att.fileName}</p>
                <p className="text-[10px] text-slate-400">{(att.fileSize / 1024).toFixed(1)} KB</p>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0 text-slate-300">
                <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </a>
          );
        })}

        {attachments.length === 0 && (
          <p className="py-2 text-center text-[12px] text-slate-400">No attachments</p>
        )}

        {userRole !== "DEV" && (
          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border-2 border-dashed border-slate-200 px-3 py-2.5 transition-colors hover:border-blue-300 hover:bg-blue-50/30">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="text-slate-400">
              <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
            <span className="text-[12px] font-medium text-slate-500">
              {uploading ? "Uploading..." : "Add file"}
            </span>
            <input type="file" multiple onChange={handleFileUpload} disabled={uploading} className="hidden" />
          </label>
        )}
      </CardContent>
    </Card>
  );
}
