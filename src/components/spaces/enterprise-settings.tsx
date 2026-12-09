"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  createSecurityLevel, deleteSecurityLevel,
  createAutomationRule, deleteAutomationRule,
  createSlaDefinition, deleteSlaDefinition,
  createNotificationRule, deleteNotificationRule,
} from "@/actions/enterprise";
import { CustomSelect } from "@/components/custom-select";
import { OptionAvatar } from "@/components/ui/person-option";

const AUTOMATION_TRIGGER_OPTIONS = [
  { value: "work_item_created", label: "Work item created" },
  { value: "status_changed", label: "Status changed" },
  { value: "field_changed", label: "Field changed" },
];
const NOTIFICATION_EVENT_OPTIONS = [
  { value: "item_created", label: "Work item created" },
  { value: "status_changed", label: "Status changed" },
  { value: "commented", label: "Comment added" },
  { value: "mentioned", label: "User mentioned" },
];

type Tab = "security" | "automation" | "sla" | "notifications";

interface SecurityLevel { id: string; name: string; description: string | null; members: { user: { id: string; name: string } }[] }
interface AutomationRule { id: string; name: string; trigger: string; enabled: boolean; conditions: string; actions: string }
interface SlaDefinition { id: string; name: string; goalMinutes: number; startStatus: string | null; stopStatus: string | null }
interface NotificationRule { id: string; name: string; event: string; enabled: boolean; recipients: string; channels: string }
interface Member { id: string; name: string; avatarUrl?: string | null }

