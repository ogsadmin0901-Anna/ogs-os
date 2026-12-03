"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { CustomSelect } from "@/components/custom-select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { actionErrorMessage } from "@/lib/action-error";
import { REPO_LIMITS, RepoInputError, parseRepoInput, type RepoKind } from "@/lib/agent/repo-model";
import { cn } from "@/lib/utils";
import { FIELD, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA } from "@/components/agent-training/training-ui";
import type { AgentRepoAdminItem } from "@/actions/agent-repos";
import { EMPTY_REPO_FORM, formFromRepo, formToInput, type RepoFormState } from "./repo-form";
import { RepoPreviewFields } from "./repo-preview-fields";
import { Field, FormSection, KIND_OPTIONS, MONO_FIELD } from "./repo-ui";

// Hộp thêm / sửa 1 repo (portal ra body, như mọi hộp của OS). Kiểm ngay trên máy bằng parseRepoInput (cùng luật với server) để
// báo lỗi tại chỗ; server kiểm lại + kiểm với DB (trùng key, repo chạy trước). Lỗi hiện ở chân hộp, hộp không đóng.

interface RepoDialogProps {
  /** null = thêm mới. */
  repo: AgentRepoAdminItem | null;
  /** Key các repo khác (cho "Chạy sau repo"). */
  otherKeys: string[];
  onClose: () => void;
  /** Ném lỗi khi server không lưu được. */
  onSubmit: (input: Record<string, unknown>) => Promise<void>;
  onDelete: (() => void) | null;
}

