"use client";

import { useId, useState } from "react";
import { SidePanel } from "@/components/side-panel";
import { createNamedWorkflow, updateWorkflowMeta } from "@/actions/agent-workflow";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { WORKFLOW_TYPES, WORKFLOW_TYPE_LABEL, type WorkflowType } from "@/lib/agent/workflow-model";
import { WHEN_TO_USE_MAX, WORKFLOW_NAME_MAX } from "@/lib/agent/workflow-choice-model";
import type { DefaultOwnersView, WorkflowSummaryView } from "@/lib/agent/workflow-view";
import { FIELD, FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA } from "@/components/agent-training/training-ui";

// Panel tạo / sửa thông tin 1 quy trình: tên, "Dùng khi" (agent đọc để chọn quy trình cho việc), mặc định cho loại việc nào. Mỗi loại
// tối đa 1 quy trình mặc định — chọn loại đang là mặc định của quy trình khác thì loại đó chuyển sang đây (báo rõ trước khi lưu).

const TYPE_HINT: Record<WorkflowType, string> = {
  Story: "Story / User Story",
  Task: "Task",
  Bug: "Bug",
  Subtask: "Subtask",
  "*": "Epic, việc chưa chọn loại… (và loại chưa có mặc định riêng)",
};

interface WorkflowMetaEditorProps {
  /** null = đóng; "new" = tạo mới; còn lại = sửa quy trình đó. */
  target: WorkflowSummaryView | "new" | null;
  defaultOwners: DefaultOwnersView;
  onClose: () => void;
  /** Lưu xong — id quy trình (mới tạo hoặc vừa sửa). */
  onSaved: (id: string) => void;
}

export function WorkflowMetaEditor({ target, defaultOwners, onClose, onSaved }: WorkflowMetaEditorProps) {
  const title = target === "new" ? "Tạo quy trình" : target ? `Sửa thông tin · ${target.name}` : "Quy trình";
  return (
    <SidePanel open={target !== null} onClose={onClose} title={title} width="w-full sm:w-[520px]">
      {target && (
        <MetaForm key={target === "new" ? "new" : `${target.id}:${target.updatedAt}`} target={target} owners={defaultOwners} onClose={onClose} onSaved={onSaved} />
      )}
    </SidePanel>
  );
}

function MetaForm({
  target,
  owners,
  onClose,
  onSaved,
}: {
  target: WorkflowSummaryView | "new";
  owners: DefaultOwnersView;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const editing = target === "new" ? null : target;
  const [name, setName] = useState(editing?.name ?? "");
  const [whenToUse, setWhenToUse] = useState(editing?.whenToUse ?? "");
  const [defaultFor, setDefaultFor] = useState<WorkflowType[]>(editing?.defaultFor ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = { name: useId(), when: useId(), types: useId() };
  const archived = editing?.archived ?? false;

  const toggle = (t: WorkflowType) => setDefaultFor((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  /** Loại sẽ chuyển mặc định từ quy trình khác sang đây. */
  const moving = defaultFor.flatMap((t) => {
    const owner = owners[t];
    return owner && owner.id !== editing?.id ? [{ type: t, from: owner.name }] : [];
  });
  const whenTooLong = whenToUse.trim().length > WHEN_TO_USE_MAX;
  const canSave = name.trim() !== "" && name.trim().length <= WORKFLOW_NAME_MAX && !whenTooLong && !busy;

  async function save() {
    setBusy(true);
    setError(null);
    const meta = { name, whenToUse, defaultFor };
    try {
      if (editing) {
        await updateWorkflowMeta({ workflowId: editing.id, meta, expectedUpdatedAt: editing.updatedAt });
        onSaved(editing.id);
      } else {
        onSaved(await createNamedWorkflow({ meta }));
      }
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-5 px-5 pb-4 text-[13px] text-slate-700"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) void save();
      }}
    >
      {!editing && <p className="text-slate-600">Quy trình mới bắt đầu với đủ các bước như mặc định — tạo xong mở ra để bật / tắt và dặn từng bước.</p>}

      <section className="space-y-2">
        <label htmlFor={ids.name} className="block text-[12px] font-semibold uppercase tracking-wider text-slate-500">
          Tên quy trình
        </label>
        <input
          id={ids.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={WORKFLOW_NAME_MAX}
          disabled={busy}
          required
          placeholder="Ví dụ: Sửa giao diện nhỏ"
          className={FIELD}
        />
      </section>

      <section className="space-y-2">
        <label htmlFor={ids.when} className="block text-[12px] font-semibold uppercase tracking-wider text-slate-500">
          Dùng khi
        </label>
        <p className="text-[12px] text-slate-500">Agent PO / Dev đọc câu này để chọn quy trình cho việc. Viết rõ việc nào hợp với quy trình này.</p>
        <textarea
          id={ids.when}
          value={whenToUse}
          onChange={(e) => setWhenToUse(e.target.value)}
          disabled={busy}
          rows={4}
          placeholder="Ví dụ: Dùng khi chỉ sửa chữ, màu, khoảng cách trên 1 màn — không đổi dữ liệu."
          aria-invalid={whenTooLong}
          className={cn(TEXTAREA, "resize-y")}
        />
        <p className={cn("text-right text-[11px] tabular-nums", whenTooLong ? "font-semibold text-red-600" : "text-slate-500")}>
          {whenToUse.trim().length.toLocaleString("vi-VN")} / {WHEN_TO_USE_MAX.toLocaleString("vi-VN")} ký tự
        </p>
      </section>

      <fieldset className="space-y-2" aria-describedby={ids.types} disabled={busy || archived}>
        <legend className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">Tự áp cho loại việc (khi chưa chọn)</legend>
        <p id={ids.types} className="text-[12px] text-slate-500">
          {archived
            ? "Quy trình đã lưu trữ không làm mặc định được — bỏ lưu trữ trước."
            : "Việc thuộc loại này chưa ai chọn quy trình thì chạy theo quy trình này. Mỗi loại chỉ 1 quy trình mặc định. Không giới hạn: quy trình nào cũng chọn được cho mọi loại việc."}
        </p>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {WORKFLOW_TYPES.map((t) => {
            const owner = owners[t];
            const ownedElsewhere = owner && owner.id !== editing?.id;
            return (
              <li key={t}>
                <label className={cn("flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-slate-50", FOCUS)}>
                  <input type="checkbox" checked={defaultFor.includes(t)} onChange={() => toggle(t)} className="mt-0.5 size-4 accent-blue-600" />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-slate-800">{WORKFLOW_TYPE_LABEL[t]}</span>
                    <span className="block text-[12px] text-slate-500">
                      {TYPE_HINT[t]}
                      {ownedElsewhere && ` · đang là mặc định của “${owner.name}”`}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {moving.length > 0 && (
          <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            Lưu sẽ chuyển mặc định sang quy trình này:{" "}
            {moving.map((m) => `${WORKFLOW_TYPE_LABEL[m.type]} (thôi theo “${m.from}”)`).join(", ")}.
          </p>
        )}
      </fieldset>

      {error && (
        <p role="alert" className="text-[13px] text-red-600">
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={onClose} className={SECONDARY_BUTTON} disabled={busy}>
          Huỷ
        </button>
        <button type="submit" className={PRIMARY_BUTTON} disabled={!canSave}>
          {busy ? "Đang lưu…" : editing ? "Lưu" : "Tạo quy trình"}
        </button>
      </div>
    </form>
  );
}
