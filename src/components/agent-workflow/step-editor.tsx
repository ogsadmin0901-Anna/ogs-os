"use client";

import { useId, useState } from "react";
import { SidePanel } from "@/components/side-panel";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { saveWorkflow } from "@/actions/agent-workflow";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  ANY_BOT_DOER,
  CHECK_ROLES,
  CHECK_ROLE_LABEL,
  INSTRUCTIONS_MAX,
  ITEM_MANAGER_DOER,
  MODE_LABEL,
  STEP_META,
  STEP_MODES,
  STEP_TITLE_MAX,
  WORKFLOW_NOTE_MAX,
  insertStep,
  isAfterMerge,
  isBuiltinKey,
  isPersonStep,
  moveStep,
  newCustomStepId,
  removeStep,
  replaceStep,
  stepRoleOf,
  stepTitleOf,
  type CheckRole,
  type CustomKind,
  type StepMode,
  type WorkflowStepEntry,
  type WorkflowStepKey,
  type WorkflowSteps,
} from "@/lib/agent/workflow-model";
import type { WorkflowBoardView } from "@/lib/agent/workflow-view";
import { FIELD, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA } from "@/components/agent-training/training-ui";

// Panel sửa 1 bước: bật / tắt (UI/UX, Tester: Để agent chọn · Luôn chạy · Luôn bỏ), hướng dẫn bước (≤ 4000 ký tự), ghi chú, Lưu. Tắt bước
// "Người duyệt code" phải xác nhận qua hộp cảnh báo (agent tự gộp code không ai duyệt). Không sửa được (bot) → chỉ xem.
// Cờ WORKFLOW_FLEX_UI bật (board.flexUi) — docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 2: thêm bước tự thêm
// (tên, ai làm: agent kiểm / người, hướng dẫn), "← Lùi" / "Tiến →" trong khúc, Xoá bước tự thêm, ô "Ai làm" của bước dựng sẵn
// (Soát code / Kiểm giao diện / Kiểm thử: bot; Người duyệt code: người). Người làm bước NGƯỜI chỉ Admin đổi (owner Q2).

const MODE_HINT: Record<StepMode, string> = {
  po: "Agent PO / Dev chọn từng việc như hiện nay; người vẫn chọn được trên từng việc.",
  on: "Việc theo quy trình này luôn qua bước này (trừ việc người đã chọn Bỏ qua).",
  off: "Việc theo quy trình này luôn bỏ bước này (trừ việc người đã chọn Chạy).",
};

/** Hậu quả khi tắt từng bước — chữ thường, không thuật ngữ. */
const OFF_EFFECT: Record<WorkflowStepKey, string> = {
  spec: "Việc giao thẳng cho Agent Dev, Dev code luôn không qua vòng hỏi PO (vẫn hỏi PO khi bị chặn thật).",
  code: "Agent Dev không nhận việc theo quy trình này — người làm. Các bước sau không áp dụng.",
  review: "Bỏ soát code, đi thẳng tới bước bật kế tiếp.",
  uiux: "Bỏ kiểm giao diện, đi thẳng tới bước bật kế tiếp.",
  tester: "Bỏ kiểm thử, đi thẳng tới bước bật kế tiếp.",
  approve: "Kiểm xong là agent tự gộp code vào nhánh dev, không ai duyệt.",
  merge: "Duyệt xong là việc Xong, PR để mở — người tự gộp PR.",
};

const APPROVE_OFF_WARNING =
  "Agent sẽ tự gộp code vào nhánh dev mà không ai duyệt.\nBước kiểm cuối đạt là code vào nhánh dev ngay — chỉ tắt khi chắc chắn các bước kiểm đủ tin cậy.";

const ADMIN_ONLY = "Chỉ Admin đổi được";
const ANY = "";

/** Panel đang mở: sửa 1 bước, hoặc thêm bước mới ngay sau bước thứ `after`. */
export type EditorTarget = { mode: "edit"; id: string } | { mode: "add"; after: number };

interface StepEditorProps {
  board: WorkflowBoardView;
  target: EditorTarget | null;
  onClose: () => void;
  onSaved: () => void;
}

