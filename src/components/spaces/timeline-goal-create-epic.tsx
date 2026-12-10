"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createEpic } from "@/actions/epics";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

/**
 * Ô nhập "Tạo epic trong goal" (trạng thái trống khi lọc theo goal): Enter → createEpic gắn goal
 * (server kiểm quyền) → toast + refresh.
 */
export function CreateEpicInGoal({ goalId, spaceId, className, autoFocus = false }: {
  goalId: string;
  spaceId: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const t = useTranslations("components.spaces.timelineGoalCreateEpic");
  const router = useRouter();
  const inputId = useId();
  const [title, setTitle] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit() {
    const value = title.trim();
    if (!value || saving) return;
    setSaving(true);
    try {
      await createEpic({ title: value, spaceId, goalId });
      toast.success(t("daTaoEpicTrongGoal"));
      setTitle("");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocEpic")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className={cn("rounded-lg border border-slate-200 bg-slate-50/70 px-3 pb-3 pt-2.5", className)}>
      <label htmlFor={inputId} className="text-[12px] font-medium text-slate-500">{t("taoEpicTrongGoal")}</label>
      <div className="mt-1.5 flex items-center gap-1.5">
        {/* Không disable khi đang lưu (disable làm rơi focus) — submit() tự chặn gửi trùng. */}
        <input
          id={inputId}
          autoFocus={autoFocus}
          value={title}
          readOnly={saving}
          aria-busy={saving}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault(); }}
          placeholder={t("tenEpicMoi")}
          className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 read-only:bg-slate-50 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
        <button
          type="submit"
          aria-disabled={!title.trim() || saving}
          className="inline-flex h-8 shrink-0 items-center rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:hover:bg-blue-600"
        >
          {saving ? t("dangTao") : t("tao")}
        </button>
      </div>
    </form>
  );
}
