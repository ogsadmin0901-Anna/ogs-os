// Avatar nhỏ "Người phụ trách" chồng góc dưới-phải avatar PIC ở dòng việc (Backlog / Board / Dự án) — luật THUẦN, có test
// (assignee-manager-badge.test.ts). Owner 2026-11-17: nhiều việc giao PIC cho bot → các dòng cùng 1 avatar robot, không thấy người
// thật chịu trách nhiệm. docs/superpowers/specs/2026-11-17-work-item-manager-design.md. Component: src/components/spaces/assignee-with-manager.tsx

export interface BadgePerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface ManagerBadgeFacts {
  assignee: BadgePerson | null | undefined;
  manager: BadgePerson | null | undefined;
  /** PIC là bot AI (token agent) / tài khoản hệ thống. */
  assigneeIsBot?: boolean;
}

/**
 * Người phụ trách cần vẽ cạnh PIC, hoặc null (giữ 1 avatar như cũ): chỉ khi có PIC + có người phụ trách, và PIC là bot hoặc người
 * phụ trách khác PIC. Chưa giao PIC → không vẽ (ô giữ dấu "+" chọn người).
 */
export function managerBadge({ assignee, manager, assigneeIsBot = false }: ManagerBadgeFacts): BadgePerson | null {
  if (!assignee || !manager) return null;
  if (assigneeIsBot || manager.id !== assignee.id) return manager;
  return null;
}

/** Tên ngắn = tên gọi (chữ cuối của họ tên tiếng Việt), vd "Đặng Trần Thắng" → "Thắng". */
export function shortPersonName(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return words[words.length - 1] ?? "";
}

/** Ghép chữ cặp người làm + người phụ trách. Màn hình truyền bản theo ngôn ngữ (useAssigneePairTitle, OGS-73); mặc định = VI. */
export type PairTitleLabel = (assignee: string, manager: string) => string;
const VI_PAIR_TITLE: PairTitleLabel = (assignee, manager) => `Người làm: ${assignee} · Người phụ trách: ${manager}`;

/** Chữ khi rê chuột lên cặp avatar: có người phụ trách → "Người làm: … · Người phụ trách: …"; không → tên PIC (như cũ). */
export function assigneePairTitle(facts: ManagerBadgeFacts, label: PairTitleLabel = VI_PAIR_TITLE): string | undefined {
  const manager = managerBadge(facts);
  if (!manager) return facts.assignee?.name;
  return label(facts.assignee?.name ?? "", manager.name);
}
