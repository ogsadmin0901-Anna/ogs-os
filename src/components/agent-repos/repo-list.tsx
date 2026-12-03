"use client";

import type { ReactNode } from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";
import type { AgentRepoAdminItem } from "@/actions/agent-repos";
import { CODE_ONLY_KINDS, KIND_LABEL, PreviewBadge } from "./repo-ui";

// Bảng repo: tên + key, GitHub, loại, nhánh gốc, chạy thử được, bật / tắt (repo dùng chung — không còn cột "mặc định cho space"). Màn hẹp: mỗi repo 1 thẻ xếp dọc.

const GRID = "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.5fr)_7.5rem_6.5rem_5.5rem_4rem] lg:items-center lg:gap-4";

interface RepoListProps {
  repos: AgentRepoAdminItem[];
  busy: boolean;
  onOpen: (repo: AgentRepoAdminItem) => void;
  onToggle: (repo: AgentRepoAdminItem, active: boolean) => void;
}

export function RepoList({ repos, busy, onOpen, onToggle }: RepoListProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className={cn(GRID, "hidden border-b border-slate-200 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 lg:grid")} aria-hidden>
        <span>Repo</span>
        <span>GitHub</span>
        <span>Loại</span>
        <span title="Nhánh dev (lấy code + đích gộp)">Nhánh dev</span>
        <span>Chạy thử</span>
        <span className="text-right">Bật</span>
      </div>
      <ul className="divide-y divide-slate-100">
        {repos.map((repo) => (
          <RepoRow key={repo.id} repo={repo} busy={busy} onOpen={() => onOpen(repo)} onToggle={(on) => onToggle(repo, on)} />
        ))}
      </ul>
    </div>
  );
}

function Cell({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-baseline gap-2 lg:block", className)}>
      <span className="w-28 shrink-0 text-[12px] font-medium text-slate-500 lg:hidden">{label}</span>
      <div className="min-w-0 text-[13px] text-slate-700">{children}</div>
    </div>
  );
}

function RepoRow({
  repo,
  busy,
  onOpen,
  onToggle,
}: {
  repo: AgentRepoAdminItem;
  busy: boolean;
  onOpen: () => void;
  onToggle: (active: boolean) => void;
}) {
  return (
    <li className={cn(GRID, "space-y-1.5 px-4 py-3 transition-colors hover:bg-slate-50 lg:space-y-0", !repo.active && "bg-slate-50/60")}>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onOpen} className={cn("max-w-full truncate text-left text-[13px] font-semibold text-slate-800 hover:text-blue-700 hover:underline", FOCUS, "rounded")}>
            {repo.name}
          </button>
          <div className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-500">
            <code className="font-mono text-[11px] text-slate-600">{repo.key}</code>
            {repo.taskCount > 0 && <span>· {repo.taskCount} việc</span>}
            {!repo.active && <span className="rounded-full border border-slate-200 bg-white px-1.5 text-[10px] font-semibold text-slate-500">Đang tắt</span>}
          </div>
        </div>
        <div className="lg:hidden">
          <Switch checked={repo.active} onChange={onToggle} disabled={busy} aria-label={`Bật / tắt repo ${repo.name}`} />
        </div>
      </div>
      <Cell label="GitHub">
        <a
          href={`https://github.com/${repo.githubRepo}`}
          target="_blank"
          rel="noopener noreferrer"
          className={cn("inline-flex max-w-full items-center gap-1 font-mono text-[12px] text-blue-700 hover:underline", FOCUS, "rounded")}
        >
          <span className="truncate">{repo.githubRepo}</span>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">
            <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          </svg>
        </a>
      </Cell>
      <Cell label="Loại">{KIND_LABEL[repo.kind]}</Cell>
      <Cell label="Nhánh dev">
        <code className="font-mono text-[12px] text-slate-600">{repo.baseBranch}</code>
      </Cell>
      <Cell label="Chạy thử">
        <PreviewBadge on={repo.preview !== null} codeOnly={CODE_ONLY_KINDS.includes(repo.kind)} />
      </Cell>
      <div className="hidden justify-end lg:flex">
        <Switch checked={repo.active} onChange={onToggle} disabled={busy} aria-label={`Bật / tắt repo ${repo.name}`} />
      </div>
    </li>
  );
}
