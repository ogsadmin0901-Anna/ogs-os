"use client";

import { formatDate } from "@/lib/format-date";
import { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";
import { RELEASE_FIELD } from "@/lib/agent/release-model";
import { RISK_FLAG_FIELD, RISK_FLAG_FIELD_LABEL, RISK_NOTE_FIELD, RISK_NOTE_FIELD_LABEL } from "@/lib/work-item-risk-model";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface Activity {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
  user: { id: string; name: string; avatarUrl?: string | null };
}

const FIELD_LABELS: Record<string, string> = {
  status: "Status", priority: "Priority", title: "Title", description: "Description",
  assigneeId: "Assignee", reporterId: "Reporter", managerId: "Người phụ trách", parentId: "Parent", epicId: "Epic", sprintId: "Sprint", estimate: "Estimate",
  deadline: "Deadline", deadlineAt: "Hạn (ngày giờ)", deliveryDate: "Mốc bàn giao", points: "Points", goal: "Goal", team: "Team",
  // Nhãn dây chuyền AI (ai:*) — vd admin duyệt plan dự án → "ai:spec-san-sang" (src/actions/project-plan.ts).
  aiState: "AI",
  // Chạy / bỏ qua từng bước kiểm (src/lib/agent/run-checks-model.ts).
  runUiux: "Agent UI/UX", runTester: "Agent Tester",
  // Quy trình agent của việc (src/lib/agent/workflow-choice-model.ts).
  workflow: "Quy trình",
  // Ô Hướng dẫn chi tiết cho Agent (src/lib/agent/agent-guide-model.ts) — lịch sử ghi 120 ký tự đầu.
  agentGuide: "Hướng dẫn chi tiết cho Agent",
  // Ô Quay video demo (src/lib/agent/demo-video-model.ts).
  demoVideo: "Quay video demo",
  // Ô Agent bắt đầu từ (src/lib/agent/agent-start-model.ts).
  agentStartAt: "Agent bắt đầu từ",
  // Duyệt từng việc Agent PO đề xuất (src/lib/projects/plan-item.ts): Chờ duyệt / Cần sửa / Đã duyệt / Đã bỏ.
  planState: "Duyệt việc",
  // Cờ rủi ro người tự gắn trên Story / Task (src/lib/work-item-risk-model.ts).
  [RISK_FLAG_FIELD]: RISK_FLAG_FIELD_LABEL,
  // Mô tả rủi ro (EXC-1786): cũ → mới; gỡ cờ ghi cũ → trống.
  [RISK_NOTE_FIELD]: RISK_NOTE_FIELD_LABEL,
};

export function WorkItemActivityLog({ activities }: { activities: Activity[] }) {
  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-6 text-slate-300">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 8v4l3 3" /><circle cx="12" cy="12" r="10" /></svg>
        <span className="text-[12px] mt-1.5">No activity yet</span>
      </div>
    );
  }

  return (
    <div>
      {/* Activity header */}
      <div className="flex items-center gap-1.5 mb-3 text-[12px] font-semibold text-slate-500">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
        Activity
      </div>
      <div className="space-y-0">
        {activities.map((a) => {
          const label = FIELD_LABELS[a.field] ?? a.field;
          // Thao tác qua connector Claude (src/lib/mcp/tools.ts): 1 dòng "… thao tác qua Claude: Sửa trạng thái, người làm".
          const viaClaude = a.field === VIA_CLAUDE_FIELD;
          // Repo của việc lên production (src/lib/agent/release.ts): 1 dòng "Đã phát hành — arena-qms abc1234".
          const released = a.field === RELEASE_FIELD;
          return (
            <div key={a.id} className="flex gap-3 border-l-[3px] border-blue-200 py-2.5 pl-4 ml-3">
              <UserCardTrigger userId={a.user.id} name={a.user.name} className="-ml-[18px] shrink-0 self-start">
                <UserAvatar name={a.user.name} avatarUrl={a.user.avatarUrl} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-100 to-slate-200 text-[9px] font-bold text-slate-600 shadow-sm" />
              </UserCardTrigger>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] text-slate-700 leading-relaxed">
                  <UserCardTrigger userId={a.user.id} name={a.user.name}><span className="font-semibold hover:underline">{a.user.name}</span></UserCardTrigger>
                  {released ? (
                    <>
                      {" · "}
                      <span className="inline-flex items-center rounded-md border border-orange-100 bg-orange-50 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700">{a.newValue}</span>
                    </>
                  ) : viaClaude ? (
                    <>
                      {" thao tác qua "}
                      <span className="inline-flex items-center rounded-md border border-violet-100 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold text-violet-700">Claude</span>
                      {a.newValue && <>: {a.newValue}</>}
                    </>
                  ) : (
                    <>
                      {" changed "}
                      <span className="font-semibold">{label}</span>
                      {a.oldValue && <> from <span className="inline-flex items-center rounded-md bg-red-50 border border-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-600">{a.oldValue}</span></>}
                      {a.newValue && <> to <span className="inline-flex items-center rounded-md bg-green-50 border border-green-100 px-1.5 py-0.5 text-[11px] font-semibold text-green-600">{a.newValue}</span></>}
                    </>
                  )}
                </p>
                <p className="text-[10px] text-slate-400 italic mt-0.5">{formatDate(a.createdAt)}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
