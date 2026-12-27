import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { getWorkflowBoard, getWorkflowList } from "@/actions/agent-workflow";
import { AgentsTabs } from "@/components/agents/agents-tabs";
import { WorkflowBoard } from "@/components/agent-workflow/workflow-board";
import { WorkflowList } from "@/components/agent-workflow/workflow-list";
import { WORKFLOW_PATH } from "@/lib/agent-training/hub";
import { ActionError } from "@/lib/action-error";

// Users → Agent AI → Quy trình (docs/superpowers/specs/2026-11-18-agent-workflow-editor-design.md, mục "Đổi 2026-11-18 tối"): danh sách
// quy trình có tên (tạo / nhân bản / sửa / lưu trữ); ?id=<quy trình> → sơ đồ các bước của quy trình đó (việc đang ở bước nào, agent nào
// làm), bấm thẻ bước để bật / tắt và viết hướng dẫn. Mọi người đăng nhập xem và sửa được (owner quyết) — bot không sửa được.

function notFoundToNull(err: unknown): null {
  if (err instanceof ActionError) return null;
  throw err;
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AgentWorkflowPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  const isAdmin = isSystemAdmin(await requireAuth());
  const raw = (await searchParams).id;
  const id = Array.isArray(raw) ? raw[0] : raw;
  // Id lạ / quy trình không còn (ActionError) → về danh sách; lỗi khác để trang lỗi hiện.
  const board = id ? await getWorkflowBoard(id).catch(notFoundToNull) : null;
  if (id && !board) redirect(WORKFLOW_PATH);
  const list = board ? null : await getWorkflowList();
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {/* OGS-321: tiêu đề "Agent AI" do khung chung in — trang chỉ giữ dòng mô tả + tab. */}
        <p data-page-subtitle className="text-gray-500">Các quy trình agent làm việc — mỗi việc chạy theo 1 quy trình; bật, tắt và dặn riêng từng bước.</p>
        <AgentsTabs isAdmin={isAdmin} />
      </div>
      {board ? <WorkflowBoard key={board.workflow.id} initial={board} /> : list && <WorkflowList initial={list} />}
    </div>
  );
}
