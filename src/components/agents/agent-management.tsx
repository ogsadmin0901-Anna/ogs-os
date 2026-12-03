"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bot, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import { actionErrorMessage } from "@/lib/action-error";
import { compactNumber } from "@/lib/agent/usage-model";
import { USAGE_PATH } from "@/lib/agent-training/hub";
import { RunConfigChip } from "@/components/agents/run-config-chip";
import {
  AGENT_SPACE_ROLE_LABEL,
  AGENT_SPACE_ROLES,
  memoryAccessLabel,
  type AgentSpaceRole,
} from "@/lib/agent/agent-admin-model";
import { isGatewayBot } from "@/lib/agent/os-actions-model";
import {
  setAgentController,
  setAgentFullAccess,
  setAgentLocked,
  setAgentSpaceRole,
  type AgentPersonOption,
  type AgentSpaceOption,
  type AgentView,
} from "@/actions/agents";

// Users → Agent AI → Cài đặt (chỉ ADMIN): huấn luyện / bổ sung agent CÓ SẴN — xếp vào space theo vai trò (= agent làm được gì với việc +
// kiến thức của space — lib/agent/agent-admin-model.ts), Toàn quyền, bật / tắt. Agent được tạo + cài ở phía hệ thống (server agent).

const ROLE_OPTIONS = AGENT_SPACE_ROLES.map((key) => ({ value: key, label: AGENT_SPACE_ROLE_LABEL[key] }));

interface AgentManagementProps {
  agents: AgentView[];
  spaces: AgentSpaceOption[];
  /** Nhân viên đang làm việc — chọn người điều khiển Agent Kế Toán. */
  people: AgentPersonOption[];
  /** Token Claude (vào + ra) 7 ngày qua theo id bot — actions/agent-usage.ts. */
  weekTokens: Record<string, number>;
}

export function AgentManagement({ agents, spaces, people, weekTokens }: AgentManagementProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [lockFor, setLockFor] = useState<AgentView | null>(null);
  const [fullFor, setFullFor] = useState<AgentView | null>(null);

  async function run<T>(fn: () => Promise<T>, ok?: string): Promise<T | null> {
    setBusy(true);
    try {
      const result = await fn();
      if (ok) toast.success(ok);
      router.refresh();
      return result;
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được, thử lại"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        {/* Mỗi câu khớp code (đã soát 2026-11-18): lib/agent/agent-admin-model.ts (đầu file) — đổi luật thì sửa cả đây. */}
        <div className="min-w-0 flex-1 space-y-1 text-[13px] text-slate-600">
          <p>
            <b className="text-slate-800">Người xem</b>: chỉ đọc việc và kiến thức của space.
          </p>
          <p>
            <b className="text-slate-800">Thành viên</b>: thêm bình luận, ghi bài học (chờ duyệt ở tab Kiến thức), cập nhật việc giao cho mình —
            không tạo, không xoá việc.
          </p>
          <p>
            <b className="text-slate-800">Quản lý</b>: như Thành viên, cập nhật được cả việc của người khác.
          </p>
          <p>
            <b className="text-slate-800">Toàn quyền</b> (trợ lý của sếp): đọc / tạo / sửa / xoá việc ở mọi space như Admin.
          </p>
          <p>
            <b className="text-slate-800">Người điều khiển</b> (Agent Kế Toán, Agent Sales Admin): chỉ những người này nhắn lệnh được để agent làm mọi chức
            năng trên OS trong phạm vi quyền ở trên — xem thì làm ngay; thêm / sửa / xoá thì agent tóm tắt và chờ người đó trả lời &quot;Đồng ý&quot;.
          </p>
          <p className="text-xs text-slate-500">
            Không có vai trò trong 1 space = không thấy việc của space đó · Tắt agent = agent ngừng làm ngay.
          </p>
        </div>
      </div>

      {agents.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">Chưa có agent nào — agent được tạo khi cài trên server agent.</div>
      )}

      {agents.map((agent) => (
        <AgentCard
          key={agent.id}
          agent={agent}
          spaces={spaces}
          people={people}
          weekTokens={weekTokens[agent.id] ?? 0}
          busy={busy}
          onToggleLock={() => (agent.locked ? run(() => setAgentLocked(agent.id, false), "Đã bật agent") : setLockFor(agent))}
          onToggleFull={() => (agent.fullAccess ? run(() => setAgentFullAccess(agent.id, false), "Đã tắt toàn quyền") : setFullFor(agent))}
          onSetRole={(spaceId, role) => run(() => setAgentSpaceRole(agent.id, spaceId, role), role ? "Đã lưu vai trò" : "Đã gỡ khỏi space")}
          onSetController={(userId, on) => run(() => setAgentController(agent.id, userId, on), on ? "Đã thêm người điều khiển" : "Đã bỏ người điều khiển")}
        />
      ))}

      <ConfirmDialog
        open={lockFor !== null}
        title={`Tắt agent "${lockFor?.name ?? ""}"?`}
        description="Agent ngừng làm việc ngay. Bật lại thì agent làm tiếp được."
        confirmLabel="Tắt agent"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        onCancel={() => setLockFor(null)}
        onConfirm={async () => {
          if (!lockFor) return;
          await run(() => setAgentLocked(lockFor.id, true), "Đã tắt agent");
          setLockFor(null);
        }}
      />

      <ConfirmDialog
        open={fullFor !== null}
        title={`Bật toàn quyền cho "${fullFor?.name ?? ""}"?`}
        description="Agent thành Admin: đọc, tạo, sửa, xoá việc ở MỌI space (kể cả space chưa gán). Chỉ bật cho trợ lý của sếp."
        confirmLabel="Bật toàn quyền"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        onCancel={() => setFullFor(null)}
        onConfirm={async () => {
          if (!fullFor) return;
          await run(() => setAgentFullAccess(fullFor.id, true), "Đã bật toàn quyền");
          setFullFor(null);
        }}
      />
    </div>
  );
}

