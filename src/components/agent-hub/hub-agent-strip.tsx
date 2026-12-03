import { UserAvatar } from "@/components/ui/user-avatar";
import { reportTimeLabel, ROLE_DUTY } from "@/lib/agent-training/role-view";
import type { HubAgentView } from "@/lib/agent-training/hub";
import { cn } from "@/lib/utils";
import { RunConfigChip } from "@/components/agents/run-config-chip";
import { FOCUS } from "@/components/agent-training/training-ui";

// Dòng hồ sơ ngắn khi đang xem 1 agent: avatar, tên, vai, đang chạy / dừng, model · mức suy nghĩ · trần lượt từng bản chạy, "Xem khung vai
// trò" (mở panel hồ sơ vai).

interface HubAgentStripProps {
  agent: HubAgentView;
  onShowProfile: () => void;
}

export function HubAgentStrip({ agent, onShowProfile }: HubAgentStripProps) {
  const now = new Date();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5">
      <UserAvatar name={agent.name} avatarUrl={agent.avatarUrl} className="size-8 rounded-full bg-slate-200 text-[11px] font-semibold text-slate-600" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold text-slate-900">
          {agent.name} <span className="font-normal text-slate-500">· {agent.roleLabel}</span>
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-1.5 rounded-full", agent.running ? "bg-emerald-500" : "bg-slate-300")} />
            {agent.running ? "Đang chạy" : agent.lastSeenAt ? `Đang dừng · thấy lần cuối ${reportTimeLabel(agent.lastSeenAt)}` : "Chưa chạy lần nào"}
          </span>
          <span aria-hidden className="hidden sm:inline">
            ·
          </span>
          <span className="hidden sm:inline">{ROLE_DUTY[agent.role]}</span>
        </p>
        {agent.configs.length > 0 && (
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            {agent.configs.map((c) => (
              <RunConfigChip key={c.agentName} config={c} now={now} withName={agent.configs.length > 1} />
            ))}
          </p>
        )}
      </div>
      <button type="button" onClick={onShowProfile} className={cn("shrink-0 rounded text-[13px] font-medium text-blue-700 hover:underline", FOCUS)}>
        Xem khung vai trò
      </button>
    </div>
  );
}
