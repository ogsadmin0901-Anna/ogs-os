"use client";

import { useId, useState, type FormEvent } from "react";
import { CustomSelect } from "@/components/custom-select";
import { previewRoleContext } from "@/actions/agent-roles";
import { actionErrorMessage } from "@/lib/action-error";
import { CONTEXT_LIMITS, type AgentRoleName, type MemoryContextItem } from "@/lib/agent/memory-model";
import { ROLE_LABEL } from "@/lib/agent-training/types";
import { normalizeTaskCode, type RolePreviewView, type RoleProjectOption } from "@/lib/agent-training/role-view";
import { cn } from "@/lib/utils";
import { RoleSection } from "./role-ui";
import { FIELD, FOCUS, KindChip, PRIMARY_BUTTON, RoleChips } from "./training-ui";

// "Xem trước agent nhận gì": gõ mã việc (EXC-12) hoặc chọn dự án → đúng 2 danh sách bộ chạy đưa cho agent của vai ở việc đó
// (Kiến thức cốt lõi = Luôn đưa; Kiến thức liên quan việc này = tìm theo việc). Chỉ xem — không tính là agent đã dùng.

const NO_PROJECT = "";
const formatNumber = (n: number) => n.toLocaleString("vi-VN");

interface RolePreviewProps {
  role: AgentRoleName;
  projects: RoleProjectOption[];
  onOpen: (id: string) => void;
}

interface Shown {
  subject: string;
  result: RolePreviewView;
}

