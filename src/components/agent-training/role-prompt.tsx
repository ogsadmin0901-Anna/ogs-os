"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentRoleName } from "@/lib/agent/memory-model";
import { ROLE_LABEL } from "@/lib/agent-training/types";
import { parseMarkdown, reportTimeLabel, type RoleInstanceView, type RoleProfileView } from "@/lib/agent-training/role-view";
import { promptVersionLabel, type RolePromptState } from "@/lib/agent/role-prompt-model";
import { getRolePromptState, revertRolePromptToFile } from "@/actions/agent-role-prompts";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { effortLabel, modelLabel, runConfigText } from "@/lib/agent/model-label";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MarkdownBlocks } from "./role-markdown";
import { RoleSection, StaleBadge } from "./role-ui";
import { FOCUS } from "./training-ui";
import { RolePromptEditor } from "./role-prompt-editor";
import { RolePromptHistory } from "./role-prompt-history";

// "Khung vai trò" của 1 vai: bản ĐANG DÙNG — bản người sửa trên OS (agent_role_prompt, lượt chạy kế tiếp dùng ngay), hoặc file gốc
// prompts/<vai>.md bộ chạy báo lên (bản báo mới nhất). Sửa (soạn + xem trước + ghi chú = bản mới), Lịch sử (xem / khôi phục), Về bản gốc.
// Nhiều bản chạy → liệt kê từng bản (model, mức suy nghĩ, trần lượt, phiên bản, lúc báo). Khung dài → thu gọn, bấm "Xem toàn bộ".

/** Khung vai trò dài hơn chừng này dòng → thu gọn lúc đầu. */
const COLLAPSE_LINES = 45;

interface RolePromptProps {
  role: AgentRoleName;
  profile: RoleProfileView | null;
  instances: RoleInstanceView[];
}

type Mode = "view" | "edit" | "history";

const LINK_BUTTON = cn("rounded text-[12px] font-medium text-blue-700 hover:underline disabled:opacity-50", FOCUS);

