"use client";

import { useMemo, useState } from "react";
import { getRolePromptVersion, restoreRolePrompt } from "@/actions/agent-role-prompts";
import { actionErrorMessage } from "@/lib/action-error";
import type { RolePromptVersionView } from "@/lib/agent/role-prompt-model";
import { parseMarkdown, reportTimeLabel } from "@/lib/agent-training/role-view";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MarkdownBlocks } from "./role-markdown";
import { FOCUS } from "./training-ui";

// Lịch sử phiên bản file vai trò (mới nhất trước): ai lưu, lúc nào, ghi chú, đang dùng / thôi dùng; "Xem" nội dung; "Khôi phục bản này"
// = bản mới đang dùng chép nội dung bản cũ (actions/agent-role-prompts.ts restoreRolePrompt).

interface RolePromptHistoryProps {
  versions: RolePromptVersionView[];
  canEdit: boolean;
  onRestored: () => void;
}

export function RolePromptHistory({ versions, canEdit, onRestored }: RolePromptHistoryProps) {
  const [open, setOpen] = useState<{ id: string; content: string | null } | null>(null);
  const [target, setTarget] = useState<RolePromptVersionView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function view(id: string) {
    if (open?.id === id) {
      setOpen(null);
      return;
    }
    setOpen({ id, content: null });
    setError(null);
    try {
      const v = await getRolePromptVersion(id);
      setOpen((cur) => (cur?.id === id ? { id, content: v.contentMd } : cur));
    } catch (err) {
      setOpen(null);
      setError(actionErrorMessage(err, "Không mở được phiên bản này"));
    }
  }

  async function restore() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await restoreRolePrompt(target.id);
      setTarget(null);
      onRestored();
    } catch (err) {
      setTarget(null);
      setError(actionErrorMessage(err, "Không khôi phục được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  if (versions.length === 0) return <p className="text-[13px] text-slate-500">Chưa ai sửa file vai trò này trên OS — agent đang dùng file gốc.</p>;

  return (
    <div className="space-y-2">
      {error && (
        <p role="alert" className="text-[13px] text-red-600">
          {error}
        </p>
      )}
      <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {versions.map((v) => (
          <li key={v.id} className="px-3 py-2 text-[13px]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 text-slate-800">
                <span className="font-semibold tabular-nums">Bản #{v.number}</span> · {v.createdBy} ·{" "}
                <span className="tabular-nums text-slate-500">{reportTimeLabel(v.createdAt)}</span>
                {v.active && (
                  <span className="ml-2 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[11px] font-semibold text-emerald-700">
                    Đang dùng
                  </span>
                )}
              </p>
              <span className="flex shrink-0 items-center gap-3">
                <button
                  type="button"
                  onClick={() => void view(v.id)}
                  aria-expanded={open?.id === v.id}
                  className={cn("rounded text-[12px] font-medium text-blue-700 hover:underline", FOCUS)}
                >
                  {open?.id === v.id ? "Ẩn" : "Xem"}
                </button>
                {canEdit && !v.active && (
                  <button
                    type="button"
                    onClick={() => setTarget(v)}
                    className={cn("rounded text-[12px] font-medium text-blue-700 hover:underline", FOCUS)}
                  >
                    Khôi phục bản này
                  </button>
                )}
              </span>
            </div>
            {v.note && <p className="text-slate-700">{v.note}</p>}
            {!v.active && v.deactivatedBy && v.deactivatedAt && (
              <p className="text-[12px] text-slate-500">
                Thôi dùng lúc <span className="tabular-nums">{reportTimeLabel(v.deactivatedAt)}</span> · {v.deactivatedBy}
              </p>
            )}
            {open?.id === v.id && <VersionContent content={open.content} />}
          </li>
        ))}
      </ol>
      <ConfirmDialog
        open={target !== null}
        title={target ? `Khôi phục bản #${target.number}?` : "Khôi phục?"}
        description="Agent sẽ dùng lại nội dung bản này từ lượt chạy kế tiếp. Lịch sử ghi thêm 1 bản mới."
        confirmLabel="Khôi phục"
        cancelLabel="Huỷ"
        busy={busy}
        busyLabel="Đang khôi phục…"
        onConfirm={() => void restore()}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

function VersionContent({ content }: { content: string | null }) {
  const blocks = useMemo(() => (content ? parseMarkdown(content) : []), [content]);
  if (content === null) return <div className="mt-2 h-24 animate-pulse rounded-lg bg-slate-100" aria-busy="true" aria-label="Đang tải" />;
  return (
    <div className="mt-2 max-h-[420px] overflow-y-auto rounded-lg border border-slate-100 bg-slate-50/60 px-3 py-2">
      <MarkdownBlocks blocks={blocks} />
    </div>
  );
}