export function EnterpriseSettings({
  spaceId, security, automation, sla, notifications, members,
}: {
  spaceId: string;
  security: SecurityLevel[];
  automation: AutomationRule[];
  sla: SlaDefinition[];
  notifications: NotificationRule[];
  members: Member[];
}) {
  const [tab, setTab] = useState<Tab>("security");
  const router = useRouter();

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "security", label: "Security Levels", count: security.length },
    { id: "automation", label: "Automation", count: automation.length },
    { id: "sla", label: "SLA", count: sla.length },
    { id: "notifications", label: "Notifications", count: notifications.length },
  ];

  return (
    <div className="space-y-4">
      {/* Permission scheme đã ngừng (docs/SPACE-ROLES.md) — quyền trong space cấp theo vai trò. */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5">
        <p className="text-[13px] text-slate-600">Ai được làm gì trong space giờ cấu hình theo vai trò (Owner, Quản lý, Thành viên, Người xem, vai trò tuỳ chỉnh).</p>
        <Link href={`/spaces/${spaceId}/settings/roles`} className="shrink-0 text-[13px] font-semibold text-blue-700 hover:underline">
          Phân quyền đã chuyển sang Vai trò &amp; phân quyền →
        </Link>
      </div>
      <div className="flex items-center gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-[12px] font-semibold transition-colors ${
              tab === t.id ? "border-blue-500 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"
            }`}>
            {t.label}
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{t.count}</span>
          </button>
        ))}
      </div>

      {tab === "security" && <SecurityTab spaceId={spaceId} levels={security} members={members} onChange={() => router.refresh()} />}
      {tab === "automation" && <AutomationTab spaceId={spaceId} rules={automation} onChange={() => router.refresh()} />}
      {tab === "sla" && <SlaTab spaceId={spaceId} slas={sla} onChange={() => router.refresh()} />}
      {tab === "notifications" && <NotificationsTab spaceId={spaceId} rules={notifications} onChange={() => router.refresh()} />}
    </div>
  );
}

// ========== Security Tab ==========
function SecurityTab({ spaceId, levels, members, onChange }: { spaceId: string; levels: SecurityLevel[]; members: Member[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);

  async function handleCreate() {
    if (!name.trim()) return;
    try {
      await createSecurityLevel({ spaceId, name: name.trim(), description: description || undefined, userIds: selectedUsers });
      toast.success("Security level created");
      setName(""); setDescription(""); setSelectedUsers([]); setAdding(false);
      onChange();
    } catch { toast.error("Failed"); }
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-500">Control who can view work items with this security level applied.</p>
      <button onClick={() => setAdding(!adding)} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
        + Add level
      </button>
      {adding && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (e.g. Internal, Confidential)"
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px]" />
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description"
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[12px]" />
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Members</label>
            <div className="mt-1 flex flex-wrap gap-1">
              {members.map((m) => {
                const on = selectedUsers.includes(m.id);
                return (
                  <button key={m.id}
                    onClick={() => setSelectedUsers(on ? selectedUsers.filter((id) => id !== m.id) : [...selectedUsers, m.id])}
                    className={`inline-flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-[11px] ${on ? "bg-blue-100 border-blue-300 text-blue-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    <OptionAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-4 w-4 text-[7px]" />
                    {m.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">Save</button>
            <button onClick={() => setAdding(false)} className="rounded-md border px-3 py-1.5 text-[12px]">Cancel</button>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {levels.length === 0 ? <p className="text-[12px] text-slate-400 py-4 text-center">No security levels yet</p> : levels.map((l) => (
          <div key={l.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2">
            <div>
              <div className="text-[13px] font-semibold text-slate-800">{l.name}</div>
              {l.description && <div className="text-[11px] text-slate-500">{l.description}</div>}
              <div className="text-[11px] text-slate-400 mt-0.5">{l.members.length} members</div>
            </div>
            <button onClick={async () => { await deleteSecurityLevel(l.id); onChange(); }} className="text-[11px] text-red-500 hover:text-red-700">Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ========== Automation Tab ==========
function AutomationTab({ spaceId, rules, onChange }: { spaceId: string; rules: AutomationRule[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [trigger, setTrigger] = useState("status_changed");
  const [conditionsJson, setConditionsJson] = useState('[{"field":"status","op":"=","value":"DONE"}]');
  const [actionsJson, setActionsJson] = useState('[{"type":"add_label","params":{"label":"auto"}}]');

  async function handleCreate() {
    if (!name.trim()) return;
    try {
      const conditions = JSON.parse(conditionsJson);
      const actions = JSON.parse(actionsJson);
      await createAutomationRule({ spaceId, name: name.trim(), trigger, conditions, actions });
      toast.success("Rule created"); setAdding(false); setName(""); onChange();
    } catch { toast.error("Invalid JSON or failed"); }
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-500">Auto-run actions when trigger fires. Conditions evaluate AND-chain. Actions: set_status, set_priority, assign.</p>
      <button onClick={() => setAdding(!adding)} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">+ Add rule</button>
      {adding && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name"
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px]" />
          <CustomSelect size="sm" value={trigger} onChange={setTrigger} options={AUTOMATION_TRIGGER_OPTIONS} aria-label="Trigger" />
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Conditions (JSON)</label>
            <textarea value={conditionsJson} onChange={(e) => setConditionsJson(e.target.value)} rows={3}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[11px] font-mono" />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Actions (JSON)</label>
            <textarea value={actionsJson} onChange={(e) => setActionsJson(e.target.value)} rows={3}
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[11px] font-mono" />
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">Save</button>
            <button onClick={() => setAdding(false)} className="rounded-md border px-3 py-1.5 text-[12px]">Cancel</button>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {rules.length === 0 ? <p className="text-[12px] text-slate-400 py-4 text-center">No automation rules yet</p> : rules.map((r) => (
          <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2">
            <div>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${r.enabled ? "bg-green-500" : "bg-slate-300"}`} />
                <span className="text-[13px] font-semibold text-slate-800">{r.name}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{r.trigger}</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 font-mono truncate max-w-md">{r.conditions} → {r.actions}</div>
            </div>
            <button onClick={async () => { await deleteAutomationRule(r.id); onChange(); }} className="text-[11px] text-red-500 hover:text-red-700">Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ========== SLA Tab ==========
function SlaTab({ spaceId, slas, onChange }: { spaceId: string; slas: SlaDefinition[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [goalHours, setGoalHours] = useState("24");
  const [startStatus, setStartStatus] = useState("TODO");
  const [stopStatus, setStopStatus] = useState("DONE");

  async function handleCreate() {
    if (!name.trim()) return;
    try {
      await createSlaDefinition({
        spaceId, name: name.trim(),
        goalMinutes: parseInt(goalHours) * 60,
        startStatus, stopStatus,
      });
      toast.success("SLA created"); setAdding(false); setName(""); onChange();
    } catch { toast.error("Failed"); }
  }

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-500">Track response/resolution time. Tracking starts on start-status, stops on stop-status. Breaches mark red.</p>
      <button onClick={() => setAdding(!adding)} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">+ Add SLA</button>
      {adding && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="SLA name (e.g. Time to Resolution)"
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px]" />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 uppercase">Start status</label>
              <input value={startStatus} onChange={(e) => setStartStatus(e.target.value)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1.5 text-[12px]" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 uppercase">Stop status</label>
              <input value={stopStatus} onChange={(e) => setStopStatus(e.target.value)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1.5 text-[12px]" />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 uppercase">Goal (hours)</label>
              <input type="number" inputMode="decimal" value={goalHours} onChange={(e) => setGoalHours(e.target.value)} className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1.5 text-[12px]" />
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">Save</button>
            <button onClick={() => setAdding(false)} className="rounded-md border px-3 py-1.5 text-[12px]">Cancel</button>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {slas.length === 0 ? <p className="text-[12px] text-slate-400 py-4 text-center">No SLAs defined</p> : slas.map((s) => (
          <div key={s.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2">
            <div>
              <div className="text-[13px] font-semibold text-slate-800">{s.name}</div>
              <div className="text-[11px] text-slate-500">{s.startStatus} → {s.stopStatus} · goal {s.goalMinutes / 60}h</div>
            </div>
            <button onClick={async () => { await deleteSlaDefinition(s.id); onChange(); }} className="text-[11px] text-red-500 hover:text-red-700">Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ========== Notifications Tab ==========
function NotificationsTab({ spaceId, rules, onChange }: { spaceId: string; rules: NotificationRule[]; onChange: () => void }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [event, setEvent] = useState("item_created");
  const [recipients, setRecipients] = useState<string[]>(["assignee"]);

  async function handleCreate() {
    if (!name.trim()) return;
    try {
      await createNotificationRule({
        spaceId, name: name.trim(), event,
        recipients: recipients.map((r) => ({ type: r })),
        channels: ["in_app"],
      });
      toast.success("Rule created"); setAdding(false); setName(""); onChange();
    } catch { toast.error("Failed"); }
  }

  const RECIPIENT_TYPES = ["assignee", "reporter", "current_user"];

  return (
    <div className="space-y-3">
      <p className="text-[12px] text-slate-500">Notify users when events happen. Currently only in-app channel (email/slack TBD).</p>
      <button onClick={() => setAdding(!adding)} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">+ Add rule</button>
      {adding && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rule name"
            className="w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px]" />
          <CustomSelect size="sm" value={event} onChange={setEvent} options={NOTIFICATION_EVENT_OPTIONS} aria-label="Event" />
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Recipients</label>
            <div className="mt-1 flex flex-wrap gap-1">
              {RECIPIENT_TYPES.map((r) => {
                const on = recipients.includes(r);
                return (
                  <button key={r}
                    onClick={() => setRecipients(on ? recipients.filter((x) => x !== r) : [...recipients, r])}
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${on ? "bg-blue-100 border-blue-300 text-blue-700" : "bg-white border-slate-200 text-slate-600"}`}>
                    {r}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">Save</button>
            <button onClick={() => setAdding(false)} className="rounded-md border px-3 py-1.5 text-[12px]">Cancel</button>
          </div>
        </div>
      )}
      <div className="space-y-2">
        {rules.length === 0 ? <p className="text-[12px] text-slate-400 py-4 text-center">No notification rules</p> : rules.map((r) => (
          <div key={r.id} className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-2">
            <div>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${r.enabled ? "bg-green-500" : "bg-slate-300"}`} />
                <span className="text-[13px] font-semibold text-slate-800">{r.name}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{r.event}</span>
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5 font-mono truncate max-w-md">to: {r.recipients} · via: {r.channels}</div>
            </div>
            <button onClick={async () => { await deleteNotificationRule(r.id); onChange(); }} className="text-[11px] text-red-500 hover:text-red-700">Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}
