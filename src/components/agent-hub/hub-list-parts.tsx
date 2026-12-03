import type { HubAgentView } from "@/lib/agent-training/hub";
import type { TrainingFilters } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/agent-training/training-ui";

// Mảnh phụ của danh sách kiến thức: thanh duyệt hàng loạt (đang lọc Chờ duyệt, đã chọn ≥ 1) và câu khi danh sách trống.

interface HubBulkBarProps {
  count: number;
  approving: boolean;
  onApprove: () => void;
  onClear: () => void;
}

export function HubBulkBar({ count, approving, onApprove, onClear }: HubBulkBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] text-slate-700 shadow-sm">
      <span>
        Đã chọn <b className="tabular-nums">{count}</b> mục
      </span>
      <button type="button" className={cn(PRIMARY_BUTTON, "h-8")} disabled={approving} onClick={onApprove}>
        {approving ? "Đang duyệt…" : `Duyệt ${count} mục`}
      </button>
      <button type="button" className="text-[13px] font-medium text-slate-600 hover:text-slate-900" onClick={onClear}>
        Bỏ chọn
      </button>
    </div>
  );
}

interface HubEmptyStateProps {
  filters: TrainingFilters;
  agent: HubAgentView | null;
  onImport: () => void;
}

export function HubEmptyState({ filters, agent, onImport }: HubEmptyStateProps) {
  const filtered = Boolean(filters.kind || filters.scope || filters.q);
  const who = agent ? `${agent.name}` : "agent";
  let message: string;
  if (filtered) message = "Không có mục nào khớp bộ lọc. Bỏ bớt điều kiện lọc hoặc tìm từ khác.";
  else if (filters.status === "DRAFT") message = `Không có gì chờ duyệt cho ${who}. Bài học agent tự ghi khi bị trả việc sẽ hiện ở đây.`;
  else if (filters.status === "ARCHIVED") message = "Chưa lưu trữ mục nào.";
  else message = `Chưa dạy ${who} điều gì. Thêm từng mục, hoặc tải cả file ghi chú (.md) có sẵn.`;
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
      <p className="text-[13px] text-slate-600">{message}</p>
      {!filtered && filters.status === "ACTIVE" && (
        <button type="button" className={cn(SECONDARY_BUTTON, "mt-3")} onClick={onImport}>
          Tải file
        </button>
      )}
    </div>
  );
}
