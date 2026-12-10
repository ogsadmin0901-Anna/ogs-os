"use client";

import { useEffect, useState } from "react";
import { getItemWorkflow, setItemWorkflow, type ItemWorkflowView } from "@/actions/agent-item-workflow";
import type { AgentItemTarget } from "@/lib/agent/item-target";
import { CustomSelect } from "@/components/custom-select";
import { FieldRow } from "@/components/panel/panel-kit";
import { AGENT_PICKS } from "@/lib/agent/workflow-choice-model";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// Ô "Quy trình" trong Details của panel việc + panel subtask: việc này agent làm theo quy trình nào (Users → Agent AI → Quy trình).
// Chọn 1 quy trình = người khoá (agent không đổi nữa); "Để agent chọn" = bỏ khoá — ô hiện quy trình agent đã chọn ("Bug gấp · Agent PO
// chọn") hoặc quy trình mặc định của loại việc đang theo. Tự tải + lưu ngay (src/actions/agent-item-workflow.ts — quyền sửa việc như các
// ô khác); không sửa được → panel bọc <fieldset disabled>.

interface AgentWorkflowRowProps {
  target: AgentItemTarget;
}

export function AgentWorkflowRow({ target }: AgentWorkflowRowProps) {
  const tlLibText = useTranslations("common.libText");
  const t = useTranslations("components.spaces.agentWorkflowField");
  const workItemId = "workItemId" in target ? target.workItemId : null;
  const subtaskId = "subtaskId" in target ? target.subtaskId : null;
  const [view, setView] = useState<ItemWorkflowView | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let alive = true;
    getItemWorkflow(subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" })
      .then((v) => {
        if (alive) setView(v);
      })
      // Ô phụ: không tải được (mất quyền xem / lỗi mạng) → ẩn, các ô khác của panel vẫn dùng bình thường.
      .catch(() => {
        if (alive) setView(null);
      });
    return () => {
      alive = false;
    };
  }, [workItemId, subtaskId]);

  if (!view) return null;

  // Chọn lại đúng quy trình đang khoá → không làm gì. "Để agent chọn" khi chưa khoá vẫn gửi (xoá lựa chọn của agent, về mặc định).
  async function choose(value: string) {
    if (!view || value === "" || value === view.value) return;
    const before = view;
    const label = view.options.find((o) => o.value === value)?.label ?? "";
    setView(value === AGENT_PICKS ? { ...view, value: "", display: tlLibText("AGENT_PICKS_LABEL") } : { ...view, value, display: label });
    setPending(true);
    try {
      setView(await setItemWorkflow(subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" }, value));
    } catch (err) {
      setView(before);
      toastActionError(err, t("khongLuuDuocQuyTrinh"));
    } finally {
      setPending(false);
    }
  }

  const current = view.value ? (view.options.find((o) => o.value === view.value)?.label ?? view.display) : view.display;
  return (
    <FieldRow label={t("quyTrinh")}>
      <CustomSelect
        size="sm"
        value={view.value}
        placeholder={view.display}
        onChange={(v) => void choose(v)}
        options={view.options}
        disabled={pending}
        aria-label={t("quyTrinh2", { current })}
      />
    </FieldRow>
  );
}