export function StepEditor({ board, target, onClose, onSaved }: StepEditorProps) {
  const step = target?.mode === "edit" ? board.steps.list.find((e) => e.id === target.id) : undefined;
  const title = target?.mode === "add" ? `Thêm bước · ${board.workflow.name}` : step ? `${stepTitleOf(step)} · ${board.workflow.name}` : "Bước";
  const key = target ? `${target.mode}:${target.mode === "edit" ? target.id : target.after}:${board.updatedAt}` : "none";
  return (
    <SidePanel open={target !== null && (target.mode === "add" || step !== undefined)} onClose={onClose} title={title} width="w-full sm:w-[560px]">
      {target && (target.mode === "add" || step) && <EditorBody key={key} board={board} target={target} onClose={onClose} onSaved={onSaved} />}
    </SidePanel>
  );
}

/** Bước mới (chưa lưu) — mặc định: bước người, người phụ trách việc làm; sau Gộp code chỉ bước người. */
function draftStep(steps: WorkflowSteps, afterMerge: boolean): WorkflowStepEntry {
  return { id: newCustomStepId(steps), kind: afterMerge ? "human" : "agent", title: "", enabled: true, instructions: "", doer: afterMerge ? { personId: null } : { role: "review", botId: null } };
}

function EditorBody({ board, target, onClose, onSaved }: { board: WorkflowBoardView; target: EditorTarget; onClose: () => void; onSaved: () => void }) {
  const adding = target.mode === "add";
  const insertAt = adding ? target.after + 1 : -1;
  const afterMerge = adding ? isAfterMerge(board.steps, insertAt) : false;
  const original = target.mode === "edit" ? (board.steps.list.find((e) => e.id === target.id) as WorkflowStepEntry) : draftStep(board.steps, afterMerge);
  const builtinKey = original.kind === undefined && isBuiltinKey(original.id) ? original.id : null;
  const hasMode = builtinKey === "uiux" || builtinKey === "tester";
  const [draft, setDraft] = useState<WorkflowStepEntry>(original);
  const [order, setOrder] = useState<WorkflowSteps>(board.steps);
  const [removing, setRemoving] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ids = { switch: useId(), text: useId(), note: useId(), error: useId(), title: useId(), kind: useId(), role: useId(), who: useId() };
  const readOnly = !board.canEdit;
  const flex = board.flexUi;
  const mode: StepMode = draft.mode ?? (draft.enabled ? "po" : "off");
  const live = board.live[original.id]?.count ?? 0;

  /** Bản cả quy trình sẽ lưu. */
  function nextSteps(): WorkflowSteps {
    const entry: WorkflowStepEntry = { ...draft, instructions: draft.instructions.trim(), ...(draft.title !== undefined ? { title: draft.title.trim() } : {}) };
    if (adding) return insertStep(board.steps, insertAt, entry);
    if (removing) return removeStep(order, original.id);
    return replaceStep(order, original.id, entry);
  }

  const moved = order.list.map((e) => e.id).join("|") !== board.steps.list.map((e) => e.id).join("|");
  const changed = adding || removing || moved || JSON.stringify({ ...draft, instructions: draft.instructions.trim() }) !== JSON.stringify(original);
  const tooLong = draft.instructions.trim().length > INSTRUCTIONS_MAX;
  const missingTitle = draft.kind !== undefined && !(draft.title ?? "").trim();

  async function save() {
    setConfirming(false);
    setBusy(true);
    setError(null);
    try {
      await saveWorkflow({ workflowId: board.workflow.id, steps: nextSteps(), note: note.trim() || null, expectedUpdatedAt: board.updatedAt });
      onSaved();
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  function submit() {
    // Tắt bước người duyệt → hỏi lại với cảnh báo rõ hậu quả.
    if (builtinKey === "approve" && original.enabled && !draft.enabled) setConfirming(true);
    else void save();
  }

  const setEnabled = (on: boolean) => setDraft((d) => ({ ...d, enabled: on }));
  const setMode = (m: StepMode) => setDraft((d) => ({ ...d, mode: m, enabled: m !== "off" }));
  const index = order.list.findIndex((e) => e.id === original.id);
  const mergeIndex = order.list.findIndex((e) => e.kind === undefined && e.id === "merge");
  // Lùi / Tiến: bước khúc Kiểm & duyệt + bước người sau gộp; Viết yêu cầu / Code / Gộp code đứng yên.
  const movable = flex && !adding && !readOnly && !(builtinKey === "spec" || builtinKey === "code" || builtinKey === "merge");

  return (
    <div className="space-y-5 px-5 pb-4 text-[13px] text-slate-700">
      {builtinKey && (
        <p className="text-slate-600">
          <span className="font-medium text-slate-800">{STEP_META[builtinKey].doer}</span> — {STEP_META[builtinKey].hint}
        </p>
      )}

      {draft.kind !== undefined && (
        <section className="space-y-2">
          <label htmlFor={ids.title} className="block text-[12px] font-semibold uppercase tracking-wider text-slate-500">
            Tên bước
          </label>
          <input
            id={ids.title}
            value={draft.title ?? ""}
            onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
            maxLength={STEP_TITLE_MAX}
            readOnly={readOnly}
            disabled={busy}
            placeholder="Ví dụ: Người test tay"
            className={FIELD}
          />
        </section>
      )}

      {flex && (draft.kind !== undefined || stepRoleOf(draft) || isPersonStep(draft)) && (
        <DoerSection board={board} draft={draft} setDraft={setDraft} afterMerge={afterMerge || index > mergeIndex} isNew={adding} readOnly={readOnly || busy} ids={ids} />
      )}

      <section className="space-y-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">Bật / tắt</h3>
        {hasMode ? (
          <div role="radiogroup" aria-label="Chạy bước này" className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
            {STEP_MODES.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                disabled={readOnly || busy}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed",
                  FOCUS,
                  mode === m ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <Switch checked={draft.enabled} onChange={setEnabled} disabled={readOnly || busy} aria-labelledby={ids.switch} />
            <span id={ids.switch} className="font-medium text-slate-800">
              {draft.enabled ? "Bước này đang bật" : "Bước này đã tắt"}
            </span>
          </div>
        )}
        <p className="text-[12px] text-slate-500">
          {hasMode ? MODE_HINT[mode] : draft.enabled ? "Việc theo quy trình này đi qua bước này." : builtinKey ? OFF_EFFECT[builtinKey] : "Bỏ qua bước này, đi thẳng tới bước bật kế tiếp."}
        </p>
        {hasMode && mode === "off" && builtinKey && <p className="text-[12px] text-slate-500">{OFF_EFFECT[builtinKey]}</p>}
        {builtinKey === "approve" && !draft.enabled && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
            Agent sẽ tự gộp code vào nhánh dev mà không ai duyệt.
          </p>
        )}
        {draft.kind !== undefined && live > 0 && (!draft.enabled || removing) && (
          <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-900">
            Còn {live} việc đang ở bước này — lưu sẽ đẩy các việc sang bước kế.
          </p>
        )}
      </section>

      {movable ? (
        <section className="flex flex-wrap items-center gap-2">
          <h3 className="w-full text-[12px] font-semibold uppercase tracking-wider text-slate-500">Vị trí</h3>
          <button type="button" className={SECONDARY_BUTTON} disabled={busy || moveStep(order, original.id, -1) === order} onClick={() => setOrder((o) => moveStep(o, original.id, -1))}>
            ← Lùi
          </button>
          <button type="button" className={SECONDARY_BUTTON} disabled={busy || moveStep(order, original.id, 1) === order} onClick={() => setOrder((o) => moveStep(o, original.id, 1))}>
            Tiến →
          </button>
          <span className="text-[12px] text-slate-500">Bước {index + 1} / {order.list.length}</span>
          {original.kind !== undefined && (
            <button type="button" className={cn(SECONDARY_BUTTON, "ml-auto text-red-700")} disabled={busy} aria-pressed={removing} onClick={() => setRemoving((r) => !r)}>
              {removing ? "Giữ bước này" : "Xoá bước"}
            </button>
          )}
        </section>
      ) : null}

      <section className="space-y-2">
        <label htmlFor={ids.text} className="block text-[12px] font-semibold uppercase tracking-wider text-slate-500">
          Hướng dẫn cho bước này
        </label>
        <p className="text-[12px] text-slate-500">
          {isPersonStep(draft) && draft.kind === "human"
            ? "Hiện trên việc cho người làm bước đọc (2 dòng đầu gửi kèm thông báo). Để trống = không dặn thêm."
            : `Dặn agent làm bước này thế nào với việc theo quy trình “${board.workflow.name}”. Agent đọc như luật của chủ, sau file vai trò. Để trống = không dặn thêm.`}
        </p>
        <textarea
          id={ids.text}
          value={draft.instructions}
          onChange={(e) => setDraft((d) => ({ ...d, instructions: e.target.value }))}
          readOnly={readOnly}
          disabled={busy}
          rows={8}
          placeholder={readOnly ? "Không có hướng dẫn" : "Ví dụ: Bug chỉ cần sửa đúng chỗ lỗi, không đổi giao diện khác."}
          aria-invalid={tooLong}
          className={cn(TEXTAREA, "resize-y font-mono text-[12px]")}
        />
        <p className={cn("text-right text-[11px] tabular-nums", tooLong ? "font-semibold text-red-600" : "text-slate-500")}>
          {draft.instructions.trim().length.toLocaleString("vi-VN")} / {INSTRUCTIONS_MAX.toLocaleString("vi-VN")} ký tự
        </p>
      </section>

      {!readOnly && (
        <section className="space-y-2">
          <label htmlFor={ids.note} className="block text-[12px] font-semibold uppercase tracking-wider text-slate-500">
            Ghi chú lần sửa <span className="font-normal normal-case tracking-normal text-slate-400">(không bắt buộc)</span>
          </label>
          <input
            id={ids.note}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={WORKFLOW_NOTE_MAX}
            disabled={busy}
            placeholder="Vì sao sửa — hiện trong lịch sử"
            className={FIELD}
          />
        </section>
      )}

      {error && (
        <p id={ids.error} role="alert" className="text-[13px] text-red-600">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON} disabled={busy}>
          {readOnly ? "Đóng" : "Huỷ"}
        </button>
        {!readOnly && (
          <button type="button" onClick={submit} className={PRIMARY_BUTTON} disabled={busy || !changed || tooLong || missingTitle}>
            {busy ? "Đang lưu…" : adding ? "Thêm bước" : "Lưu"}
          </button>
        )}
      </div>
      {readOnly && <p className="text-[12px] text-slate-500">Tài khoản agent không sửa được quy trình.</p>}

      <ConfirmDialog
        open={confirming}
        title="Tắt bước người duyệt code?"
        description={APPROVE_OFF_WARNING}
        confirmLabel="Tắt, cho agent tự gộp"
        cancelLabel="Giữ người duyệt"
        variant="danger"
        busy={busy}
        busyLabel="Đang lưu…"
        onConfirm={() => void save()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

interface DoerSectionProps {
  board: WorkflowBoardView;
  draft: WorkflowStepEntry;
  setDraft: (fn: (d: WorkflowStepEntry) => WorkflowStepEntry) => void;
  /** Bước nằm sau Gộp code — chỉ bước người. */
  afterMerge: boolean;
  /** Bước đang thêm (chưa lưu) — mới chọn được loại bước. */
  isNew: boolean;
  readOnly: boolean;
  ids: Record<"kind" | "role" | "who", string>;
}

/** Ô "Ai làm": bước tự thêm chọn agent kiểm / người; bước agent chọn kiểu + bot; bước người chọn người (chỉ Admin đổi được). */
function DoerSection({ board, draft, setDraft, afterMerge, isNew, readOnly, ids }: DoerSectionProps) {
  const role = stepRoleOf(draft);
  const person = isPersonStep(draft);
  const lockedForMe = person && !board.isAdmin;
  const chosen = draft.doer?.botId ?? draft.doer?.personId ?? null;
  const unavailable = chosen !== null && board.doers.unavailable.includes(chosen);
  const setKind = (kind: CustomKind) =>
    setDraft((d) => ({ ...d, kind, doer: kind === "agent" ? { role: "review", botId: null } : { personId: null } }));
  const botOptions = role
    ? [{ value: ANY, label: `${ANY_BOT_DOER} (như nay)` }, ...board.doers.bots.filter((b) => b.role === role).map((b) => ({ value: b.id, label: b.name }))]
    : [];
  const peopleOptions = [{ value: ANY, label: `${ITEM_MANAGER_DOER} (như nay)` }, ...board.doers.people.map((p) => ({ value: p.id, label: p.name }))];
  // Người / bot đang chọn mà không còn trong danh sách (đã khoá) vẫn hiện tên để biết đang chọn ai.
  const withChosen = (options: { value: string; label: string }[]) =>
    chosen && !options.some((o) => o.value === chosen) ? [...options, { value: chosen, label: `${board.doers.names[chosen] ?? "Đã chọn"} (đã khoá / đang tắt)` }] : options;

  return (
    <section className="space-y-2">
      <h3 className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">Ai làm</h3>
      {/* Loại bước (agent / người) chỉ chọn lúc thêm — đổi loại = xoá bước rồi thêm bước mới. */}
      {draft.kind !== undefined && !afterMerge && isNew && (
        <div role="radiogroup" aria-label="Ai làm bước này" className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
          {(["agent", "human"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={draft.kind === k}
              disabled={readOnly}
              onClick={() => setKind(k)}
              className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors", FOCUS, draft.kind === k ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900")}
            >
              {k === "agent" ? "Agent kiểm" : "Người"}
            </button>
          ))}
        </div>
      )}
      {draft.kind === "agent" && (
        <div className="space-y-1">
          <label htmlFor={ids.role} className="block text-[12px] text-slate-500">Kiểu agent (quyết định agent có công cụ gì)</label>
          <CustomSelect
            id={ids.role}
            value={draft.doer?.role ?? "review"}
            onChange={(v) => setDraft((d) => ({ ...d, doer: { role: v as CheckRole, botId: null } }))}
            options={CHECK_ROLES.map((r) => ({ value: r, label: CHECK_ROLE_LABEL[r] }))}
            disabled={readOnly}
            size="sm"
          />
        </div>
      )}
      {role && (
        <div className="space-y-1">
          <label htmlFor={ids.who} className="block text-[12px] text-slate-500">Bot làm</label>
          <CustomSelect
            id={ids.who}
            value={draft.doer?.botId ?? ANY}
            onChange={(v) => setDraft((d) => ({ ...d, doer: { ...d.doer, ...(d.kind === "agent" ? { role } : {}), botId: v || null } }))}
            options={withChosen(botOptions)}
            disabled={readOnly}
            size="sm"
          />
        </div>
      )}
      {person && (
        <div className="space-y-1">
          <label htmlFor={ids.who} className="block text-[12px] text-slate-500">Người làm</label>
          <CustomSelect
            id={ids.who}
            value={draft.doer?.personId ?? ANY}
            onChange={(v) => setDraft((d) => ({ ...d, doer: { personId: v || null } }))}
            options={withChosen(peopleOptions)}
            disabled={readOnly || lockedForMe}
            size="sm"
          />
          {lockedForMe && <p className="text-[12px] text-slate-500">{ADMIN_ONLY}</p>}
          <p className="text-[12px] text-slate-500">
            {draft.doer?.personId
              ? "Chỉ người này (và admin) bấm được — người phụ trách việc không bấm được nữa."
              : "Người phụ trách việc (hoặc PIC dự án / người tạo việc) bấm như hiện nay."}
          </p>
        </div>
      )}
      {unavailable && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700">
          {person
            ? "Người đã chọn đã khoá tài khoản — việc đang theo người phụ trách việc. Chọn người khác."
            : "Bot đã chọn đang tắt — việc ở bước này chưa ai làm. Chọn bot khác hoặc “Bot nào cũng được”."}
        </p>
      )}
    </section>
  );
}
