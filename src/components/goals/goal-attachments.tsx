"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { attachGoalFile, removeGoalFile } from "@/actions/goal-attachments";
import { safeHttpUrl } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";

interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
  uploadedBy: { name: string } | null;
}

interface GoalAttachmentsProps {
  goalId: string;
  attachments: Attachment[];
  /** Admin / PIC goal: tải lên / xoá file. Người khác chỉ xem + tải về. */
  canManage?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileGlyph(mimeType: string): string {
  if (mimeType.startsWith("image/")) return "🖼️";
  if (mimeType.includes("pdf")) return "📕";
  if (mimeType.includes("sheet") || mimeType.includes("excel")) return "📊";
  if (mimeType.includes("word") || mimeType.includes("document")) return "📄";
  if (mimeType.includes("zip") || mimeType.includes("compressed")) return "🗜️";
  return "📎";
}

/** Đính kèm file cho goal OUTPUT — upload → /api/upload-goal → attachGoalFile, grid + xóa (confirm). */
export function GoalAttachments({ goalId, attachments, canManage = true }: GoalAttachmentsProps) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Attachment | null>(null);

  const processFile = useCallback(
    async (file: File) => {
      setUploading(true);
      try {
        const data = await uploadEntityFile("goal", goalId, file);

        await attachGoalFile({
          goalId,
          fileName: data.fileName,
          fileUrl: data.fileUrl,
          fileSize: data.fileSize,
          mimeType: data.mimeType,
        });

        toast.success("Đã tải file lên");
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE));
      } finally {
        setUploading(false);
      }
    },
    [goalId, router],
  );

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  }

  async function handleRemove(att: Attachment) {
    setConfirmDelete(null);
    try {
      await removeGoalFile(att.id);
      toast.success("Đã xóa file");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không thể xóa file"));
    }
  }

  return (
    <div className="rounded-xl border border-slate-200/60 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <h3 className="text-[13px] font-semibold text-slate-800">Đính kèm</h3>
        <span className="text-[12px] text-slate-500">{attachments.length} file</span>
      </div>

      <div className="space-y-3 p-4">
        {canManage && (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed px-3 py-4 transition-colors focus-within:ring-2 focus-within:ring-blue-500/30 ${
            dragging
              ? "border-blue-400 bg-blue-50/50"
              : "border-slate-200 hover:border-blue-300 hover:bg-blue-50/30"
          }`}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            className="shrink-0 text-slate-400"
          >
            <path
              d="M12 5v14M5 12h14"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="text-[12px] font-medium text-slate-600">
            {uploading ? "Đang tải lên..." : "Kéo thả hoặc chọn file"}
          </span>
          {/* sr-only (không phải hidden) → chọn file được bằng bàn phím */}
          <input
            type="file"
            onChange={handleFileChange}
            disabled={uploading}
            className="sr-only"
            aria-label="Chọn file đính kèm"
          />
        </label>
        )}

        {attachments.length === 0 ? (
          <p className="py-2 text-center text-[12px] text-slate-500">Chưa có file đính kèm</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="group flex items-center gap-3 rounded-lg border border-slate-100 px-3 py-2.5 transition-colors hover:bg-slate-50"
              >
                <span className="text-lg leading-none" aria-hidden>
                  {fileGlyph(att.mimeType)}
                </span>
                <a
                  href={safeHttpUrl(att.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1"
                >
                  <p className="truncate text-[13px] font-medium text-slate-800 group-hover:text-blue-600">
                    {att.fileName}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {formatSize(att.fileSize)}
                    {att.uploadedBy ? ` · ${att.uploadedBy.name}` : ""}
                  </p>
                </a>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(att)}
                    aria-label={`Xóa file ${att.fileName}`}
                    className="rounded-md px-1.5 py-0.5 text-[12px] font-medium text-slate-500 transition-opacity hover:bg-red-50 hover:text-red-600 focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                  >
                    Xóa
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete !== null}
        title="Xóa file đính kèm?"
        description={
          confirmDelete
            ? `"${confirmDelete.fileName}" sẽ bị xóa khỏi goal và lưu trữ.`
            : undefined
        }
        confirmLabel="Xóa"
        cancelLabel="Hủy"
        variant="danger"
        onConfirm={() => confirmDelete && handleRemove(confirmDelete)}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
