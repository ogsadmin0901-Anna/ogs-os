"use client";

import { useCallback, useEffect, useState } from "react";
import { getAiPipeline, type AiPipelineInfo } from "@/actions/code-review";
import { AiStateChip } from "@/components/spaces/ai-state-chip";
import type { ReviewTarget } from "@/lib/agent/code-review-view";

// Chip GIAI ĐOẠN ở đầu panel việc / subtask, cạnh status (Chờ duyệt / Chờ phát hành… — lib/agent/stage-chip.ts; tooltip = bước AI chi
// tiết) — tự tải (getAiPipeline) vì panel việc không có nhãn ai:* / lần gộp trong dữ liệu, và ca gộp hỏng ("Đang giải xung đột khi gộp")
// cần bình luận Dev mới nhất. Tải lại mỗi 30 giây khi tab đang hiện.

const POLL_MS = 30_000;

interface AiPipelineChipProps {
  target: ReviewTarget;
  /** Trạng thái đã có sẵn (subtask.aiState) — hiện ngay trong lúc chờ tải. */
  initialState?: string | null;
}

export function AiPipelineChip({ target, initialState = null }: AiPipelineChipProps) {
  const workItemId = "workItemId" in target ? target.workItemId : null;
  const subtaskId = "subtaskId" in target ? target.subtaskId : null;
  const [info, setInfo] = useState<Omit<AiPipelineInfo, "state"> & { state: string | null }>({
    state: initialState,
    lastDevComment: null,
    step: null,
    status: null,
    releasePending: false,
    released: false,
  });

  const load = useCallback(async () => {
    try {
      const next: AiPipelineInfo = await getAiPipeline(subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" });
      setInfo(next);
    } catch {
      // Mất quyền / mạng lỗi → giữ chip đang hiện; lần tải sau tự thử lại. Chip chỉ là thông tin phụ, không báo lỗi.
    }
  }, [workItemId, subtaskId]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void load(), POLL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void load();
        start();
      } else {
        stop();
      }
    };
    void load();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load]);

  return (
    <AiStateChip
      state={info.state}
      lastDevComment={info.lastDevComment}
      step={info.step}
      status={info.status}
      releasePending={info.releasePending}
      released={info.released}
    />
  );
}
