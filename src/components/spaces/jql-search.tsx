"use client";

import { useState, useEffect } from "react";
import { toast } from "sonner";
import { runJqlSearch, createSavedQuery, getSavedQueries, deleteSavedQuery } from "@/actions/enterprise";
import { actionErrorMessage } from "@/lib/action-error";
import { INTAKE_BADGE, type WorkItemIntake } from "@/lib/intake";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { useTranslations } from "next-intl";

interface SearchResult {
  id: string;
  title: string;
  taskCode?: string | null;
  status: string;
  priority: string;
  taskNumber: number | null;
  workItemType: { name: string; icon: string; color: string } | null;
  assignee: { name: string } | null;
  /** runJqlSearch dùng `include` → có sẵn cột assigneeId (mở thẻ hồ sơ người phụ trách). */
  assigneeId?: string | null;
  /** Discovery: khác ACCEPTED = chưa vào Backlog (Cần quyết định / Tiếp theo / Để sau / Không làm; thiếu → ACCEPTED). */
  intake?: WorkItemIntake;
  /** Cờ rủi ro + mô tả (EXC-1786) — runJqlSearch dùng include nên có sẵn. */
  atRisk?: boolean;
  riskNote?: string | null;
}

interface SavedQuery { id: string; name: string; query: string; shared: boolean }

// i18n-ignore — cú pháp JQL (tên trường, toán tử, ví dụ truy vấn) giữ nguyên ở 2 ngôn ngữ; phần giải thích lấy từ bộ chữ (OGS-130).
const JQL_PLACEHOLDER = 'status = "DONE" AND assignee = me AND priority >= HIGH';
// i18n-ignore — như trên
const JQL_HELP = {
  fields: "status, priority, assignee, reporter, type, points, estimate, title, intake",
  operators: "= != > < >= <= ~ IN",
  examples: ["status = DONE AND priority >= HIGH", "title ~ login AND type = Bug", "points IN 3,5,8"],
  intake: "intake = PROPOSED · intake IN (NEXT, LATER)",
};

export function JqlSearch({ spaceId }: { spaceId: string; spaceKey: string }) {
  const t = useTranslations("components.spaces.jqlSearch");
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntakeLozenge = useTranslations("common.intake.lozenge");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [saved, setSaved] = useState<SavedQuery[]>([]);
  const [running, setRunning] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [showSave, setShowSave] = useState(false);

  useEffect(() => {
    getSavedQueries(spaceId).then((qs) => setSaved(qs as SavedQuery[]));
  }, [spaceId]);

  async function handleRun(q?: string) {
    const jql = q ?? query;
    if (!jql.trim()) return;
    setRunning(true);
    try {
      const r = await runJqlSearch(jql, spaceId);
      setResults(r as unknown as SearchResult[]);
    } catch (err) { toast.error(actionErrorMessage(err, t("failed"))); }
    finally { setRunning(false); }
  }

  async function handleSave() {
    if (!saveName.trim() || !query.trim()) return;
    try {
      await createSavedQuery({ name: saveName.trim(), query, spaceId, shared: false });
      toast.success(t("saved"));
      setSaveName(""); setShowSave(false);
      const qs = await getSavedQueries(spaceId);
      setSaved(qs as SavedQuery[]);
    } catch { toast.error(t("failed")); }
  }

  async function handleDelete(id: string) {
    await deleteSavedQuery(id);
    setSaved(saved.filter((s) => s.id !== id));
  }

  return (
    <div className="space-y-3">
      {/* Search bar */}
      <div className="flex items-center gap-2">
        <div className="flex-1 relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleRun(); }}
            placeholder={JQL_PLACEHOLDER}
            className="w-full rounded-md border border-slate-200 py-2 pl-8 pr-3 text-[12px] font-mono focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
        <button onClick={() => handleRun()} disabled={running} className="rounded-md bg-blue-600 px-4 py-2 text-[12px] font-semibold text-white disabled:opacity-50">
          {running ? "..." : t("search")}
        </button>
        <button onClick={() => setShowSave(!showSave)} className="rounded-md border border-slate-200 px-3 py-2 text-[12px] text-slate-600 hover:bg-slate-50">
          {t("save")}
        </button>
      </div>

      {showSave && (
        <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
          <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder={t("filterName")}
            className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 text-[13px]" />
          <button onClick={handleSave} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white">{t("save")}</button>
          <button onClick={() => setShowSave(false)} className="text-[12px] text-slate-500">{t("cancel")}</button>
        </div>
      )}

      {/* Saved queries */}
      {saved.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-slate-400 uppercase">{t("savedB")}</span>
          {saved.map((s) => (
            <div key={s.id} className="flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5">
              <button onClick={() => { setQuery(s.query); handleRun(s.query); }}
                className="text-[11px] font-medium text-slate-700 hover:text-blue-600">{s.name}</button>
              <button onClick={() => handleDelete(s.id)} className="text-[10px] text-slate-400 hover:text-red-500">×</button>
            </div>
          ))}
        </div>
      )}

      {/* Results */}
      {results !== null && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          {results.length === 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-slate-400">{t("noItemsMatchThisQuery")}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              <div className="flex items-center justify-between px-4 py-2 bg-slate-50/80 text-[11px] font-semibold text-slate-500 uppercase tracking-wide">
                <span>{t("results", { count: results.length })}</span>
                <span>JQL: <code className="font-mono text-slate-600">{query}</code></span>
              </div>
              {results.map((r) => (
                // Tên người phụ trách là nút riêng (thẻ hồ sơ) cạnh link — không lồng trong <a>.
                <div key={r.id} className="flex items-center gap-2 px-4 hover:bg-slate-50 transition-colors">
                  <a href={`/spaces/${spaceId}/work-items/${r.id}`}
                    className="flex min-w-0 flex-1 items-center gap-2 py-2">
                    {r.workItemType && (
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded text-[11px]"
                        style={{ backgroundColor: r.workItemType.color + "20", color: r.workItemType.color }}>
                        {r.workItemType.icon}
                      </span>
                    )}
                    {r.taskCode && <span className="font-mono text-[10px] text-slate-400">{r.taskCode}</span>}
                    <RiskFlagBadge item={r} />
                    <span className="min-w-0 flex-1 text-[13px] text-slate-700 truncate">{r.title}</span>
                    {r.intake && r.intake !== "ACCEPTED" && (
                      <span title={tlIntakeHint(r.intake)} className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${INTAKE_BADGE[r.intake]}`}>
                        {tlIntakeLozenge(r.intake)}
                      </span>
                    )}
                    <span className="rounded-full border px-1.5 py-0.5 text-[9px] font-semibold bg-slate-100 text-slate-600">{r.status}</span>
                  </a>
                  {r.assignee && (
                    <UserCardTrigger userId={r.assigneeId} name={r.assignee.name} className="shrink-0 text-[11px] text-slate-500 hover:underline">
                      {r.assignee.name}
                    </UserCardTrigger>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Help */}
      <details className="text-[11px] text-slate-500">
        <summary className="cursor-pointer hover:text-slate-700">{t("jQLSyntaxHelp")}</summary>
        <div className="mt-2 space-y-1 font-mono">
          <div>• {t("help.fields")}: {JQL_HELP.fields}</div>
          <div>• {t("help.operators")}: {JQL_HELP.operators}</div>
          <div>• {t("help.join")}</div>
          <div>• {t("help.examples")}</div>
          {JQL_HELP.examples.map((ex) => <div key={ex} className="pl-4">{ex}</div>)}
          <div className="pl-4">{JQL_HELP.intake} {t("help.intakeNote")}</div>
        </div>
      </details>
    </div>
  );
}
