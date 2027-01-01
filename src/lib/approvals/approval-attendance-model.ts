import { approvalItemId, type ApprovalItem } from "@/lib/approvals/approval-model";
import type { OtPendingItemApi } from "@/lib/attendance/ot-model";
import type { CorrectionApi } from "@/lib/attendance/attendance-correction-model";
import { vnDateLabel } from "@/lib/attendance/attendance-team-model";

// OGS-423 — dòng «Chờ tôi duyệt» của phiếu OT / đề nghị chỉnh công (luật THUẦN — test: approval-attendance-model.test.ts). Nguồn: đúng
// danh sách màn Duyệt OT của người xem (listPendingOt / listPendingCorrections) nên phiếu đến lượt ai thì chỉ người đó thấy. Mở chi tiết →
// /attendance?tab=ot-approve (xem bằng chứng + lịch sử). Duyệt / Trả sửa (OT) / Từ chối (chỉnh công) ngay trên thẻ, lý do bắt buộc.

export const ATTENDANCE_APPROVAL_HREF = "/attendance?tab=ot-approve";

// i18n-ignore — ngữ cảnh 1 dòng của thẻ (dữ liệu như tên space ở nguồn khác)
const LEVEL_LABEL: Record<string, string> = { mgr: "Cấp Quản lý trực tiếp", hr: "Cấp Nhân sự", ceo: "Cấp CEO" };
const hoursText = (h: number) => `${String(h).replace(".", ",")} giờ`;

export function attendanceApprovalItems(ot: readonly OtPendingItemApi[], corrections: readonly CorrectionApi[]): ApprovalItem[] {
  const base = { reviewKind: "result_review", prUrl: null, prLinks: [], canRequestChanges: true, submittedBy: null, level: null, href: ATTENDANCE_APPROVAL_HREF } as const;
  return [
    ...ot.map(
      (r): ApprovalItem => ({
        ...base,
        prLinks: [],
        id: approvalItemId("ot", r.id),
        kind: "ot",
        title: `${r.user_name ?? "—"} · ${vnDateLabel(r.ot_date)} ${r.from_time}–${r.to_time}`,
        code: r.code,
        context: `${LEVEL_LABEL[r.level] ?? ""} · ${hoursText(r.hours)}`,
        submittedAt: r.created_at,
      }),
    ),
    ...corrections.flatMap((c): ApprovalItem[] => {
      const level = c.status === "pending_mgr" ? "mgr" : c.status === "pending_hr" ? "hr" : null;
      if (!level) return [];
      return [
        {
          ...base,
          prLinks: [],
          id: approvalItemId("correction", c.id),
          kind: "correction",
          title: `${c.user_name ?? "—"} · ${vnDateLabel(c.work_date)}`,
          code: null,
          context: `${LEVEL_LABEL[level]} · ${c.original_check_in ?? "—"}–${c.original_check_out ?? "—"} → ${c.proposed_check_in}–${c.proposed_check_out}`,
          submittedAt: c.created_at,
        },
      ];
    }),
  ];
}
