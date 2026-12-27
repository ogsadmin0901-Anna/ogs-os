// Thao tác lạc quan của tab Discovery (thuần, không React): áp lên 5 danh sách server trả về để UI đổi NGAY khi bấm.
// Mọi hàm idempotent — áp lại 1 thao tác mà dữ liệu server đã phản ánh thì không đổi gì (xem use-work-item-intake.ts).
import {
  INTAKE_PLACEMENT,
  INTAKE_TRANSITIONS,
  isStampedDecision,
  type DiscoverySection,
  type IntakeDecision,
} from "@/lib/intake";
import { INTAKE_SECTION, type IntakeEpic, type IntakeItem, type IntakeLists, type IntakePerson, type IntakeWorkItemType } from "./types";

interface OpBase {
  /** Khoá nội bộ (thứ tự tạo). */
  key: number;
  /** Server đã nhận xong; bị bỏ khi dữ liệu server mới về. */
  done: boolean;
}

export type IntakeOp =
  | (OpBase & { kind: "decide"; decision: IntakeDecision; ids: string[]; note: string | null; actor: IntakePerson; at: Date })
  | (OpBase & { kind: "rank"; section: DiscoverySection; ids: string[] })
  | (OpBase & { kind: "propose"; item: IntakeItem });

function byBacklogOrder(a: IntakeItem, b: IntakeItem): number {
  return (a.backlogOrder ?? 0) - (b.backlogOrder ?? 0);
}

/** Dòng chuyển vào mục đích theo INTAKE_PLACEMENT (giống server): đầu / cuối / theo backlogOrder cũ (Mở lại). */
function placeInTarget(decision: IntakeDecision, target: IntakeItem[], moved: IntakeItem[]): IntakeItem[] {
  if (decision === "REOPEN") return [...target, ...moved].sort(byBacklogOrder);
  // Tiếp theo / Để sau: xếp hàng sau các mục đã chọn trước. Còn lại (đưa về / Làm ngay / Không làm): mới nhất trước.
  return INTAKE_PLACEMENT[decision] === "sectionEnd" ? [...target, ...moved] : [...moved, ...target];
}

function applyDecision(lists: IntakeLists, op: Extract<IntakeOp, { kind: "decide" }>): IntakeLists {
  const { from, to } = INTAKE_TRANSITIONS[op.decision];
  const fromKeys = [...new Set(from.map((intake) => INTAKE_SECTION[intake]))];
  const toKey = INTAKE_SECTION[to];
  const ids = new Set(op.ids);
  const moving = fromKeys.flatMap((key) => lists[key].filter((item) => ids.has(item.id)));
  if (moving.length === 0) return lists;

  const stamped = isStampedDecision(op.decision);
  const moved = moving.map<IntakeItem>((item) => ({
    ...item,
    intake: to,
    intakeNote: stamped ? op.note : null,
    intakeDecidedAt: stamped ? op.at : null,
    intakeDecidedBy: stamped ? { ...op.actor, avatarUrl: op.actor.avatarUrl ?? null } : null,
  }));
  const next: IntakeLists = { ...lists, counts: { ...lists.counts } };
  for (const key of fromKeys) {
    const left = lists[key].filter((item) => !ids.has(item.id));
    next[key] = left;
    next.counts[key] = Math.max(0, lists.counts[key] - (lists[key].length - left.length));
  }
  next[toKey] = placeInTarget(op.decision, lists[toKey].filter((item) => !ids.has(item.id)), moved);
  next.counts[toKey] = lists.counts[toKey] + moved.length;
  return next;
}

function applyRank(lists: IntakeLists, section: DiscoverySection, ids: string[]): IntakeLists {
  const current = lists[section];
  const byId = new Map(current.map((item) => [item.id, item]));
  const ranked = ids.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const rankedIds = new Set(ranked.map((item) => item.id));
  const rest = current.filter((item) => !rankedIds.has(item.id));
  const ordered = [...ranked, ...rest].map((item, index) => (item.backlogOrder === index ? item : { ...item, backlogOrder: index }));
  return { ...lists, [section]: ordered };
}

/** Đề xuất mới lên ĐẦU "Cần quyết định" (như server — topProposedBacklogOrder). */
function applyPropose(lists: IntakeLists, item: IntakeItem): IntakeLists {
  if (lists.proposed.some((row) => row.id === item.id)) return lists;
  return { ...lists, proposed: [item, ...lists.proposed], counts: { ...lists.counts, proposed: lists.counts.proposed + 1 } };
}

export function applyIntakeOp(lists: IntakeLists, op: IntakeOp): IntakeLists {
  switch (op.kind) {
    case "decide":
      return applyDecision(lists, op);
    case "rank":
      return applyRank(lists, op.section, op.ids);
    case "propose":
      return applyPropose(lists, op.item);
  }
}

export interface DraftIntakeInput {
  id: string;
  title: string;
  spaceId: string;
  type: IntakeWorkItemType;
  epic: IntakeEpic | null;
  product: { id: string; name: string } | null;
  reporter: IntakePerson;
  taskNumber: number | null;
}

/** Dòng tạm của 1 đề xuất vừa gõ (hiện ngay, server trả về thì thay bằng dòng thật). */
export function draftIntakeItem(input: DraftIntakeInput): IntakeItem {
  const now = new Date();
  return {
    id: input.id,
    title: input.title,
    status: "TODO",
    // Mặc định của cột DB (đề xuất không chọn ưu tiên).
    priority: "MEDIUM",
    points: 0,
    estimate: null,
    deadline: null,
    taskNumber: input.taskNumber,
    taskCode: null,
    backlogOrder: Number.MIN_SAFE_INTEGER,
    createdAt: now,
    updatedAt: now,
    spaceId: input.spaceId,
    typeId: input.type.id,
    parentId: input.epic?.id ?? null,
    sprintId: null,
    releaseId: null,
    intake: "PROPOSED",
    intakeNote: null,
    intakeDecidedAt: null,
    discoveryProjectId: null,
    discoveryProject: null,
    discoveryImpact: null,
    discoveryReach: null,
    discoveryEffort: null,
    // Người đề xuất = reporter (như proposeWorkItem) → dòng tạm là việc CỦA MÌNH.
    reporterId: input.reporter.id,
    assigneeId: null,
    ownerId: null,
    workItemType: input.type,
    parent: input.epic
      ? { id: input.epic.id, title: input.epic.title, taskNumber: null, taskCode: null, product: input.epic.product ?? null, goal: input.epic.goal ?? null, projectGroup: null }
      : null,
    product: input.product,
    assignee: null,
    reporter: { ...input.reporter, avatarUrl: input.reporter.avatarUrl ?? null },
    intakeDecidedBy: null,
    sprint: null,
    release: null,
    subtasks: [],
    _count: { subtasks: 0, comments: 0 },
  };
}

/** "APP-12" → 12 (null khi không có số). */
export function taskNumberFromKey(key: string | null): number | null {
  const match = key?.match(/-(\d+)$/);
  return match ? Number(match[1]) : null;
}
