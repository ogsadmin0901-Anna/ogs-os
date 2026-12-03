import "server-only";
import type { AiState } from "@/lib/agent/pipeline";
import { withDoerNames, type StepView } from "@/lib/agent/step-doers";
import type { EffectiveWorkflow, StepKind } from "@/lib/agent/workflow-model";
import { currentStepOf } from "@/lib/agent/workflow-flow-model";

// `workflow` trong task detail (GET /api/agent/v1/tasks/KEY-12 — task và subtask) — docs/superpowers/specs/2026-11-20-workflow-flexible-
// steps-design.md mục 5: giữ nguyên `steps` (bản 7 bước hiệu lực — bộ chạy cũ đọc) + `order` (mọi bước theo thứ tự, kèm tên bot / người
// làm) + `current` (bước việc đang đứng: bước dựng sẵn theo nhãn, bước tự thêm theo con trỏ ai_step; Xong / Cần người → null).

export interface CurrentStepView {
  id: string;
  title: string;
  kind: StepKind;
  instructions: string;
}

export interface AgentWorkflowView extends Omit<EffectiveWorkflow, "order"> {
  order: StepView[];
  current: CurrentStepView | null;
}

export async function agentWorkflowView(wf: EffectiveWorkflow, state: AiState | null, pointer: string | null): Promise<AgentWorkflowView> {
  const current = currentStepOf(wf, state, pointer);
  return {
    ...wf,
    order: await withDoerNames(wf.order),
    current: current ? { id: current.id, title: current.title, kind: current.kind, instructions: current.instructions } : null,
  };
}
