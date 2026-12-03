"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { decideIntake, proposeWorkItem } from "@/actions/work-item-intake";
import { reorderBacklog } from "@/actions/work-items";
import { actionErrorMessage } from "@/lib/action-error";
import {
  INTAKE_BULK_MAX, intakeDecisionToast, undoIntakeDecision,
  type DiscoveryItems, type DiscoverySection, type IntakeDecision, type IntakeDecisionResult,
} from "@/lib/intake";
import type { IntakeDecisionInput } from "@/lib/validations/intake";
import { applyIntakeOp, draftIntakeItem, taskNumberFromKey, type IntakeOp } from "./intake-optimistic";
import type { IntakeEpic, IntakeLists, IntakePerson, IntakeWorkItemType } from "./types";

/** Toast có nút Hoàn tác giữ lâu hơn mặc định để kịp bấm. */
const UNDO_TOAST_MS = 8000;
const DRAFT_PREFIX = "draft-";

/** Dòng tạm (đề xuất đang gửi) — chưa có trên server, không mở panel / chọn / quyết định được. */
export function isDraftId(id: string): boolean {
  return id.startsWith(DRAFT_PREFIX);
}

export interface ProposeDraft {
  title: string;
  type: IntakeWorkItemType;
  epic: IntakeEpic | null;
  product: { id: string; name: string } | null;
  /** Mô tả chữ thuần nhiều dòng — server dựng thành các đoạn <p>. */
  description: string;
}

export interface WorkItemIntakeApi {
  lists: IntakeLists;
  /** Item đang chờ server quyết định (khoá nút). */
  busyIds: ReadonlySet<string>;
  /** `projectId` — chỉ "Làm ngay": dự án chọn trong hộp quyết cho mục chưa gắn dự án. */
  decide: (decision: IntakeDecision, ids: string[], note?: string | null, projectId?: string | null) => Promise<boolean>;
  /** Xếp hạng lại 1 mục kéo thả được (Cần quyết định / Tiếp theo / Để sau). */
  rank: (section: DiscoverySection, orderedIds: string[]) => Promise<void>;
  propose: (draft: ProposeDraft) => Promise<boolean>;
}

function decisionInput(decision: IntakeDecision, ids: string[], note: string | null, projectId: string | null): IntakeDecisionInput {
  if (decision === "DECLINE") return { decision, ids, note: note ?? "" };
  if (decision === "ACCEPT") return { decision, ids, note, projectId };
  return { decision, ids, note };
}

function resultLabel(result: IntakeDecisionResult): string {
  if (result.updated.length === 1) return result.updated[0].key ?? "mục";
  return `${result.updated.length} mục`;
}

/**
 * Dữ liệu + thao tác của tab Discovery, LẠC QUAN: mỗi thao tác là 1 "op" áp lên dữ liệu server (props) ngay khi bấm.
 * Server xong → op đánh dấu done; dữ liệu server mới về (server action revalidate trang) → bỏ các op done. Lỗi → bỏ op
 * (dòng về chỗ cũ) + toast lỗi. Op idempotent nên áp lại lên dữ liệu đã cập nhật không đổi gì.
 */
