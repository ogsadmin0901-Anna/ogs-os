"use client";

import { useState } from "react";
import { toast } from "sonner";
import { createSprint } from "@/actions/sprints";
import { Input } from "@/components/ui/input";
import { toastActionError } from "@/lib/toast-helpers";
import { latestSprint, shiftEndDate, suggestNextSprint, type SprintLike } from "@/lib/sprint-naming";

interface SprintCreateInlineProps {
  spaceId: string;
  /** Sprint của space (mọi trạng thái) — để gợi ý tên / ngày từ sprint cuối. */
  sprints: readonly SprintLike[];
  onCreated: () => void;
  onCancel: () => void;
}

/** Form tạo 1 sprint ở Backlog: tên + ngày điền sẵn theo sprint cuối (chỉ gợi ý, sửa được hết). */
export function SprintCreateInline({ spaceId, sprints, onCreated, onCancel }: SprintCreateInlineProps) {
  // Gợi ý chốt lúc mở form — router.refresh() sau đó không ghi đè thứ người dùng đang gõ.
  const [suggestion] = useState(() => ({ next: suggestNextSprint(sprints), from: latestSprint(sprints)?.name ?? null }));
  const [name, setName] = useState(suggestion.next?.name ?? "");
  const [startDate, setStartDate] = useState(suggestion.next?.startDate ?? "");
  const [endDate, setEndDate] = useState(suggestion.next?.endDate ?? "");
  const [busy, setBusy] = useState(false);

  function changeStart(value: string) {
    setEndDate(shiftEndDate(startDate, endDate, value));
    setStartDate(value);
  }

  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await createSprint({ name: name.trim(), spaceId, startDate: startDate || undefined, endDate: endDate || undefined });
      toast.success("Sprint created");
      onCreated();
    } catch (err) {
      toastActionError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
      className="rounded-xl border border-blue-200 bg-blue-50/30 px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Input autoFocus aria-label="Tên sprint" placeholder="Sprint name, e.g. Sprint 3 — Feature X" maxLength={100}
          value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()}
          className="h-8 min-w-[180px] flex-1 border-slate-200 text-[13px]" />
        <div className="flex items-center gap-1.5">
          <Input type="date" aria-label="Ngày bắt đầu" value={startDate} onChange={(e) => changeStart(e.target.value)}
            className="h-8 w-[140px] border-slate-200 text-[13px]" />
          <span aria-hidden className="text-[12px] text-slate-500">→</span>
          <Input type="date" aria-label="Ngày kết thúc" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)}
            className="h-8 w-[140px] border-slate-200 text-[13px]" />
        </div>
        <button type="submit" disabled={!name.trim() || busy}
          className="rounded-lg bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40">
          {busy ? "Creating…" : "Create"}
        </button>
        <button type="button" onClick={onCancel}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-50">
          Cancel
        </button>
      </div>
      {suggestion.from && (
        <p className="mt-1.5 text-[12px] text-slate-500">
          Gợi ý nối tiếp sprint “{suggestion.from}” — sửa tên / ngày nếu chưa đúng (vd. sang tháng mới).
        </p>
      )}
    </form>
  );
}
