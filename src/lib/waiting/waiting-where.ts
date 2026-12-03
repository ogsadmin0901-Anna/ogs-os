// Điều kiện Prisma + link dùng chung cho "Chờ tôi" (thông báo + danh sách). THUẦN (chỉ kiểu Prisma).

import type { Prisma } from "@prisma/client";
import { PLAN_FILTER_PARAMS } from "@/lib/projects/plan-list-filter";
import { LIST_VIEW, PLAN_VIEW_PARAM } from "@/components/projects/plan/plan-view";

/**
 * Việc PO đề xuất đang chờ duyệt (plan_state de-xuat) của các dự án `projectIds`: Epic gắn dự án, hoặc việc trong Epic của dự án — trừ
 * việc nằm trong Epic đã bỏ (như số "chờ duyệt" trên trang dự án — planReviewCounts). Epic cha plan_state null viết bằng OR (NOT trên
 * cột NULL loại nhầm dòng).
 */
export function planProposalWhere(projectIds: readonly string[]): Prisma.WorkItemWhereInput {
  const inProjects = { projectId: { in: [...projectIds] } };
  return {
    planState: "de-xuat",
    OR: [
      { projectGroup: { is: inProjects } },
      { parent: { is: { projectGroup: { is: inProjects }, OR: [{ planState: null }, { planState: { not: "da-bo" } }] } } },
    ],
  };
}

/** Trang dự án, Kế hoạch → Danh sách, lọc "Chờ duyệt". */
export function planReviewHref(spaceId: string, projectId: string): string {
  return `/spaces/${spaceId}/projects/${projectId}?${PLAN_VIEW_PARAM}=${LIST_VIEW}&${PLAN_FILTER_PARAMS.origin}=cho-duyet`;
}