export function useWorkItemIntake({ data, spaceId, currentUser, onOpenItem }: {
  data: DiscoveryItems;
  spaceId: string;
  currentUser: IntakePerson;
  /** Nút "Mở" trên toast "Đã đề xuất …" → mở panel của item vừa tạo. */
  onOpenItem?: (id: string) => void;
}): WorkItemIntakeApi {
  const router = useRouter();
  const keyRef = useRef(0);
  const [ops, setOps] = useState<IntakeOp[]>([]);
  const [seenData, setSeenData] = useState(data);
  if (seenData !== data) {
    setSeenData(data);
    setOps((prev) => prev.filter((op) => !op.done));
  }

  const lists = useMemo<IntakeLists>(() => ops.reduce<IntakeLists>(applyIntakeOp, data), [ops, data]);
  const busyIds = useMemo(
    () => new Set(ops.flatMap((op) => (!op.done && op.kind === "decide" ? op.ids : []))),
    [ops],
  );

  const begin = (op: IntakeOp) => setOps((prev) => [...prev, op]);
  const finish = (key: number) => setOps((prev) => prev.map((op) => (op.key === key ? { ...op, done: true } : op)));
  const drop = (key: number) => setOps((prev) => prev.filter((op) => op.key !== key));

  function announce(decision: IntakeDecision, result: IntakeDecisionResult) {
    const message = intakeDecisionToast(decision, resultLabel(result));
    const ids = result.updated.map((row) => row.id);
    const undo = undoIntakeDecision(decision, result.updated.map((row) => row.from));
    const undoAction = undo ? { label: "Hoàn tác", onClick: () => void decide(undo, ids) } : undefined;
    if (decision === "ACCEPT") {
      toast.success(message, {
        duration: UNDO_TOAST_MS,
        action: undoAction,
        cancel: { label: "Xem Backlog", onClick: () => router.push(`/spaces/${spaceId}`) },
      });
    } else if (undoAction) {
      toast.success(message, { duration: UNDO_TOAST_MS, action: undoAction });
    } else {
      toast.success(message);
    }
  }

  async function decide(decision: IntakeDecision, ids: string[], note: string | null = null, projectId: string | null = null): Promise<boolean> {
    const targets = ids.filter((id) => !isDraftId(id));
    if (targets.length === 0) return false;
    if (targets.length > INTAKE_BULK_MAX) {
      toast.error(`Tối đa ${INTAKE_BULK_MAX} mục mỗi lần`);
      return false;
    }
    const key = ++keyRef.current;
    begin({ key, done: false, kind: "decide", decision, ids: targets, note, actor: currentUser, at: new Date() });
    try {
      const result = await decideIntake(decisionInput(decision, targets, note, projectId));
      finish(key);
      announce(decision, result);
      return true;
    } catch (err) {
      drop(key);
      toast.error(actionErrorMessage(err, "Không lưu được quyết định, vui lòng thử lại"));
      return false;
    }
  }

  async function rank(section: DiscoverySection, orderedIds: string[]): Promise<void> {
    const ids = orderedIds.filter((id) => !isDraftId(id));
    if (ids.length === 0) return;
    const key = ++keyRef.current;
    begin({ key, done: false, kind: "rank", section, ids });
    try {
      await reorderBacklog(ids);
      finish(key);
    } catch (err) {
      drop(key);
      toast.error(actionErrorMessage(err, "Không sắp xếp được, vui lòng thử lại"));
    }
  }

  async function propose(draft: ProposeDraft): Promise<boolean> {
    const key = ++keyRef.current;
    const item = draftIntakeItem({
      id: `${DRAFT_PREFIX}${key}`,
      title: draft.title,
      spaceId,
      type: draft.type,
      epic: draft.epic,
      product: draft.product,
      reporter: currentUser,
      taskNumber: null,
    });
    begin({ key, done: false, kind: "propose", item });
    try {
      const result = await proposeWorkItem({
        spaceId,
        title: draft.title,
        typeId: draft.type.id,
        parentId: draft.epic?.id ?? null,
        productId: draft.product?.id ?? null,
        description: draft.description,
      });
      // Dòng tạm mang id thật (nếu dữ liệu server chưa kịp về vẫn mở panel / quyết định được).
      setOps((prev) => prev.map((op) => (op.key === key && op.kind === "propose"
        ? { ...op, done: true, item: { ...op.item, id: result.id, taskNumber: taskNumberFromKey(result.key) } }
        : op)));
      toast.success(`Đã đề xuất ${result.key ?? draft.title}`, onOpenItem
        ? { action: { label: "Mở", onClick: () => onOpenItem(result.id) } }
        : undefined);
      return true;
    } catch (err) {
      drop(key);
      toast.error(actionErrorMessage(err, "Không tạo được đề xuất, vui lòng thử lại"));
      return false;
    }
  }

  return { lists, busyIds, decide, rank, propose };
}