export function RolePrompt({ role, profile, instances }: RolePromptProps) {
  const [state, setState] = useState<RolePromptState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("view");
  const [reverting, setReverting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await getRolePromptState(role));
      setLoadError(null);
    } catch (err) {
      setLoadError(actionErrorMessage(err, "Không tải được bản đang dùng"));
    }
  }, [role]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = state?.active ?? null;
  const shown = active?.contentMd ?? profile?.promptMd ?? null;
  const canEdit = state?.canEdit === true;
  const versionNumbers = useMemo(() => new Map((state?.versions ?? []).map((v) => [v.id, v.number])), [state]);
  const promptLabel = (v: string | null) => promptVersionLabel(v, versionNumbers);

  async function revert() {
    setBusy(true);
    setActionError(null);
    try {
      await revertRolePromptToFile(role);
      setReverting(false);
      await load();
    } catch (err) {
      setReverting(false);
      setActionError(actionErrorMessage(err, "Không về được bản gốc, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  const actions = (
    <span className="flex flex-wrap items-center gap-3">
      {state && !state.editableRole && <span className="text-slate-500">Vai này sửa ở bộ chạy</span>}
      {canEdit && mode !== "edit" && (shown !== null || active) && (
        <button type="button" onClick={() => setMode("edit")} className={LINK_BUTTON}>
          Sửa
        </button>
      )}
      {state && mode !== "edit" && (
        <button type="button" onClick={() => setMode(mode === "history" ? "view" : "history")} aria-pressed={mode === "history"} className={LINK_BUTTON}>
          {mode === "history" ? "Ẩn lịch sử" : `Lịch sử (${state.versions.length})`}
        </button>
      )}
      {canEdit && active && mode !== "edit" && (
        <button type="button" onClick={() => setReverting(true)} className={LINK_BUTTON}>
          Về bản gốc
        </button>
      )}
    </span>
  );

  return (
    <RoleSection title="Khung vai trò" action={actions}>
      <div className="space-y-3">
        <InUse role={role} state={state} profile={profile} loadError={loadError} />
        {actionError && (
          <p role="alert" className="text-[13px] text-red-600">
            {actionError}
          </p>
        )}
        {mode === "edit" && shown !== null ? (
          <RolePromptEditor
            role={role}
            initial={shown}
            onCancel={() => setMode("view")}
            onSaved={() => {
              setMode("view");
              void load();
            }}
          />
        ) : (
          <>
            {mode === "history" && state && <RolePromptHistory versions={state.versions} canEdit={canEdit} onRestored={() => void load()} />}
            <Instances instances={instances} promptLabel={promptLabel} />
            {shown !== null ? (
              <PromptText key={active?.id ?? profile?.id} promptMd={shown} />
            ) : (
              <p className="text-[13px] text-slate-600">
                Agent {ROLE_LABEL[role]} chưa chạy lần nào nên chưa có khung vai trò. Khi agent bật lên, những gì nó được dặn sẽ hiện ở đây.
              </p>
            )}
          </>
        )}
      </div>
      <ConfirmDialog
        open={reverting}
        title="Về bản gốc?"
        description={`Agent ${ROLE_LABEL[role]} sẽ dùng lại file gốc prompts/${role}.md trong repo từ lượt chạy kế tiếp. Các bản đã sửa vẫn còn trong lịch sử.`}
        confirmLabel="Về bản gốc"
        cancelLabel="Huỷ"
        busy={busy}
        busyLabel="Đang chuyển…"
        onConfirm={() => void revert()}
        onCancel={() => setReverting(false)}
      />
    </RoleSection>
  );
}

/** Dòng "đang dùng bản nào": bản sửa trên OS (#n, ai, lúc nào) hoặc file gốc trong repo. */
function InUse({
  role,
  state,
  profile,
  loadError,
}: {
  role: AgentRoleName;
  state: RolePromptState | null;
  profile: RoleProfileView | null;
  loadError: string | null;
}) {
  if (loadError) return <p className="text-[12px] text-amber-700">{loadError}</p>;
  if (!state) return <p className="text-[12px] text-slate-400">Đang xem agent dùng bản nào…</p>;
  const active = state.active;
  if (!state.editableRole) {
    return (
      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
        Vai này sửa ở bộ chạy (repo arena-agent) — bộ chạy tự dựng khung vai trò, sửa trên OS không có tác dụng.
        {profile ? " Nội dung dưới đây là bản agent báo lên." : ""}
      </p>
    );
  }
  if (active) {
    return (
      <p className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[12px] text-emerald-900">
        Đang dùng <b className="font-semibold">bản #{active.number} sửa trên OS</b> — {active.createdBy}, lúc{" "}
        <span className="tabular-nums">{reportTimeLabel(active.createdAt)}</span>
        {active.note && <> · “{active.note}”</>}
      </p>
    );
  }
  return (
    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
      Đang dùng <b className="font-semibold text-slate-800">file gốc</b> trong repo arena-agent (
      <span className="font-mono text-[11px]">prompts/{role}.md</span>){profile ? " — nội dung dưới đây là bản agent báo lên." : "."}
    </p>
  );
}

function versionText(i: RoleInstanceView): string {
  return i.runnerVersion ? `phiên bản ${i.runnerVersion}` : "không rõ phiên bản";
}

function Instances({ instances, promptLabel }: { instances: RoleInstanceView[]; promptLabel: (v: string | null) => string }) {
  const [latest] = instances;
  if (!latest) return null;
  if (instances.length === 1) {
    return (
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-slate-500">
        Bản <span className="font-mono text-[11px] font-medium text-slate-700">{latest.agentName}</span> ·{" "}
        <span className="font-medium tabular-nums text-slate-700" title={`Model: ${latest.model}`}>
          {runConfigText(latest)}
        </span>{" "}
        · {versionText(latest)} · <span className="font-medium text-slate-700">{promptLabel(latest.promptVersion)}</span> · báo lúc{" "}
        <span className="tabular-nums">{reportTimeLabel(latest.reportedAt)}</span>
        {latest.freshness === "stale" && <StaleBadge />}
      </p>
    );
  }
  const differs = instances.filter((i) => i.samePromptAsLatest === false);
  return (
    <div className="space-y-2">
      {differs.length > 0 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          Các bản đang chạy dùng khung vai trò khác nhau. Dưới đây là của bản mới báo nhất (
          <span className="font-mono text-[11px]">{latest.agentName}</span>); bản{" "}
          {differs.map((d, i) => (
            <span key={d.id}>
              {i > 0 && ", "}
              <span className="font-mono text-[11px]">{d.agentName}</span>
            </span>
          ))}{" "}
          đang dùng bản khác — thường là chưa cập nhật.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead>
            <tr className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <th scope="col" className="py-1 pr-3 font-semibold">
                Bản chạy
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Model
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Mức suy nghĩ
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Trần lượt
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Phiên bản
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Bản đang dùng
              </th>
              <th scope="col" className="py-1 pr-3 font-semibold">
                Báo lúc
              </th>
              <th scope="col" className="py-1 font-semibold">
                Khung vai trò
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-slate-600">
            {instances.map((i, idx) => (
              <tr key={i.id}>
                <td className="py-1.5 pr-3">
                  <span className="whitespace-nowrap font-mono text-[11px] font-medium text-slate-800">{i.agentName}</span>
                  {i.botName && <span className="ml-1.5 text-slate-500">{i.botName}</span>}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3 font-medium text-slate-700" title={i.model}>
                  {modelLabel(i.model)}
                </td>
                <td className="whitespace-nowrap py-1.5 pr-3" title={i.effort ?? "mặc định"}>
                  {effortLabel(i.effort)}
                </td>
                <td className="py-1.5 pr-3 tabular-nums">{i.maxTurns ?? "—"}</td>
                <td className="py-1.5 pr-3 font-mono text-[11px]">{i.runnerVersion ?? "—"}</td>
                <td className="whitespace-nowrap py-1.5 pr-3">{promptLabel(i.promptVersion)}</td>
                <td className="py-1.5 pr-3">
                  <span className="inline-flex flex-wrap items-center gap-1.5 whitespace-nowrap tabular-nums">
                    {reportTimeLabel(i.reportedAt)}
                    {i.freshness === "stale" && <StaleBadge />}
                  </span>
                </td>
                <td className="py-1.5">
                  {idx === 0 ? (
                    <span className="font-medium text-slate-700">Đang hiện</span>
                  ) : i.samePromptAsLatest ? (
                    "Giống"
                  ) : (
                    <span className="font-medium text-amber-800">Khác</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PromptText({ promptMd }: { promptMd: string }) {
  const blocks = useMemo(() => parseMarkdown(promptMd), [promptMd]);
  const long = promptMd.split("\n").length > COLLAPSE_LINES;
  const [expanded, setExpanded] = useState(false);
  const collapsed = long && !expanded;
  return (
    <div>
      <div className={cn("relative", collapsed && "max-h-[540px] overflow-hidden")}>
        <MarkdownBlocks blocks={blocks} />
        {collapsed && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-white to-transparent" />}
      </div>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className={cn("mt-2 rounded text-[13px] font-medium text-blue-700 hover:underline", FOCUS)}
        >
          {expanded ? "Thu gọn" : "Xem toàn bộ"}
        </button>
      )}
    </div>
  );
}
