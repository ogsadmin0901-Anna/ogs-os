// Kiểu dùng chung của tab Discovery (src/components/spaces/intake/**). Luật + nhãn: @/lib/intake.
import type { BacklogFilters } from "@/lib/backlog-filter";
import type { DiscoveryItems, DiscoveryLists, DiscoverySection, IntakeItem } from "@/lib/intake";

export interface IntakePerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface IntakeWorkItemType {
  id: string;
  name: string;
  icon: string;
  color: string;
}

export interface IntakeRef {
  id: string;
  name: string;
}

/** Epic của space (getEpics) — chip epic + bộ lọc + panel + hộp đề xuất (sản phẩm theo Epic). */
export interface IntakeEpic {
  id: string;
  title: string;
  status: string;
  goal?: { id: string; title: string } | null;
  product?: IntakeRef | null;
}

/** Năm danh sách của tab + đếm (server, đã áp thao tác lạc quan). */
export type IntakeLists = DiscoveryLists & Pick<DiscoveryItems, "counts">;

export interface WorkItemIntakeViewProps {
  spaceId: string;
  spaceKey: string;
  spaceType: string;
  currentUser: IntakePerson;
  data: DiscoveryItems;
  members: IntakePerson[];
  epics: IntakeEpic[];
  /** Mọi sản phẩm (hộp đề xuất gắn theo bộ lọc sản phẩm đang bật). */
  products: IntakeRef[];
  /** Dự án của space — hộp "Làm ngay" bắt chọn dự án cho mục chưa gắn (rỗng = space chưa có dự án, Làm ngay như cũ). */
  projects: IntakeRef[];
  workItemTypes: IntakeWorkItemType[];
  /** Panel item cần (chọn sprint / version). */
  sprints: IntakeRef[];
  releases: IntakeRef[];
  initialFilters: BacklogFilters;
  initialSection: DiscoverySection;
}

export { INTAKE_SECTION, SECTION_INTAKE } from "@/lib/intake";
export type { DiscoverySection, IntakeItem };
