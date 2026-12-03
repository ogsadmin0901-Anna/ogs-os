"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { getMemoryFileVersion, listMemoryFileVersions, restoreMemoryFileVersion } from "@/actions/corp-memory";
import { actionErrorMessage } from "@/lib/action-error";
import type { MemoryVersionDetail, MemoryVersionItem } from "@/lib/corp-memory/types";
import { cn } from "@/lib/utils";
import { MemoryMarkdown } from "./memory-markdown";
import { FOCUS, formatWhen, MemoryDialog, PRIMARY_BUTTON, SECONDARY_BUTTON } from "./memory-ui";

// Lịch sử 1 file: danh sách các lần lưu (mới nhất trước) → bấm xem bản đó → "Khôi phục bản này" (lưu thành bản mới). File tự nạp chỉ xem.

interface MemoryHistoryDialogProps {
  fileId: string;
  fileName: string;
  canRestore: boolean;
  onClose: () => void;
  onRestored: () => void;
}

export function MemoryHistoryDialog({ fileId, fileName, canRestore, onClose, onRestored }: MemoryHistoryDialogProps) {
  const [versions, setVersions] = useState<MemoryVersionItem[] | null>(null);
  const [selected, setSelected] = useState<MemoryVersionDetail | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    listMemoryFileVersions(fileId)
      .then((rows) => alive && setVersions(rows))
      .catch((err) => {
        toast.error(actionErrorMessage(err, "Không tải được lịch sử"));
        if (alive) setVersions([]);
      });
    return () => {
      alive = false;
    };
  }, [fileId]);

  async function open(id: string) {
    try {
      setSelected(await getMemoryFileVersion(id));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không mở được bản này"));
    }
  }

  async function restore() {
    if (!selected) return;
    setBusy(true);
    try {
      await restoreMemoryFileVersion({ versionId: selected.id });
      toast.success("Đã khôi phục — bản hiện tại vẫn còn trong lịch sử");
      onRestored();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không khôi phục được"));
      setBusy(false);
    }
  }

  const latestId = versions?.[0]?.id;

  return (
    <MemoryDialog
      title={`Lịch sử — ${fileName}`}
      size="xl"
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={SECONDARY_BUTTON} onClick={onClose} disabled={busy}>
            Đóng
          </button>
          {canRestore && selected && selected.id !== latestId && (
            <button type="button" className={PRIMARY_BUTTON} onClick={restore} disabled={busy}>
              {busy ? "Đang khôi phục…" : "Khôi phục bản này"}
            </button>
          )}
        </>
      }
    >
      {versions === null ? (
        <p className="text-[13px] text-slate-500">Đang tải…</p>
      ) : versions.length === 0 ? (
        <p className="text-[13px] text-slate-500">Chưa có lịch sử.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[240px_1fr]">
          <ol className="space-y-1 md:max-h-[60dvh] md:overflow-y-auto">
            {versions.map((v, i) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => open(v.id)}
                  aria-current={selected?.id === v.id || undefined}
                  className={cn("w-full rounded-md px-2.5 py-2 text-left transition-colors", FOCUS, selected?.id === v.id ? "bg-blue-50" : "hover:bg-slate-50")}
                >
                  <span className="block text-[12px] font-semibold text-slate-800">
                    {formatWhen(v.createdAt)}
                    {i === 0 && <span className="ml-1.5 font-normal text-slate-500">· bản hiện tại</span>}
                  </span>
                  <span className="block text-[12px] text-slate-500">{v.createdByName ?? "Tự nạp"}</span>
                  {v.note && <span className="mt-0.5 block truncate text-[12px] text-slate-600">{v.note}</span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="min-w-0 rounded-lg border border-slate-200 px-3 py-2 md:max-h-[60dvh] md:overflow-y-auto">
            {selected ? (
              <>
                <p className="mb-2 text-[12px] text-slate-500">
                  {selected.name} · {formatWhen(selected.createdAt)}
                </p>
                <MemoryMarkdown content={selected.contentMd} />
              </>
            ) : (
              <p className="text-[13px] text-slate-500">Chọn 1 lần lưu để xem nội dung lúc đó.</p>
            )}
          </div>
        </div>
      )}
    </MemoryDialog>
  );
}
