"use client";

import { Library } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import { runConfigText, runConfigTitle } from "@/lib/agent/model-label";
import type { HubAgentView } from "@/lib/agent-training/hub";
import { cn } from "@/lib/utils";
import { FOCUS } from "@/components/agent-training/training-ui";

// Cột "Xem theo" của trang Kiến thức: "Tất cả (kho chung)" + từng agent (avatar, tên, vai, model · mức suy nghĩ · trần lượt của từng bản
// chạy, số mục chờ duyệt). Chọn agent = danh sách chỉ
// còn kiến thức agent đó dùng (dùng chung + của vai). Màn hẹp (< lg): thành ô chọn phía trên danh sách.

const ALL = "";

interface HubAgentNavProps {
  agents: HubAgentView[];
  selectedId: string | null;
  onSelect: (agentId: string | null) => void;
}

export function HubAgentNav({ agents, selectedId, onSelect }: HubAgentNavProps) {
  const now = new Date();
  return (
    <>
      <div className="lg:hidden">
        <CustomSelect
          value={selectedId ?? ALL}
          aria-label="Xem theo"
          options={[
            { value: ALL, label: "Xem theo: Tất cả (kho chung)" },
            ...agents.map((a) => ({
              value: a.id,
              label: `${a.name} · ${a.roleLabel}${a.configs[0] ? ` · ${runConfigText(a.configs[0])}` : ""}${a.draftCount > 0 ? ` · ${a.draftCount} chờ` : ""}`,
              leading: <UserAvatar name={a.name} avatarUrl={a.avatarUrl} className="size-5 rounded-full bg-slate-200 text-[9px] font-semibold text-slate-600" />,
            })),
          ]}
          onChange={(v) => onSelect(v === ALL ? null : v)}
        />
      </div>

      <nav aria-label="Xem theo" className="hidden lg:block">
        <h2 className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Xem theo</h2>
        <ul className="space-y-0.5">
          <li>
            <NavButton active={selectedId === null} onClick={() => onSelect(null)}>
              <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                <Library className="size-3.5" strokeWidth={2.2} />
              </span>
              <span className="min-w-0 flex-1 truncate">Tất cả (kho chung)</span>
            </NavButton>
          </li>
          {agents.map((agent) => (
            <li key={agent.id}>
              <NavButton active={selectedId === agent.id} onClick={() => onSelect(agent.id)}>
                <span className="relative shrink-0">
                  <UserAvatar name={agent.name} avatarUrl={agent.avatarUrl} className="size-7 rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600" />
                  <span
                    aria-hidden
                    className={cn("absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-white", agent.running ? "bg-emerald-500" : "bg-slate-300")}
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{agent.name}</span>
                  <span className="block text-[11px] font-normal text-slate-500">
                    {agent.roleLabel} · {agent.running ? "đang chạy" : "đang dừng"}
                  </span>
                  {agent.configs.map((c) => (
                    <span key={c.agentName} title={runConfigTitle(c, now)} className="block text-[11px] font-normal tabular-nums text-slate-500">
                      {agent.configs.length > 1 && <span className="font-mono">{c.agentName} · </span>}
                      {runConfigText(c)}
                    </span>
                  ))}
                </span>
                {agent.draftCount > 0 && (
                  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold tabular-nums text-amber-800" title="Mục chờ duyệt agent này sẽ dùng">
                    {agent.draftCount}
                  </span>
                )}
              </NavButton>
            </li>
          ))}
        </ul>
        {agents.length === 0 && <p className="px-2 pt-2 text-[12px] text-slate-500">Chưa có agent nào đang có token. Tạo ở Cài đặt.</p>}
      </nav>
    </>
  );
}

function NavButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium transition-colors",
        FOCUS,
        active ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-700 hover:bg-slate-100",
      )}
    >
      {children}
    </button>
  );
}
