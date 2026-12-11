"use client";

import { useEffect, useState } from "react";
import { getWorkItemRepoField, updateWorkItemRepos } from "@/actions/work-item-repos";
import { CustomSelect } from "@/components/custom-select";
import { FieldRow } from "@/components/panel/panel-kit";
import { REPO_LIMITS } from "@/lib/agent/repo-model";
import type { RepoOption, RepoPickerView } from "@/lib/agent/task-write-model";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// Ô "Repo" trong Details của panel việc: việc đụng tới những repo nào (agent làm nhiều repo —
// docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md). Chỉ hiện khi có repo đang dùng (ADMIN thêm ở Users → Agent AI → Repo).
// Trống → chưa chọn repo: Agent Dev hỏi PO chọn trước khi làm (repo dùng chung, không mặc định theo space). Lưu ngay khi thêm / bỏ (updateWorkItemRepos: quyền sửa việc như các ô khác);
// không sửa được → panel bọc <fieldset disabled> nên nút tự khoá.

const WORK_ITEM_REPO_LABEL = "Repo"; // i18n-ignore — thuật ngữ kỹ thuật, giữ nguyên ở cả 2 bản (như "Pipeline")

const ADD_TRIGGER_CLASS =
  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:pointer-events-none disabled:opacity-60";

interface WorkItemReposRowProps {
  workItemId: string;
}

export function WorkItemReposRow({ workItemId }: WorkItemReposRowProps) {
  const t = useTranslations("components.spaces.workItemReposField");
  const [field, setField] = useState<RepoPickerView | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    getWorkItemRepoField(workItemId)
      .then((view) => {
        if (!alive) return;
        setField(view);
        setSelected(view.selected);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn ô, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setField(null);
      });
    return () => {
      alive = false;
    };
  }, [workItemId]);

  if (!field || field.options.length === 0) return null;

  const byKey = new Map(field.options.map((o) => [o.key, o]));
  const remaining = field.options.filter((o) => !selected.includes(o.key));
  const canAdd = remaining.length > 0 && selected.length < REPO_LIMITS.perTask;

  async function save(next: string[]) {
    const before = selected;
    setSelected(next);
    setPending(true);
    try {
      const saved = await updateWorkItemRepos(workItemId, next);
      setSelected(saved.repoKeys);
    } catch (err) {
      setSelected(before);
      toastActionError(err, t("khongLuuDuocRepoCua"));
    } finally {
      setPending(false);
    }
  }

  return (
    <FieldRow label={WORK_ITEM_REPO_LABEL}>
      <div className="flex min-h-8 flex-wrap items-center gap-1.5" aria-busy={pending}>
        {selected.map((key) => (
          <RepoChip key={key} repo={byKey.get(key) ?? { key, name: key, kind: "other" }} disabled={pending}
            onRemove={() => void save(selected.filter((k) => k !== key))} />
        ))}
        {selected.length === 0 && (
          <span className="px-2 text-[12px] text-slate-400">{t("chuaChon")}</span>
        )}
        {canAdd && (
          <CustomSelect
            value=""
            onChange={(key) => { if (key && !selected.includes(key)) void save([...selected, key]); }}
            options={remaining.map((o) => ({ value: o.key, label: `${o.name} (${o.key})` }))}
            disabled={pending}
            aria-label={t("themRepoChoViec")}
            menuMinWidth={240}
            triggerClassName={ADD_TRIGGER_CLASS}
            triggerContent={
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                {t("themRepo")}
              </>
            }
          />
        )}
      </div>
    </FieldRow>
  );
}

interface RepoChipProps {
  repo: RepoOption;
  disabled: boolean;
  onRemove: () => void;
}

function RepoChip({ repo, disabled, onRemove }: RepoChipProps) {
  const t = useTranslations("components.spaces.workItemReposField");
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white pl-2 pr-0.5 text-[12px] text-slate-700">
      <span className="truncate font-medium">{repo.name}</span>
      <span className="shrink-0 font-mono text-[11px] text-slate-400">{repo.key}</span>
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={t("boRepo", { name: repo.name })}
        title={t("boRepo", { name: repo.name })}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 disabled:pointer-events-none disabled:opacity-50"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
      </button>
    </span>
  );
}
