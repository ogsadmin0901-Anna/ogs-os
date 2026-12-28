import "server-only";
import type { AuthSession } from "@/lib/require-auth";
import { canViewAllWorkItems } from "@/lib/all-work/all-work-access";
import { loadMyWorkForItemIds } from "@/lib/my-work";
import { loadCeoLinkIds } from "@/lib/ceo/ceo-tasks-server";
import type { CeoLinkFilter, CeoLinkView } from "@/lib/ceo/ceo-tasks-model";
import type { MyWorkData } from "@/lib/my-work-types";

// OGS-342 — link "Lọc từ CEO" (Tab 5 Hiệu suất công việc → /calendar?view=tasks&from=&to=&pic=…): chọn việc bằng HÀM LỌC CHUNG của tab
// (loadCeoLinkIds → matchesCeoLink, cùng tập việc với số trên tab) rồi nạp đúng các việc đó theo quyền xem của trang Công việc
// (loadMyWorkForItemIds). Người có quyền "Xem tất cả việc" mở ở phạm vi Toàn công ty; người khác ở Của tôi (vẫn chỉ việc họ đọc được).

/** Dữ liệu trang Công việc khi mở bằng link CEO (gửi xuống màn — chip «Lọc từ CEO · Xoá lọc»). */
export interface CeoLinkedWork extends CeoLinkView {
  data: MyWorkData;
}

export async function loadCeoLinkedWork(session: AuthSession, filter: CeoLinkFilter, now: Date = new Date()): Promise<CeoLinkedWork> {
  const [company, picked] = await Promise.all([canViewAllWorkItems(session), loadCeoLinkIds(session, filter, now)]);
  const data = await loadMyWorkForItemIds(
    session,
    { scope: company ? "company" : "mine", assignees: company ? "all" : [session.user.id], companyWide: company },
    picked.ids,
    now,
  );
  return { data, filter, names: picked.names, total: picked.ids.length, capped: picked.capped || data.capped };
}
