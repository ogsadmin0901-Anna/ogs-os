"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { actionErrorMessage } from "@/lib/action-error";
import { RELEASE_REF_MAX } from "@/lib/agent/release-model";
import { cn } from "@/lib/utils";
import { FIELD, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/agent-training/training-ui";
import type { PendingReleaseGroupView } from "@/actions/release-pending";

// Hộp "Đã phát hành bản này" (portal ra body): chọn mốc — mọi việc gộp tới giờ, hoặc tới 1 việc cụ thể (việc gộp sau việc đó vẫn chờ) —
// + phiên bản / commit tuỳ chọn. Lỗi hiện ở chân hộp, hộp không đóng.

const ALL = "";

interface ReleaseDialogProps {
  group: PendingReleaseGroupView;
  onClose: () => void;
  /** Ném lỗi khi server không ghi được. */
  onConfirm: (upTo: string | null, ref: string) => Promise<void>;
}

export function ReleaseDialog({ group, onClose, onConfirm }: ReleaseDialogProps) {
  const [upTo, setUpTo] = useState<string>(ALL);
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const name = group.repoName ?? group.repoKey;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const options = [
    { value: ALL, label: `Mọi việc gộp tới giờ (${group.items.length} việc)` },
    ...group.items.map((i) => ({ value: i.workItemId, label: `Tới ${i.code ?? ""} ${i.title}`.trim() })),
  ];
  const chosenIndex = upTo === ALL ? group.items.length : group.items.length - group.items.findIndex((i) => i.workItemId === upTo);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm(upTo === ALL ? null : upTo, ref.trim());
    } catch (err) {
      setError(actionErrorMessage(err, "Không ghi được, thử lại"));
      setBusy(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onClick={busy ? undefined : onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 id={titleId} className="text-[16px] font-bold text-slate-900">
            Đã phát hành {name}
          </h2>
          <p className="text-[12px] text-slate-500">Việc gộp trước mốc này coi như đã lên production — việc đã xong mọi bước tự chuyển Done.</p>
        </div>
        <form
          className="space-y-4 px-6 py-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1">
            <span id={`${titleId}-upto`} className="block text-[12px] font-medium text-slate-500">
              Bản này gồm
            </span>
            <CustomSelect value={upTo} options={options} disabled={busy} onChange={setUpTo} aria-labelledby={`${titleId}-upto`} size="sm" />
            <p className="text-[12px] text-slate-500">{chosenIndex} việc sẽ được đánh dấu đã phát hành.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${titleId}-ref`} className="block text-[12px] font-medium text-slate-500">
              Phiên bản / commit (không bắt buộc)
            </label>
            <input
              id={`${titleId}-ref`}
              value={ref}
              maxLength={RELEASE_REF_MAX}
              disabled={busy}
              spellCheck={false}
              placeholder="vd 1.4.0 hoặc abc1234"
              onChange={(e) => setRef(e.target.value)}
              className={FIELD}
            />
          </div>
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={SECONDARY_BUTTON} disabled={busy} onClick={onClose}>
              Huỷ
            </button>
            <button type="submit" className={cn(PRIMARY_BUTTON, FOCUS)} disabled={busy}>
              {busy ? "Đang ghi…" : "Đã phát hành"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