export function RepoDialog({ repo, otherKeys, onClose, onSubmit, onDelete }: RepoDialogProps) {
  const [form, setForm] = useState<RepoFormState>(() => (repo ? formFromRepo(repo) : EMPTY_REPO_FORM));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const set = (patch: Partial<RepoFormState>) => setForm((f) => ({ ...f, ...patch }));
  const keyLocked = repo !== null && repo.taskCount > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function submit() {
    const input = formToInput(form);
    try {
      parseRepoInput(input);
    } catch (err) {
      setError(err instanceof RepoInputError ? err.message : "Dữ liệu chưa đúng");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(input);
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được, thử lại"));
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
        className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-[16px] font-bold text-slate-900">
              {repo ? `Sửa repo ${repo.name}` : "Thêm repo"}
            </h2>
            <p className="text-[12px] text-slate-500">Agent đọc các thông tin này trước khi mở repo để code, kiểm và chạy thử.</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Đóng" className={cn("rounded p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30", FOCUS)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <form
          id="repo-form"
          className="flex-1 overflow-y-auto"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <FormSection title="Thông tin">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="repo-name" label="Tên" hint="Tên dễ đọc, vd Ogs OS (web quản lý).">
                <input id="repo-name" aria-describedby="repo-name-hint" required value={form.name} maxLength={REPO_LIMITS.name} disabled={busy} onChange={(e) => set({ name: e.target.value })} className={FIELD} />
              </Field>
              <Field
                id="repo-key"
                label="Key"
                hint={keyLocked ? `${repo?.taskCount} việc đang chọn repo này — không đổi key được.` : "Tên ngắn không dấu mà việc và agent dùng, vd ogs-os."}
              >
                <input
                  id="repo-key"
                  aria-describedby="repo-key-hint"
                  required
                  value={form.key}
                  maxLength={REPO_LIMITS.key}
                  disabled={busy || keyLocked}
                  spellCheck={false}
                  onChange={(e) => set({ key: e.target.value.toLowerCase() })}
                  placeholder="ogs-os"
                  className={cn(FIELD, MONO_FIELD)}
                />
              </Field>
              <Field id="repo-github" label="GitHub" hint="owner/repo — dán link GitHub cũng được.">
                <input
                  id="repo-github"
                  aria-describedby="repo-github-hint"
                  required
                  value={form.githubRepo}
                  maxLength={REPO_LIMITS.githubRepo + 30}
                  disabled={busy}
                  spellCheck={false}
                  onChange={(e) => set({ githubRepo: e.target.value })}
                  placeholder="org/ogs-os"
                  className={cn(FIELD, MONO_FIELD)}
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0 space-y-1">
                  <span id="repo-kind-label" className="block text-[12px] font-medium text-slate-500">
                    Loại
                  </span>
                  <CustomSelect value={form.kind} options={KIND_OPTIONS} disabled={busy} onChange={(v) => set({ kind: v as RepoKind })} aria-labelledby="repo-kind-label" size="sm" />
                </div>
                <Field id="repo-branch" label="Nhánh dev (lấy code + đích gộp)">
                  <input id="repo-branch" value={form.baseBranch} maxLength={REPO_LIMITS.baseBranch} disabled={busy} spellCheck={false} onChange={(e) => set({ baseBranch: e.target.value })} placeholder="develop" className={cn(FIELD, MONO_FIELD, "h-8")} />
                </Field>
                <p className="col-span-2 text-[12px] text-slate-500">Agent tạo nhánh từ đây và chỉ gộp vào đây khi PIC duyệt code. Production do leader tự gộp.</p>
              </div>
            </div>
            <Field id="repo-desc" label="Mô tả cho agent" hint="Stack + quy ước agent cần biết trước khi làm (ngôn ngữ, framework, cách chạy, file nên đọc trước).">
              <AutoGrowTextarea
                id="repo-desc"
                aria-describedby="repo-desc-hint"
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
                minRows={4}
                disabled={busy}
                placeholder="vd: Next.js 15 App Router + Prisma / PostgreSQL. Đọc AGENTS.md trước khi sửa code."
                className={TEXTAREA}
              />
            </Field>
          </FormSection>

          <FormSection title="Cài & kiểm" hint="Mỗi dòng 1 lệnh, chạy trong thư mục repo.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="repo-install" label="Lệnh cài" hint="Chạy sau khi tải repo về và khi thư viện đổi.">
                <AutoGrowTextarea id="repo-install" aria-describedby="repo-install-hint" value={form.installCommands} onChange={(e) => set({ installCommands: e.target.value })} minRows={3} disabled={busy} spellCheck={false} placeholder="npm ci" className={cn(TEXTAREA, MONO_FIELD)} />
              </Field>
              <Field id="repo-check" label="Lệnh kiểm" hint="Agent chỉ báo xong khi mọi lệnh chạy qua.">
                <AutoGrowTextarea id="repo-check" aria-describedby="repo-check-hint" value={form.checkCommands} onChange={(e) => set({ checkCommands: e.target.value })} minRows={3} disabled={busy} spellCheck={false} placeholder={"npx tsc --noEmit -p .\nnpm test"} className={cn(TEXTAREA, MONO_FIELD)} />
              </Field>
            </div>
          </FormSection>

          <FormSection title="Tên miền thư viện">
            <Field id="repo-domains" label="Tên miền được tải thêm" hint="Ngoài npm và GitHub. Mỗi dòng 1 tên miền, vd dl.google.com hoặc *.gradle.org.">
              <AutoGrowTextarea id="repo-domains" aria-describedby="repo-domains-hint" value={form.allowedDomains} onChange={(e) => set({ allowedDomains: e.target.value })} minRows={2} disabled={busy} spellCheck={false} placeholder="dl.google.com" className={cn(TEXTAREA, MONO_FIELD)} />
            </Field>
          </FormSection>

          <RepoPreviewFields form={form} set={set} otherKeys={otherKeys} disabled={busy} />

        </form>

        <div className="space-y-2 border-t border-slate-200 px-6 py-3">
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onDelete && (
              <button type="button" disabled={busy} onClick={onDelete} className={cn(SECONDARY_BUTTON, "mr-auto border-red-200 text-red-700 hover:bg-red-50")}>
                Xoá repo
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>
              Huỷ
            </button>
            <button type="submit" form="repo-form" disabled={busy} className={PRIMARY_BUTTON}>
              {busy ? "Đang lưu…" : repo ? "Lưu" : "Thêm repo"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
