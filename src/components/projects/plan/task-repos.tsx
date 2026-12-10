"use client";

import { useState } from "react";
import { CircleAlert, Plus, X } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { REPO_LIMITS } from "@/lib/agent/repo-model";
import { lacksRepo, type RepoRef } from "@/lib/projects/plan-repos";
import type { ProjectTask } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { reposEdit, type TaskEdit } from "../tasks/task-edits";
import { FOCUS } from "../project-ui";
import { useTranslations } from "next-intl";

// Dòng "Repo" dưới 1 việc trong Kế hoạch: repo (mã nguồn) Agent Dev sẽ mở cho việc này. Repo dùng chung cho mọi space — Agent PO
// đề xuất cho từng US, người duyệt plan xem / chọn / sửa ngay tại đây trước khi bấm Duyệt (lưu ngay khi thêm / bỏ, như ô Repo trong
// panel việc). Việc giao Agent mà chưa có repo → chip vàng "Chưa chọn repo" (Agent Dev sẽ hỏi PO). Việc giao người, chưa có repo →
// không hiện dòng. Chưa có repo nào trong danh sách (Users → Agent AI → Repo) → ẩn hẳn.

const CHIP = "inline-flex h-6 max-w-full items-center gap-1 rounded-md border px-1.5 text-[11px]";
const ADD_TRIGGER =
  "inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-60";

interface TaskReposProps {
  task: ProjectTask;
  /** Repo đang dùng chọn được ([] = chưa có repo nào → không hiện). */
  options: readonly RepoRef[];
  onSave: (edit: TaskEdit) => Promise<boolean>;
}

export function TaskRepos({ task, options, onSave }: TaskReposProps) {
  const tTaskEdits = useTranslations("components.projects.tasks.taskEdits");
  const t = useTranslations("components.projects.plan.taskRepos");
  const [selected, setSelected] = useState<RepoRef[]>(task.repos);
  const [busy, setBusy] = useState(false);
  if (options.length === 0) return null;
  const missing = lacksRepo({ status: task.status, assignee: task.assignee, repos: selected }, true);
  if (selected.length === 0 && !missing) return null;

  const remaining = options.filter((o) => !selected.some((s) => s.key === o.key));
  const canAdd = task.canEditRepos && remaining.length > 0 && selected.length < REPO_LIMITS.perTask;

  const save = async (next: RepoRef[], ok: string) => {
    const before = selected;
    setSelected(next);
    setBusy(true);
    const saved = await onSave(reposEdit(tTaskEdits, task.id, next.map((r) => r.key), ok));
    setBusy(false);
    if (!saved) setSelected(before);
  };
  const add = (key: string) => {
    const repo = options.find((o) => o.key === key);
    if (repo && !selected.some((s) => s.key === key)) void save([...selected, repo], t("daChonRepo", { name: repo.name }));
  };

  return (
    <div data-task-repos className="mt-1.5 flex flex-wrap items-center gap-1.5 sm:ml-[68px]" aria-busy={busy}>
      <span className="text-[11px] font-medium text-slate-500">{t("repo")}</span>
      {selected.map((repo) => (
        <span key={repo.key} data-task-repo={repo.key} className={cn(CHIP, "border-slate-200 bg-white text-slate-700", task.canEditRepos && "pr-0.5")}>
          <span className="truncate font-medium">{repo.name}</span>
          <span className="shrink-0 font-mono text-[10px] text-slate-400">{repo.key}</span>
          {task.canEditRepos && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(selected.filter((s) => s.key !== repo.key), t("daBoRepo", { name: repo.name }))}
              aria-label={t("boRepoKhoi", { name: repo.name, title: task.title })}
              title={t("boRepo", { name: repo.name })}
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:pointer-events-none disabled:opacity-50",
                FOCUS,
              )}
            >
              <X size={12} aria-hidden />
            </button>
          )}
        </span>
      ))}
      {missing && (
        <span
          data-task-repo-missing
          title={t("agentDevSeHoiAgent")}
          className={cn(CHIP, "border-amber-300 bg-amber-50 font-semibold text-amber-800")}
        >
          <CircleAlert size={12} aria-hidden className="shrink-0 text-amber-600" />
          {t("chuaChonRepo")}
        </span>
      )}
      {canAdd && (
        <CustomSelect
          value=""
          onChange={add}
          options={remaining.map((o) => ({ value: o.key, label: `${o.name} (${o.key})` }))}
          disabled={busy}
          aria-label={t("chonRepoCho", { title: task.title })}
          menuMinWidth={240}
          triggerClassName={cn(ADD_TRIGGER, FOCUS)}
          triggerContent={
            <>
              <Plus size={12} aria-hidden />
              {selected.length === 0 ? t("chonRepo") : t("themRepo")}
            </>
          }
        />
      )}
    </div>
  );
}