function AgentCard({
  agent,
  spaces,
  people,
  weekTokens,
  busy,
  onToggleLock,
  onToggleFull,
  onSetRole,
  onSetController,
}: {
  agent: AgentView;
  spaces: AgentSpaceOption[];
  people: AgentPersonOption[];
  weekTokens: number;
  busy: boolean;
  onToggleLock: () => void;
  onToggleFull: () => void;
  onSetRole: (spaceId: string, role: AgentSpaceRole | null) => void;
  onSetController: (userId: string, on: boolean) => void;
}) {
  const [addSpace, setAddSpace] = useState("");
  const [addPerson, setAddPerson] = useState("");
  // Người điều khiển: Agent Kế Toán + Agent Sales Admin (cổng toàn quyền đã gỡ cùng Agent Kế Toán — mục này chỉ còn với bot cũ), thêm được nhiều người.
  const hasControllers = isGatewayBot(agent.username);
  const controllerIds = new Set(agent.controllers.map((c) => c.id));
  const personOptions = people.filter((p) => !controllerIds.has(p.id)).map((p) => ({ value: p.id, label: `${p.name} (@${p.username})` }));
  const [addRole, setAddRole] = useState<AgentSpaceRole>("member");
  const memberOf = new Set(agent.spaces.map((s) => s.spaceId));
  const addable = spaces.filter((s) => !memberOf.has(s.id)).map((s) => ({ value: s.id, label: `${s.key} — ${s.name}` }));
  const now = new Date();
  // Không vào space nào (và không Toàn quyền) = không thấy, không làm được việc nào — chỉ đọc kiến thức dùng chung.
  const noSpace = agent.spaces.length === 0 && !agent.fullAccess;
  // Chưa từng gọi OS và bộ chạy chưa báo cấu hình = agent chưa được cài / chưa chạy ở máy chạy agent.
  const neverRan = agent.configs.length === 0 && !agent.hasRun;

  return (
    <div className={`rounded-xl border bg-white p-4 ${agent.locked ? "border-slate-200 opacity-70" : "border-slate-200"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {agent.avatarUrl ? (
            <UserAvatar name={agent.name} avatarUrl={agent.avatarUrl} className="size-7 rounded-full bg-slate-200 text-[10px] font-semibold text-slate-600" />
          ) : (
            <Bot className="size-5 text-slate-500" aria-hidden />
          )}
          <span className="font-semibold text-slate-900">{agent.name}</span>
          <span className="text-[13px] text-slate-500">@{agent.username}</span>
          {agent.configs.map((c) => (
            <RunConfigChip key={c.agentName} config={c} now={now} withName={agent.configs.length > 1} />
          ))}
          {neverRan && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600" title="Agent chưa gọi OS lần nào — chưa được cài lên máy chạy agent">
              Chưa chạy lần nào
            </span>
          )}
          {agent.locked && <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs text-red-700">Đã tắt</span>}
          {noSpace && !agent.locked && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">Chưa vào space nào</span>}
          {agent.fullAccess && <span className="rounded bg-violet-50 px-1.5 py-0.5 text-xs text-violet-700">Toàn quyền</span>}
          <span className="text-xs text-slate-400">· đã ghi {agent.memoryCount} mục kiến thức</span>
          <Link
            href={`${USAGE_PATH}?range=7d`}
            title="Lượng dùng Claude (vào + ra) 7 ngày qua — xem ở tab Mức dùng"
            className="rounded px-1 text-xs text-slate-500 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
          >
            · Dùng 7 ngày: <span className="font-medium tabular-nums text-slate-700">{compactNumber(weekTokens)}</span>
          </Link>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-[13px] text-slate-600">
            <Switch checked={agent.fullAccess} onChange={onToggleFull} disabled={busy || agent.locked} aria-label={`Toàn quyền cho agent ${agent.name}`} />
            Toàn quyền
          </label>
          <label className="flex items-center gap-2 text-[13px] text-slate-600">
            <Switch checked={!agent.locked} onChange={onToggleLock} disabled={busy} aria-label={`Bật / tắt agent ${agent.name}`} />
            {agent.locked ? "Đang tắt" : "Đang bật"}
          </label>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section aria-label="Space và vai trò">
          <h3 className="mb-2 text-[13px] font-medium text-slate-700">Space được truy cập</h3>
          {agent.fullAccess && (
            <p className="mb-2 rounded-md bg-violet-50 px-2.5 py-1.5 text-[13px] text-violet-800">
              Toàn quyền: làm được ở mọi space như Admin (đọc / tạo / sửa / xoá việc, ghi bài học). Vai trò bên dưới chỉ có tác dụng khi tắt
              Toàn quyền.
            </p>
          )}
          <ul className="space-y-2">
            {noSpace && (
              <li className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[13px] text-amber-800">
                Chưa vào space nào — agent không thấy và không làm được việc nào, chỉ đọc kiến thức dùng chung. Thêm space bên dưới.
              </li>
            )}
            {agent.spaces.map((s) => {
              const builtIn = (AGENT_SPACE_ROLES as readonly string[]).includes(s.roleKey);
              const options = builtIn ? ROLE_OPTIONS : [{ value: s.roleKey, label: s.roleName }, ...ROLE_OPTIONS];
              return (
                <li key={s.spaceId} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="w-full min-w-0 truncate text-[13px] text-slate-800 sm:w-40" title={s.spaceName}>
                    <b>{s.spaceKey}</b> {s.spaceName}
                  </span>
                  <div className="min-w-0 flex-1 sm:max-w-64">
                    <CustomSelect
                      size="sm"
                      value={s.roleKey}
                      options={options}
                      disabled={busy || agent.locked}
                      aria-label={`Vai trò trong ${s.spaceKey}`}
                      onChange={(v) => v !== s.roleKey && onSetRole(s.spaceId, v as AgentSpaceRole)}
                    />
                  </div>
                  {!agent.fullAccess && <span className="shrink-0 text-xs text-slate-500">{memoryAccessLabel(s.memory)}</span>}
                  <Button variant="ghost" size="icon-xs" disabled={busy} aria-label={`Gỡ khỏi ${s.spaceKey}`} onClick={() => onSetRole(s.spaceId, null)}>
                    <X />
                  </Button>
                </li>
              );
            })}
          </ul>
          {!agent.locked && addable.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="w-full min-w-0 sm:w-56">
                <CustomSelect size="sm" value={addSpace} options={addable} placeholder="Thêm space…" onChange={setAddSpace} aria-label="Space cần thêm" />
              </div>
              <div className="min-w-0 flex-1 sm:w-56 sm:flex-none">
                <CustomSelect size="sm" value={addRole} options={ROLE_OPTIONS} onChange={(v) => setAddRole(v as AgentSpaceRole)} aria-label="Vai trò" />
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !addSpace}
                onClick={() => {
                  onSetRole(addSpace, addRole);
                  setAddSpace("");
                }}
              >
                Thêm
              </Button>
            </div>
          )}
        </section>

        {hasControllers && (
          <section aria-label="Người điều khiển agent">
            <h3 className="mb-2 text-[13px] font-medium text-slate-700">Người điều khiển ({agent.controllers.length})</h3>
            <p className="mb-2 text-[13px] text-slate-500">
              Nhắn lệnh được cho agent làm mọi chức năng OS trong phạm vi quyền bên trái (thêm / sửa / xoá chờ người đó &quot;Đồng ý&quot;). Người
              khác nhắn thì agent không nhận lệnh. Thêm được nhiều người.
            </p>
            <ul className="space-y-1.5">
              {agent.controllers.length === 0 && <li className="text-[13px] text-slate-500">Chưa có ai.</li>}
              {agent.controllers.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 text-[13px] text-slate-800">
                  <span className="min-w-0 truncate">
                    {c.name} <span className="text-slate-500">@{c.username}</span>
                  </span>
                  <Button variant="ghost" size="icon-xs" disabled={busy} aria-label={`Bỏ người điều khiển ${c.name}`} onClick={() => onSetController(c.id, false)}>
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
            {!agent.locked && personOptions.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <div className="w-full min-w-0 sm:w-72">
                  <CustomSelect size="sm" value={addPerson} options={personOptions} placeholder="Thêm người điều khiển…" onChange={setAddPerson} aria-label="Người điều khiển cần thêm" />
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !addPerson}
                  onClick={() => {
                    onSetController(addPerson, true);
                    setAddPerson("");
                  }}
                >
                  Thêm
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
