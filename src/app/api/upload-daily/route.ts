import type { NextRequest } from "next/server";
import { ActionError } from "@/lib/action-error";
import { isYmd } from "@/lib/calendar-time";
import { DAILY_REPORT_TYPES, handleUpload } from "@/lib/upload-route";
import { canEditReportDate, DAILY_FILES_FOLDER, REPORT_EDIT_DENIED } from "@/lib/work-week/report-rules";

// Upload file đính kèm cho báo cáo ngày của CHÍNH người gọi → R2 (form: file + date = yyyy-mm-dd), trả metadata để
// saveDailyReport lưu vào cột attachments. Quyền như saveDailyReport: chỉ ngày còn sửa được (hôm nay / hôm qua trước
// 12:00 VN). Key: daily-reports/<userId>/<date>/<ms>-<tên> → saveDailyReport chỉ nhận URL đúng tiền tố của mình + ngày đó.
export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "date",
    authorize: async (session, date) => {
      if (!isYmd(date)) throw new ActionError("Ngày báo cáo không hợp lệ");
      if (!canEditReportDate(date, new Date())) throw new ActionError(REPORT_EDIT_DENIED);
      return `${session.user.id}/${date}`;
    },
    objectKey: (ownerAndDate, safeName) => `${DAILY_FILES_FOLDER}/${ownerAndDate}/${Date.now()}-${safeName}`,
    allowedTypes: DAILY_REPORT_TYPES,
  });
}
