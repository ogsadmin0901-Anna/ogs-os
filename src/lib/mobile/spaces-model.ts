// Dạng dữ liệu tab Spaces + màn Backlog cho Ogs OS App (EXC-1466) — THUẦN, test: spaces-model.test.ts. Hợp đồng:
// docs/MOBILE-API.md (app: arena-os-app/src/features/spaces/types.ts phải khớp). Chia mục theo lib/backlog-sections.ts — cùng luật
// với tab Backlog trên Web.

import { buildBacklogSections } from "@/lib/backlog-sections";
import { hasProjectsSpaceType } from "@/lib/space-types";
import { toMobileStatus, toMobileStatusDetail, type MobileLegacyStatus, type MobileStatusDetail } from "@/lib/mobile/status-model";
import type { WorkStageKey, WorkStageTone } from "@/lib/work-stage-model";

/** 3 giá trị cũ (app cũ) — Hủy gửi DONE. Đủ 6 trạng thái ở `statusDetail` (OGS-84). */
export type MobileWorkItemStatus = MobileLegacyStatus;
export type MobileSprintStatus = "ACTIVE" | "PLANNING";

export interface MobileSpace {
  id: string;
  /** Mã space (vd EXC) — mã việc = `<key>-<số>`. */
  key: string;
  name: string;
}

export interface MobileBacklogItem {
  id: string;
  /** Mã việc `EXC-12`; việc chưa có số → null. */
  key: string | null;
  title: string;
  status: MobileWorkItemStatus;
  /** Đủ 6 trạng thái (Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy). */
  statusDetail: MobileStatusDetail;
  type: { name: string; color: string } | null;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  /** Người phụ trách (managerId) — app tính "Của tôi" = PIC hoặc người phụ trách là mình. */
  manager: { id: string; name: string; avatarUrl: string | null } | null;
  /** Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành… — lib/work-stage-model.ts); null = việc thường (chỉ hiện status). */
  stage: MobileWorkStage | null;
}

/** Giai đoạn của việc cho app: key ổn định + nhãn tiếng Việt + nhóm màu (gray | blue | purple | orange | red | green). */
export interface MobileWorkStage {
  key: WorkStageKey;
  label: string;
  tone: WorkStageTone;
}

export function toMobileStage(stage: { key: WorkStageKey; label: string; tone: WorkStageTone } | null | undefined): MobileWorkStage | null {
  return stage ? { key: stage.key, label: stage.label, tone: stage.tone } : null;
}

export interface MobileBacklogSection {
  /** Id sprint, hoặc "backlog". */
  id: string;
  kind: "sprint" | "backlog";
  name: string;
  /** Sprint: ACTIVE = đang chạy, PLANNING = sắp tới. Backlog: null. */
  sprintStatus: MobileSprintStatus | null;
  /** Ngày lịch "YYYY-MM-DD" (cột @db.Date, không lệch múi giờ) hoặc null. */
  startDate: string | null;
  endDate: string | null;
  items: MobileBacklogItem[];
}

export interface MobileBacklog {
  space: MobileSpace;
  sections: MobileBacklogSection[];
}

/**
 * Space có Backlog trên app: Scrum + CRM (OGS-149 — như tab Backlog của Web: CRM dùng chung backlog trên WorkItem, không sprint;
 * việc của nhân viên nằm ở space Clients loại CRM). DISCOVERY đã ngừng.
 */
export function isBacklogSpaceType(type: string): boolean {
  return hasProjectsSpaceType(type);
}

/**
 * Lọc danh sách space theo `?type=` của app. Tab Spaces của app gọi `?type=SCRUM` với nghĩa "space làm việc" → trả mọi space có
 * Dự án / Backlog (Scrum + CRM — OGS-149: trước chỉ SCRUM nên thành viên Clients không thấy space của mình). Loại khác: đúng loại.
 * Không lọc (null) → mọi space.
 */
export function matchesMobileSpaceType(type: string, wanted: string | null): boolean {
  if (!wanted) return true;
  if (wanted === "SCRUM") return hasProjectsSpaceType(type);
  return type === wanted;
}

/** Ngày @db.Date (UTC-midnight) → "YYYY-MM-DD". */
export function dateOnlyString(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export interface BacklogSprintRow {
  id: string;
  name: string;
  status: string;
  startDate: Date | string | null;
  endDate: Date | string | null;
}

export interface BacklogItemRow {
  id: string;
  title: string;
  status: string;
  taskNumber: number | null;
  sprintId: string | null;
  workItemType: { name: string; color: string } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  /** getWorkItems có sẵn (include manager). */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
  /** getWorkItems tính sẵn (lib/work-stage-select.ts). */
  workStage?: { key: WorkStageKey; label: string; tone: WorkStageTone } | null;
}

function toPerson(p: { id: string; name: string; avatarUrl?: string | null } | null | undefined) {
  return p ? { id: p.id, name: p.name, avatarUrl: p.avatarUrl ?? null } : null;
}

export function toMobileBacklogItem(item: BacklogItemRow, spaceKey: string): MobileBacklogItem {
  return {
    id: item.id,
    key: item.taskNumber ? `${spaceKey}-${item.taskNumber}` : null,
    title: item.title,
    status: toMobileStatus(item.status),
    statusDetail: toMobileStatusDetail(item.status),
    type: item.workItemType ? { name: item.workItemType.name, color: item.workItemType.color } : null,
    assignee: toPerson(item.assignee),
    manager: toPerson(item.manager),
    stage: toMobileStage(item.workStage),
  };
}

export function toMobileBacklog(space: MobileSpace, sprints: readonly BacklogSprintRow[], items: readonly BacklogItemRow[]): MobileBacklog {
  return {
    space,
    sections: buildBacklogSections(sprints, items).map(({ sprint, items: rows }) => ({
      id: sprint?.id ?? "backlog",
      kind: sprint ? "sprint" : "backlog",
      name: sprint?.name ?? "Backlog",
      sprintStatus: sprint ? (sprint.status === "ACTIVE" ? "ACTIVE" : "PLANNING") : null,
      startDate: dateOnlyString(sprint?.startDate),
      endDate: dateOnlyString(sprint?.endDate),
      items: rows.map((row) => toMobileBacklogItem(row, space.key)),
    })),
  };
}
