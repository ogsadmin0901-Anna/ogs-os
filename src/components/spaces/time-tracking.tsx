"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { logTime, deleteTimeLog } from "@/actions/time-logs";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/format-date";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface TimeLogEntry {
  id: string; hours: number; description: string | null; loggedAt: Date;
  user: { id: string; name: string };
}

export function TimeTracking({ workItemId, timeLogs, estimate }: { workItemId: string; timeLogs: TimeLogEntry[]; estimate: number | null }) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(false);
  const [hours, setHours] = useState("");
  const [desc, setDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const totalLogged = timeLogs.reduce((s, l) => s + l.hours, 0);
  const remaining = estimate ? Math.max(0, estimate - totalLogged) : null;
  const progress = estimate && estimate > 0 ? Math.min(100, Math.round((totalLogged / estimate) * 100)) : null;

  async function handleLog(e: React.FormEvent) {
    e.preventDefault();
    if (!hours || parseFloat(hours) <= 0) return;
    setSaving(true);
    try {
      await logTime({ workItemId, hours: parseFloat(hours), description: desc || undefined });
      toast.success("Time logged"); setHours(""); setDesc(""); setShowForm(false); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
    finally { setSaving(false); }
  }

  async function handleDelete(id: string) {
    try { await deleteTimeLog(id); toast.success("Deleted"); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-slate-800">Time Tracking</h3>
        {!showForm && (
          <button onClick={() => setShowForm(true)} className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 transition-colors">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
            Log Time
          </button>
        )}
      </div>

      {/* Summary mini-cards */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-center">
          <p className="text-[10px] font-medium text-blue-500 uppercase tracking-wide">Logged</p>
          <p className="text-[15px] font-bold text-blue-700">{totalLogged}h</p>
        </div>
        {estimate ? (
          <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-center">
            <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wide">Estimate</p>
            <p className="text-[15px] font-bold text-slate-700">{estimate}h</p>
          </div>
        ) : (
          <div className="rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-center">
            <p className="text-[10px] font-medium text-slate-400 uppercase tracking-wide">Estimate</p>
            <p className="text-[13px] font-medium text-slate-300">--</p>
          </div>
        )}
        <div className={`rounded-lg border px-3 py-2 text-center ${remaining !== null && remaining === 0 ? "bg-green-50 border-green-100" : "bg-amber-50 border-amber-100"}`}>
          <p className={`text-[10px] font-medium uppercase tracking-wide ${remaining !== null && remaining === 0 ? "text-green-500" : "text-amber-500"}`}>Remaining</p>
          <p className={`text-[15px] font-bold ${remaining !== null && remaining === 0 ? "text-green-700" : "text-amber-700"}`}>{remaining !== null ? `${remaining}h` : "--"}</p>
        </div>
      </div>

      {/* Progress bar */}
      {progress !== null && (
        <div className="relative h-3 rounded-full bg-slate-200 overflow-hidden">
          <div className={`h-full w-full rounded-full transition-transform duration-500 ${progress > 100 ? "bg-red-500" : progress > 80 ? "bg-amber-500" : "bg-blue-500"}`} style={{ transform: `scaleX(${Math.min(progress, 100) / 100})`, transformOrigin: "left" }} />
          <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold text-white mix-blend-difference">{progress}%</span>
        </div>
      )}

      {/* Log form */}
      {showForm && (
        <form onSubmit={handleLog} className="rounded-lg border border-blue-200 bg-blue-50/30 p-3 space-y-2.5">
          <div className="flex gap-2 items-center">
            <Input type="number" inputMode="decimal" step="0.25" min="0.25" placeholder="Hours" value={hours} onChange={(e) => setHours(e.target.value)} required className="h-8 w-20 text-[12px] font-semibold" />
            <Input placeholder="What did you work on?" value={desc} onChange={(e) => setDesc(e.target.value)} className="h-8 flex-1 text-[12px]" />
            <button type="submit" disabled={saving} className="rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-50 shrink-0">{saving ? "..." : "Log"}</button>
          </div>
          <button type="button" onClick={() => setShowForm(false)} className="text-[11px] text-slate-400 hover:text-slate-600 transition-colors">Cancel</button>
        </form>
      )}

      {/* Entries */}
      {timeLogs.length === 0 && !showForm && (
        <div className="flex flex-col items-center justify-center py-4 text-slate-300">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>
          <span className="text-[11px] mt-1.5">No time logged yet</span>
        </div>
      )}
      <div className="space-y-1.5">
        {timeLogs.map((log) => (
          <div key={log.id} className="group flex items-center gap-3 rounded-md border-l-[3px] border-l-blue-400 bg-slate-50/60 px-3 py-2 text-[12px]">
            <span className="text-[14px] font-extrabold text-blue-600 w-10 shrink-0">{log.hours}h</span>
            <span className="flex-1 text-slate-600 truncate">{log.description ?? "—"}</span>
            <UserCardTrigger userId={log.user.id} name={log.user.name} className="shrink-0">
              <span className="text-[10px] text-slate-400 hover:underline">{log.user.name}</span>
            </UserCardTrigger>
            <span className="text-[10px] text-slate-400 shrink-0">{formatDate(log.loggedAt)}</span>
            <button onClick={() => handleDelete(log.id)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-500 transition-all duration-150">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
