// Ai bấm được "Duyệt code" / "Góp ý" khi US ở ai:cho-duyet-code (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md
// mục 4.3). THUẦN — có test; server gom sự kiện ở src/lib/agent/code-review.ts.

export interface CodeApprovalFacts {
  userId: string;
  isSystemAdmin: boolean;
  /** Người gọi là bot (có token agent, kể cả đã thu hồi, hoặc đang chạy trong route agent). */
  isBot: boolean;
  /** PIC của dự án chứa US (qua Epic cha). null = US ngoài dự án, hoặc dự án chưa có PIC. */
  projectOwnerId: string | null;
  /** Người tạo US. */
  reporterId: string | null;
  /**
   * Người phụ trách (work_item.managerId; subtask: của subtask + của việc cha). Bỏ trống / không truyền = không ai. Người phụ trách
   * luôn duyệt được, cùng PIC dự án / người tạo / admin.
   */
  managerIds?: readonly (string | null)[];
  /**
   * Người được CHỈ ĐỊNH làm bước (quy trình: "Người duyệt code" hoặc bước người tự thêm — docs/superpowers/specs/2026-11-20-workflow-
   * flexible-steps-design.md, owner Q1 = THAY): có → CHỈ người đó + admin hệ thống. null / không truyền = luật cũ. Người gọi đã kiểm
   * người này còn làm việc (khoá tài khoản → truyền null, rơi về luật cũ).
   */
  assignedApproverId?: string | null;
}

/**
 * Bot → không bao giờ (kể cả bot ADMIN / bot là PIC / bot tạo US). Admin hệ thống (người thật) → luôn được. Quy trình chỉ định người
 * (assignedApproverId) → CHỈ người đó (người phụ trách / PIC / người tạo không bấm được nữa). Không chỉ định: người phụ trách của việc
 * (subtask: của subtask hoặc việc cha) → luôn được. US trong dự án có PIC → PIC. Còn lại (ngoài dự án / dự án chưa có PIC) → người tạo US. KHÔNG dựa vào lịch sử giao việc: US tạo sẵn người làm là bot Dev
 * không có dòng lịch sử nào, ai sửa được việc giao lại là thành "người giao" → chiếm quyền duyệt.
 */
export function canApproveCode(a: CodeApprovalFacts): boolean {
  if (a.isBot) return false;
  if (a.isSystemAdmin) return true;
  if (a.assignedApproverId) return a.userId === a.assignedApproverId;
  if (a.managerIds?.some((id) => id !== null && id === a.userId)) return true;
  if (a.projectOwnerId !== null) return a.userId === a.projectOwnerId;
  return a.reporterId !== null && a.userId === a.reporterId;
}

/**
 * Người báo cáo + item cha + người phụ trách: các trường quyết định ai duyệt code (người tạo US / PIC dự án của Epic cha / người phụ
 * trách). `managerId` không truyền = không xét (lời gọi chỉ đổi người báo cáo / item cha).
 */
export interface ApprovalOwnership {
  reporterId: string | null;
  parentId: string | null;
  managerId?: string | null;
}

/** Bản sửa có đổi người báo cáo / item cha / người phụ trách không (`undefined` = không gửi trường đó). */
export function changesApprovalOwnership(
  current: ApprovalOwnership,
  next: { reporterId?: string | null; parentId?: string | null; managerId?: string | null },
): boolean {
  return (
    (next.reporterId !== undefined && next.reporterId !== current.reporterId) ||
    (next.parentId !== undefined && next.parentId !== current.parentId) ||
    (next.managerId !== undefined && next.managerId !== (current.managerId ?? null))
  );
}

/**
 * Việc đang chạy qua dây chuyền AI (có nhãn `ai:*`): chỉ người duyệt code HIỆN TẠI (canApproveCode theo PIC / người tạo / người phụ
 * trách TRƯỚC khi đổi; bot không bao giờ) được đổi người báo cáo / item cha / người phụ trách — chặn thành viên tự đặt mình làm người tạo hoặc chuyển US sang Epic / dự án
 * khác rồi tự duyệt code. Việc ngoài dây chuyền hoặc bản sửa không đụng 2 trường → như cũ.
 */
export function canChangeApprovalOwnership(a: CodeApprovalFacts & { inPipeline: boolean; changesOwnership: boolean }): boolean {
  if (!a.inPipeline || !a.changesOwnership) return true;
  return canApproveCode(a);
}
