"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { moveRoadmapEpic } from "@/actions/product-roadmap";
import { actionErrorMessage } from "@/lib/action-error";
import { planRoadmapRanks, type RankEntry } from "@/lib/product-roadmap-rank";
import { ROADMAP_STAGE_LABEL, type RoadmapEpic, type RoadmapStage } from "@/lib/product-roadmap-types";

// Chuyển epic trên bảng Roadmap — LẠC QUAN: đổi cột / thứ tự ngay trên máy, gọi moveRoadmapEpic; lỗi → trả thẻ về chỗ
// cũ + toast. Server tính lại rank từ DB bằng cùng planRoadmapRanks. Mỗi lúc chỉ 1 lần chuyển đang lưu.
// Dữ liệu mới từ server (revalidatePath) → bỏ mọi bản vá tạm.

type EpicPatch = Partial<Pick<RoadmapEpic, "roadmapStage" | "roadmapRank">>;

export interface RoadmapMoveRequest {
  epic: RoadmapEpic;
  /** Giá trị cột mới để LƯU: RoadmapStage = chọn tay, null = về tự xếp, undefined = giữ nguyên. */
  stage: RoadmapStage | null | undefined;
  /** Thứ tự MONG MUỐN của cả ô đích (bảng chưa lọc, đã chèn thẻ); null = không đổi thứ tự. */
  order: RankEntry[] | null;
}

export interface RoadmapMoves {
  /** Epic sau khi áp các lần chuyển đang chờ server. */
  epics: RoadmapEpic[];
  busyId: string | null;
  move: (request: RoadmapMoveRequest) => Promise<void>;
}

export function useRoadmapMoves(sourceEpics: RoadmapEpic[]): RoadmapMoves {
  const [synced, setSynced] = useState(sourceEpics);
  const [patches, setPatches] = useState<ReadonlyMap<string, EpicPatch>>(() => new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const patchesRef = useRef(patches);
  useEffect(() => {
    patchesRef.current = patches;
  }, [patches]);
  if (synced !== sourceEpics) {
    setSynced(sourceEpics);
    setPatches(new Map());
  }

  const epics = useMemo(
    () => (patches.size === 0 ? sourceEpics : sourceEpics.map((e) => (patches.has(e.id) ? { ...e, ...patches.get(e.id) } : e))),
    [sourceEpics, patches],
  );

  const move = useCallback(async ({ epic, stage, order }: RoadmapMoveRequest) => {
    const stageChanges = stage !== undefined && stage !== epic.roadmapStage;
    if (busyRef.current || (!stageChanges && !order)) return;
    busyRef.current = true;

    const ranks = order ? planRoadmapRanks(order, epic.id) : [];
    const before = patchesRef.current;
    const next = new Map(before);
    for (const r of ranks) next.set(r.id, { ...next.get(r.id), roadmapRank: r.rank });
    if (stageChanges) next.set(epic.id, { ...next.get(epic.id), roadmapStage: stage });
    setPatches(next);
    setBusyId(epic.id);
    try {
      await moveRoadmapEpic({ epicId: epic.id, stage: stageChanges ? stage : undefined, orderedIds: order?.map((e) => e.id) });
      if (stageChanges) {
        toast.success(stage ? `Đã chuyển "${epic.title}" sang ${ROADMAP_STAGE_LABEL[stage]}` : `"${epic.title}" đã về tự xếp theo tiến độ`);
      }
    } catch (err) {
      setPatches(before);
      toast.error(actionErrorMessage(err, "Không chuyển được epic"), { description: "Thẻ đã về chỗ cũ." });
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  }, []);

  return { epics, busyId, move };
}