export function RolePreview({ role, projects, onOpen }: RolePreviewProps) {
  const inputId = useId();
  const errorId = useId();
  const [task, setTask] = useState("");
  const [project, setProject] = useState(NO_PROJECT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  const projectOptions = [
    { value: NO_PROJECT, label: "Không chọn dự án" },
    ...projects.map((p) => ({ value: p.id, label: `${p.spaceKey} — ${p.name}` })),
  ];
  const ready = task.trim() !== "" || project !== NO_PROJECT;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const code = task.trim() ? normalizeTaskCode(task) : null;
    if (task.trim() && !code) {
      setError("Mã việc chưa đúng dạng — gõ như EXC-12");
      return;
    }
    const projectId = code ? null : project || null;
    if (!code && !projectId) {
      setError("Nhập mã việc hoặc chọn dự án");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await previewRoleContext({ role, task: code, project: projectId });
      const subject = code ?? projectOptions.find((o) => o.value === projectId)?.label ?? "dự án đã chọn";
      setShown({ subject, result });
    } catch (err) {
      setShown(null);
      setError(actionErrorMessage(err, "Không xem trước được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleSection title="Xem trước agent nhận gì">
      <form onSubmit={submit} className="space-y-2" noValidate>
        <p className="text-[13px] text-slate-600">
          Chọn một việc hoặc một dự án để xem agent {ROLE_LABEL[role]} sẽ được đưa những kiến thức nào khi làm việc đó.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={inputId} className="sr-only">
            Mã việc
          </label>
          <input
            id={inputId}
            value={task}
            onChange={(e) => {
              setTask(e.target.value);
              if (e.target.value.trim()) setProject(NO_PROJECT);
              setError(null);
            }}
            placeholder="Mã việc, vd EXC-12"
            maxLength={25}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            className={cn(FIELD, "h-8 w-44 rounded-md font-mono uppercase placeholder:font-sans placeholder:normal-case")}
          />
          <span className="text-[12px] text-slate-500">hoặc</span>
          <div className="w-full min-w-0 sm:w-72">
            <CustomSelect
              size="sm"
              value={project}
              options={projectOptions}
              aria-label="Dự án"
              placeholder="Chọn dự án"
              onChange={(v) => {
                setProject(v);
                if (v) setTask("");
                setError(null);
              }}
            />
          </div>
          <button type="submit" className={cn(PRIMARY_BUTTON, "h-8")} disabled={busy || !ready}>
            {busy ? "Đang xem…" : "Xem"}
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="text-[13px] text-red-600">
            {error}
          </p>
        )}
      </form>

      {shown && <PreviewResult role={role} shown={shown} onOpen={onOpen} />}
    </RoleSection>
  );
}

function PreviewResult({ role, shown, onOpen }: { role: AgentRoleName; shown: Shown; onOpen: (id: string) => void }) {
  const { pinned, related, truncated } = shown.result;
  return (
    <div className="mt-4 space-y-4 border-t border-slate-100 pt-3">
      <p className="text-[12px] text-slate-500">
        Agent {ROLE_LABEL[role]} nhận cho <b className="font-semibold text-slate-800">{shown.subject}</b>:
      </p>
      <ContextGroup
        title="Kiến thức cốt lõi"
        hint="Các mục Luôn đưa — dùng chung và của space chứa việc này."
        items={pinned}
        empty="Không có mục Luôn đưa nào."
        onOpen={onOpen}
        notice={
          truncated
            ? `Đã bỏ bớt vì quá dài: agent chỉ nhận tối đa ${formatNumber(CONTEXT_LIMITS.pinnedChars)} ký tự mục Luôn đưa, các mục sửa lâu hơn bị bỏ.`
            : null
        }
      />
      <ContextGroup
        title="Kiến thức liên quan việc này"
        hint={`Tìm theo tên, nhãn và đầu mô tả của việc; tối đa ${CONTEXT_LIMITS.relatedItems} mục, mỗi mục cắt còn ${formatNumber(CONTEXT_LIMITS.relatedItemChars)} ký tự.`}
        items={related}
        empty="Không tìm thấy mục nào liên quan."
        onOpen={onOpen}
        notice={null}
      />
    </div>
  );
}

interface ContextGroupProps {
  title: string;
  hint: string;
  items: MemoryContextItem[];
  empty: string;
  notice: string | null;
  onOpen: (id: string) => void;
}

function ContextGroup({ title, hint, items, empty, notice, onOpen }: ContextGroupProps) {
  return (
    <div className="space-y-1.5">
      <h3 className="flex items-baseline gap-2 text-[13px] font-semibold text-slate-800">
        {title}
        <span className="rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600">{items.length}</span>
      </h3>
      <p className="text-[12px] text-slate-500">{hint}</p>
      {notice && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{notice}</p>}
      {items.length === 0 ? (
        <p className="text-[13px] text-slate-600">{empty}</p>
      ) : (
        <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {items.map((item) => (
            <ContextRow key={item.id} item={item} onOpen={() => onOpen(item.id)} />
          ))}
        </ol>
      )}
    </div>
  );
}

function ContextRow({ item, onOpen }: { item: MemoryContextItem; onOpen: () => void }) {
  return (
    <li className="px-3 py-2">
      <details className="group">
        <summary className={cn("flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded [&::-webkit-details-marker]:hidden", FOCUS)}>
          <svg
            className="shrink-0 text-slate-400 transition-transform group-open:rotate-90"
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
          <span className="min-w-0 text-[13px] font-medium text-slate-800">{item.title}</span>
          <KindChip kind={item.kind} />
          <RoleChips roles={item.roles} />
        </summary>
        <div className="mt-2 space-y-2 pl-5">
          {item.summary && <p className="text-[12px] italic text-slate-600">{item.summary}</p>}
          <p className="whitespace-pre-wrap break-words rounded-md bg-slate-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{item.content}</p>
          {item.fileCaptions.length > 0 && (
            <ul className="space-y-0.5 text-[12px] text-slate-600">
              {item.fileCaptions.map((caption, i) => (
                <li key={i}>Ảnh: {caption}</li>
              ))}
            </ul>
          )}
          <button type="button" onClick={onOpen} className={cn("rounded text-[12px] font-medium text-blue-700 hover:underline", FOCUS)}>
            Mở mục này
          </button>
        </div>
      </details>
    </li>
  );
}
