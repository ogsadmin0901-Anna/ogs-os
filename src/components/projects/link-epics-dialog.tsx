"use client";

import { useContext, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Link2, Search } from "lucide-react";
import { linkProjectEpic } from "@/actions/projects";
import { GoalModal, MODAL_INPUT } from "@/components/goals/goal-modal";
import { actionErrorMessage } from "@/lib/action-error";
import type { AvailableEpic } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { TaskEditedContext } from "./plan/task-row";
import { SECONDARY_BUTTON, SMALL_BUTTON, SUBMIT_BUTTON } from "./project-ui";
import { useTranslations } from "next-intl";

// "Thêm epic có sẵn" (owner 2026-11-05: "không có chỗ để add thêm epic hiện có vào dự án"): chọn 1 hay nhiều epic của space chưa
// thuộc dự án nào (người xem sửa được) → gắn vào cuối dự án. Có ở đầu Kế hoạch của trang dự án (cả Timeline lẫn Danh sách) và
// ở dòng dự án đang mở trên danh sách Projects. Epic vẫn hiện ở Backlog / Timeline chung như cũ.

const fold = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

function LinkEpicsDialog({ projectId, epics, onClose }: { projectId: string; epics: readonly AvailableEpic[]; onClose: () => void }) {
  const t = useTranslations("components.projects.linkEpicsDialog");
  const router = useRouter();
  const onLinked = useContext(TaskEditedContext);
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const shown = useMemo(() => {
    const q = fold(query.trim());
    return q ? epics.filter((e) => fold(`${e.key} ${e.title}`).includes(q)) : epics;
  }, [epics, query]);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = async () => {
    if (picked.size === 0 || saving) return;
    setSaving(true);
    let added = 0;
    let failure: string | null = null;
    // Lần lượt (giữ đúng thứ tự chọn ở cuối dự án); 1 epic lỗi (vd vừa vào dự án khác) không chặn các epic còn lại.
    for (const epic of epics.filter((e) => picked.has(e.id))) {
      try {
        await linkProjectEpic({ projectId, epicId: epic.id });
        added += 1;
      } catch (err) {
        failure = actionErrorMessage(err, t("khongThemDuoc", { key: epic.key }));
      }
    }
    if (added > 0) toast.success(t("daThemEpicVaoDu", { added }));
    if (failure) toast.error(failure);
    router.refresh();
    onLinked();
    setSaving(false);
    if (added > 0) onClose();
  };

  return (
    <GoalModal
      open
      title={t("themEpicCoSan")}
      subtitle={t("chonEpicCuaSpaceChua")}
      onClose={() => !saving && onClose()}
      width="max-w-xl"
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={SECONDARY_BUTTON}>
            {t("huy")}
          </button>
          <button type="button" data-link-epics-save onClick={() => void save()} disabled={picked.size === 0 || saving} className={SUBMIT_BUTTON}>
            {saving ? t("dangThem") : picked.size > 0 ? t("themEpic", { size: picked.size }) : t("themEpic2")}
          </button>
        </div>
      }
    >
      {epics.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-3 text-[13px] leading-relaxed text-slate-600">
          {t("spaceKhongConEpicNao")}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="relative">
            <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <label htmlFor={searchId} className="sr-only">
              {t("timEpic")}
            </label>
            <input
              id={searchId}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("timTheoTenHoacMa")}
              className={cn(MODAL_INPUT, "pl-9")}
            />
          </div>
          <ul data-link-epics-list className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {shown.map((e) => {
              const on = picked.has(e.id);
              return (
                <li key={e.id}>
                  <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5 text-[13px] hover:bg-slate-50", on && "bg-blue-50/60")}>
                    <input type="checkbox" checked={on} onChange={() => toggle(e.id)} className="h-4 w-4 shrink-0 accent-blue-600" />
                    {e.key && <span className="shrink-0 font-mono text-[12px] text-slate-500">{e.key}</span>}
                    <span className="min-w-0 flex-1 truncate text-slate-800" title={e.title}>
                      {e.title}
                    </span>
                  </label>
                </li>
              );
            })}
            {shown.length === 0 && <li className="px-3 py-3 text-[13px] text-slate-500">{t("khongCoEpicKhop", { query })}</li>}
          </ul>
        </div>
      )}
    </GoalModal>
  );
}

/** Nút mở hộp "Thêm epic có sẵn". */
export function LinkEpicsButton({ projectId, epics, className }: { projectId: string; epics: readonly AvailableEpic[]; className?: string }) {
  const t = useTranslations("components.projects.linkEpicsDialog");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-link-epics-open onClick={() => setOpen(true)} className={cn(SMALL_BUTTON, className)}>
        <Link2 size={14} aria-hidden />
        {t("themEpicCoSan")}
      </button>
      {open && <LinkEpicsDialog projectId={projectId} epics={epics} onClose={() => setOpen(false)} />}
    </>
  );
}
