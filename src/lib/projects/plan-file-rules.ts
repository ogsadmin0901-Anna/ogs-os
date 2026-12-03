// Luật File plan của dự án (THUẦN — có test). File plan (.xlsx) hoặc chỉ tiêu là đầu vào để Agent PO lên plan.
import type { PlanStatus } from "@/lib/projects/plan";

/** Giao Agent lên plan được khi dự án có File plan HOẶC ít nhất 1 chỉ tiêu. */
export function canAssignPlanner(p: { hasPlanFile: boolean; targetCount: number }): boolean {
  return p.hasPlanFile || p.targetCount >= 1;
}

/**
 * Tải File plan mới lên dự án: Agent PO chưa nhận (null / cần sửa) → tự đọc bản mới khi nhận ("reread"). Đang lên plan (Agent đã đọc
 * bản cũ lúc nhận), đã gửi đề xuất (cho-duyet / da-duyet kiểu cũ) → hỏi người có cho Agent đề xuất lại theo bản mới không ("ask").
 */
export function replanOnNewFile(status: PlanStatus | null): "reread" | "ask" {
  return status === "dang-len-plan" || status === "cho-duyet" || status === "da-duyet" ? "ask" : "reread";
}

/** Câu chữ hộp "Lấy bản mới — Agent PO làm gì?" theo trạng thái plan (chỉ các trạng thái replanOnNewFile = "ask"). */
export interface ReplanChoiceCopy {
  /** Plan đang ở đâu, 1 câu. */
  context: string;
  /** Chọn "Lên plan lại theo bản mới" thì sao. */
  replan: string;
  /** Chọn "Chỉ cập nhật file" thì sao. */
  keep: string;
}

const KEEP_LATER = "Bản mới dùng cho lần đề xuất sau.";
const REPLAN_PER_ITEM = "Agent PO đề xuất lại theo bản mới: sửa các việc chưa duyệt và thêm việc mới — các việc này chờ duyệt từng việc. Việc đã duyệt giữ nguyên.";

export function replanChoiceCopy(status: "dang-len-plan" | "cho-duyet" | "da-duyet"): ReplanChoiceCopy {
  if (status === "dang-len-plan") {
    return {
      context: "Agent PO đang lên plan bằng bản cũ.",
      replan: "Agent PO bỏ bản đang làm dở, làm lại từ bản mới.",
      keep: `Agent PO làm tiếp bằng bản cũ. ${KEEP_LATER}`,
    };
  }
  if (status === "cho-duyet") {
    return {
      context: "Agent PO đã đề xuất xong theo bản cũ — các việc đang chờ duyệt từng việc.",
      replan: REPLAN_PER_ITEM,
      keep: `Các việc PO đã đề xuất giữ nguyên để duyệt. ${KEEP_LATER}`,
    };
  }
  // da-duyet: dự án duyệt theo cách cũ (cả plan một lần) — giờ cũng duyệt từng việc.
  return {
    context: "Agent PO đã đề xuất xong theo bản cũ.",
    replan: REPLAN_PER_ITEM,
    keep: `Các việc đang có giữ nguyên. ${KEEP_LATER}`,
  };
}
