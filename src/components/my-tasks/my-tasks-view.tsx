"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { Ymd } from "@/lib/calendar-time";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, Plus } from "lucide-react";
import { ALL_WORK_PATH, allWorkItemHref } from "@/lib/all-work/all-work-model";
import { getCeoLinkedTasks, getMyTaskDayMarks, getMyTasks } from "@/actions/my-tasks";
import { withoutCeoLink, type CeoLinkView } from "@/lib/ceo/ceo-tasks-model";
import { CeoLinkChip } from "./ceo-link-chip";
import { moveKanbanTask } from "@/actions/work-items";
import { saveMyWorkOrder, setMyWorkSort } from "@/actions/my-work-order";
import { DEFAULT_MY_WORK_SORT, applyManualOrder, maxRank, planRanks, rankPrefix, type MyWorkSort } from "@/lib/my-work-order-model";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import type { MyTaskDayMarks, MyWorkData, MyWorkEntry, MyWorkScope } from "@/lib/my-work-types";
import type { TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { entryKey } from "./my-work-cards-model";
import {
  DEFAULT_GROUP_BY,
  DEFAULT_PLAN_FILTERS,
  LEGACY_FOCUS_VIEW,
  MY_PLAN_PREFS_KEY,
  groupByDay,
  hasLegacyFocusPrefs,
  mergePlanState,
  parsePlanPrefs,
  planLoadOf,
  planPrefsToSave,
  planRange,
  planStateFromParams,
  shiftAnchor,
  writePlanParams,
  type MyPlanPrefs,
  type MyWorkGroupBy,
  type MyWorkView,
  type PlanFilters,
  type PlanView,
} from "@/lib/my-work-plan-model";
import { isPlanSpaceKey, knownSpaceFilter, spaceKeyMatches } from "@/lib/my-work-space-model";
import { canGroupBy } from "@/lib/my-work-group-model";
import type { WorkloadOption } from "./my-work-blocks";
import { MyWorkWorkload, clearWorkloadUrl } from "./my-work-workload";
import { DevAgentSelect, DevAgentToggle } from "./my-work-filter";
import { countFilterPanel, DEFAULT_DEV_AGENT_KIND } from "@/lib/my-work-filter-model";
import type { WorkItemStatus } from "@prisma/client";
import { addMonths, monthStart } from "@/lib/calendar-month";
import { PeriodToggle, PlanStepper, PriorityToggles, WaitingToggle, WORKSPACE_LABEL, workspaceOptions } from "./my-work-plan";
import { GoogleGridNote, SelectedDayAgenda, WorkCalendar } from "./work-v3-calendar";
import { useGoogleMonths } from "./use-google-months";
import { useMeetingMonths } from "@/components/meetings/use-meeting-months";
import { MeetingDetailDialog } from "@/components/meetings/meeting-detail-dialog";
import { useGoogleConnect } from "@/components/calendar/use-google-connect";
import { combineGoogleMonths, googleByDay, googleMarkedDays, monthSpan, monthsToLoad, type GoogleDayEvent } from "@/lib/my-work-google-model";
import { MiniMonthCalendar, useSpaceLabel } from "./my-work-spaces";
import { CustomSelect } from "@/components/custom-select";
import {
  DEFAULT_V3_PREFS,
  V3_PREFS_KEY,
  buildV3,
  buildV3Blocks,
  buildV3Kanban,
  kanbanMoveCheck,
  matchesV3Card,
  parseV3Prefs,
  v3RowCount,
  v3StateFromParams,
  writeV3Params,
  type KanbanColumn,
  type V3CardFilter,
  type V3Mode,
  type V3Prefs,
} from "@/lib/my-work-v3-model";
import {
  GroupBySelect,
  InboxFilterChips,
  InboxHeader,
  InboxSection,
  PrincipleCard,
  SortSelect,
  WorkCards,
  WorkHero,
  WorkModeSwitch,
  WorkPageTabs,
  WorkProgress,
  WorkSearch,
  WorkTable,
  type InboxFilter,
  type WorkPageSection,
  type WorkTableSort,
  V3_STATUS_LABEL,
} from "./work-v3";
import { WorkKanban } from "./work-v3-kanban";
import { MT_FOCUS, MT_PANEL, MT_TEXT } from "./work-v3-style";
import { cn } from "@/lib/utils";
import { MyTaskDrawer } from "./my-task-drawer";
import { MyTaskMobileDetail } from "./my-task-mobile-detail";
import { WorkFilterBlock, WorkFilterCell, WorkFilterToggle } from "./my-tasks-mobile-filters";
import { ScopeToggle } from "./my-tasks-header";
import { QuickAddSheet } from "./my-task-quick-create";
import { TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { studioContextOfPlanKey } from "@/lib/tasks/task-studio-model";
import type { QuickSpaceHint } from "@/lib/my-task-quick-model";
import { MyApprovalsBody, codeAiKeysOf, useMyApprovals } from "@/components/approvals/my-approvals-button";
import { MY_WORK_MOBILE_QUERY } from "@/lib/my-work-mobile-model";
import { MyAiList } from "./my-work-sections";
import { withoutApprovalDuplicates, type MyWorkStart } from "@/lib/my-work-sections-model";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { useTranslations } from "next-intl";
import { AgentIdsProvider } from "@/components/work-kind/agent-ids-context";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import {
  ASSIGNEE_KIND_PARAM,
  countByWorkKind,
  filterByAssigneeKind,
  parseAssigneeKind,
  type WorkKindContext,
} from "@/lib/work-kind/work-kind-model";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { PULL_REFRESH_EVENT } from "@/lib/app-shell/shell-ux-model";
import { isClosedStatus } from "@/lib/work-item-status";
import type { CompleteTaskHandlers } from "@/components/complete-task/use-complete-task";
import { useOnParentClosed } from "@/components/parent-close/parent-close-store";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";

// Tab "My Tasks" của Calendar (?view=tasks, client — OGS-56): 3 thẻ đếm (bấm = lọc, bấm lại = bỏ lọc) · phạm vi xem (Của tôi / Team /
// Toàn công ty — theo tài khoản, server kiểm quyền) · bộ lọc Hạn / Dự án / Khách hàng / Trạng thái · bảng việc xếp theo hạn · cột phải
// (lịch hôm nay, hạn 7 ngày tới, thông báo mới) · drawer chi tiết. Phạm vi + bộ lọc lưu trong trình duyệt (localStorage).
// Dữ liệu: src/lib/my-work.ts (+ my-work-scope.ts, my-work-side.ts) · đổi phạm vi: getMyTasks (src/actions/my-tasks.ts).
// Điện thoại (< md, OGS-64): MyTasksMobile — 3 tab, mỗi lần 1 tab, thẻ việc + "Mở việc" → Chi tiết việc toàn khung
// (MyTaskMobileDetail) thay cho drawer. Bản máy tính ẩn ở khung hẹp (và ngược lại) — chung dữ liệu / tải lại / phạm vi.
// Nút "Hoàn thành" 1 chạm (OGS-136) trên thẻ / dòng / chi tiết: Xong → thẻ biến ngay khỏi danh sách (ẩn tại chỗ rồi tải lại);
// Hoàn tác → hiện lại; thiếu minh chứng → mở chi tiết việc.
// OGS-151: 3 tab (máy tính + điện thoại) — Việc của tôi (task của người, không gồm Deal; thẻ đếm, phạm vi, bộ chuyển Người / Agent, bộ
// lọc chỉ ở tab này) · Deal tôi phụ trách (bấm = mở Deal ở hồ sơ khách) · AI cần tôi xử lý (chỉ Admin hệ thống — data.ai khác null).
// Tab mặc định: Việc của tôi (không lưu).
// OGS-173: tab Việc của tôi = kế hoạch Ngày (mặc định — dòng việc cũ + nhóm "Chưa có hạn") / Tuần (7 cột T2 → CN) / Tháng (lịch, bấm ô →
// Ngày), có khoảng trước / sau · 4 ô lọc Tất cả / Chưa xong / Hoàn thành / Quá hạn (có số) thay 3 thẻ cũ · lọc P0–P2 + Không gian ·
// thanh tiến độ. Đổi chế độ / ngày / phạm vi → tải lại theo khoảng ngày (getMyTasks); ô lọc / ưu tiên / Không gian lọc ở client
// (my-work-plan-model.ts — cùng luật với GET /api/v1/tasks). Lựa chọn lưu trên URL (?plan=&date=&status=&priority=&ws=&scope=) +
// localStorage (trừ ngày). Bộ lọc Hạn / Dự án / Khách / Trạng thái cũ bỏ (chế độ xem + ô lọc thay thế).
// OGS-187 (Mockup V6.3 tab Công việc): bố cục 3 cột — trái: lịch tháng nhỏ + "Không gian công việc" · giữa: như trên · phải: 3 thẻ cũ
// (rộng < 1280px: cột phải xuống dưới cột giữa). Chế độ Ngày nhóm việc theo Không gian (thẻ viền trái màu, đã xong/tổng, nút + mở form Tạo
// việc điền sẵn Không gian / khách), dòng việc gọn có nhãn. Ô "Tìm việc..." lọc danh sách + 4 ô số + tiến độ (không lọc cột Không gian /
// chấm lịch). Bấm dòng Không gian = ô lọc Không gian + ô lọc 4 ô về Tất cả. Bỏ tab Deal. Điện thoại: rộng ≤ 900px (gồm máy tính bảng
// 768–900px) — 1 cột, ẩn lịch nhỏ, Không gian thành chip cuộn ngang, 4 ô số 2×2, ô tìm rộng hết màn, cột phải sau danh sách.
// OGS-179: nút "Chờ tôi duyệt" (CEO / Quản trị / Manager — `canApprove`) ở đầu tab Việc của tôi, máy tính lẫn điện thoại; việc chờ tôi
// duyệt không còn trộn vào kế hoạch (src/lib/my-work.ts). OGS-323: thêm dòng Duyệt mã — người khác thấy nút / chip khi có ít nhất 1 dòng.
// OGS-189: ô tick trên dòng / thẻ việc (thay nút Hoàn thành 1 chạm) · nút ⋯ → tấm sửa nhanh (Trạng thái, Ưu tiên, Ngày, Dời sang ngày mai,
// Mở chi tiết) · OGS-313: ô Quick Add 1 dòng ở đầu màn (máy tính), nút + của nhóm Không gian / nút + điện thoại → form gọn Quick Add
// (my-task-quick-create.tsx — tự đứng, lưu cả việc Khách · Nhãn). Đổi trạng thái → đổi tại chỗ (statusOverride) để 4 ô số / tiến độ / số Không gian đổi ngay, rồi tải lại.
// OGS-270: 6 ô lọc (+ Đã hủy, Đã lưu trữ; Tất cả không gồm 2 nhóm này) · Lưu trữ / Bỏ lưu trữ (riêng người xem) và Xoá (theo quyền, hộp xác
// nhận) — trượt trái trên thẻ điện thoại (my-task-swipe.tsx) + tấm ⋯. Lưu trữ đổi tại chỗ (archiveOverride: thẻ biến ngay, lỗi thì trở lại),
// xoá xong ẩn ngay (removedKeys) rồi tải lại; lỗi (đang chạy dây chuyền AI…) → báo lỗi, thẻ còn nguyên.
// OGS-278 (chỉ điện thoại ≤ 900px; máy tính giữ nguyên): đầu trang chỉ còn hàng chip có số (Hôm nay · Trễ hạn · Chờ tôi duyệt · Tất cả ·
// AI cần tôi — thay hàng tab Việc / AI và nút Chờ tôi duyệt) + ô tìm + nút Lọc (tấm kéo lên: Phạm vi · Người / AI · Dự án · Ưu tiên ·
// Không gian · Trạng thái). Bỏ nút Việc mới (dùng nút + chung của app), Ngày / Tuần / Tháng + chuyển ngày, 6 ô số, Tiến độ. Danh sách
// phẳng 1 dòng / việc, mặc định ẩn Xong / Huỷ / Lưu trữ (luật: src/lib/my-work-mobile-model.ts); Lịch hôm nay thu gọn dưới danh sách.
// Điện thoại luôn tải Ngày của hôm nay (đủ mọi việc chưa xong — src/lib/my-work.ts); ?plan=week|month trên URL bị bỏ qua.
// OGS-306: dòng việc điện thoại thành component dùng chung (src/components/task-row) với các danh sách việc của trang Khách / Nhãn / Dự án;
// trượt trái (điện thoại) và menu ⋯ (dòng máy tính) cùng có Sửa (tấm sửa nhanh) / Lưu trữ / Xoá.
// OGS-294: thanh tab luôn hiện (cả người chỉ có Việc của tôi) vì có thêm tab "Lịch" (link sang /calendar — màn W14); điện thoại (≤ 900px)
// thanh chỉ có Việc của tôi · Lịch, nằm trên hàng chip. ?section=ai mở thẳng tab AI (link từ tab Lịch);
// OGS-380: ?section=approvals mở Hộp xử lý lọc Chờ duyệt (link «Chờ tôi duyệt» từ Tổng quan CEO).
// OGS-311: "Đang chờ" — việc tới ngày follow-up vào Hôm nay (Ngày của hôm nay / chip Hôm nay) kèm nhãn "Follow-up"; nút lọc "Chờ người khác"
// (máy tính: hàng lọc; điện thoại: tấm Lọc + chip đang lọc) — lưu như bộ lọc khác (?wait=1). Luật: src/lib/work-waiting-model.ts.
// OGS-309: phạm vi Nhóm / Toàn công ty có "Nhóm theo" Khối · PIC · Brand/Client (luật: src/lib/my-work-group-model.ts; nút + khối:
// my-work-blocks.tsx). Máy tính: nút cạnh phạm vi, chỉ chế độ Ngày — Khối giữ nguyên SpaceGroupCard + "Chưa có hạn"; PIC / Brand-Client vẽ
// khối thu gọn được (việc chưa có hạn nằm cuối khối). Điện thoại: mục "Nhóm theo" trong tấm Lọc, danh sách chia khối (cả Khối). Lựa chọn
// lưu cùng bộ lọc (URL ?groupBy= + trình duyệt); đổi kiểu không đụng bộ lọc / kỳ / phạm vi. Của tôi: không có nút, giữ như cũ.
// OGS-316: chế độ "Workload" — mục cuối của "Nhóm theo" (máy tính: ô chọn ở hàng công cụ V3; điện thoại: tấm Lọc), chỉ phạm vi Team /
// Toàn công ty: thay thẻ số + danh sách bằng bảng (máy tính, rộng hết trang) /
// thẻ (điện thoại) 4 số theo PIC + kỳ Tuần / Tháng riêng (my-work-workload.tsx). Lưu trên URL ?mode=workload (+ ?wlp=&wld=&wlu=&wlm=).
// Bấm 1 kiểu Nhóm theo / về Của tôi → tắt Workload.

// OGS-310: chế độ "Focus" (Daily Focus) — máy tính: nút sau Ngày / Tuần / Tháng; điện thoại: chip "Focus" sau Tất cả. Không phải mặc định;
// nhớ như chế độ khác (URL ?plan=focus + trình duyệt). Luôn tải Ngày của hôm nay ở phạm vi Của tôi (planLoadOf) và chỉ lấy việc người xem là
// Người làm (luật nhóm: src/lib/my-work-focus-model.ts; giao diện: my-work-focus.tsx). Ở Focus ẩn ô số / lọc / tiến độ / phạm vi / cột Không
// gian (Focus không lọc). Tick Done: việc rời nhóm ngay nhờ đổi trạng thái tại chỗ (statusOverride ghi kèm lúc tick → vào "Đã xong hôm nay"),
// rồi tải lại (máy chủ trả việc đã xong kèm ngày hoàn thành → không quay lại nhóm).

// OGS-315 (làm gọn): máy tính — Ưu tiên, Chờ người khác, Việc Dev/Agent (thay bộ chuyển Người / Agent), Nhóm theo gom vào 1 nút "Lọc (n)"
// có khung mở ra (my-work-filter.tsx); bỏ ô Không gian ở hàng lọc (cột trái + ?ws= vẫn lọc). Hàng lọc còn: 6 ô trạng thái · ô tìm · nút Lọc;
// Ngày / Tuần / Tháng / Focus + Phạm vi ở đầu màn. Việc Dev/Agent (space phát triển hoặc người làm agent — work-kind-model.ts) mặc định ẩn
// với mọi người (lựa chọn đã lưu / ?kind= vẫn thắng), bật lên thì nằm ở khối OS như cũ. Ô "Tất cả": việc mở trên, việc xong gom vào dòng
// "Đã xong (N)" gập sẵn cuối khối (my-work-blocks-model.ts). Điện thoại: tấm Lọc giữ đủ mục (cả Không gian), nút Lọc có số
// (my-work-filter-model.ts — chung luật đếm với máy tính). Cột phải: thông báo tối đa 3 dòng + "Xem thêm", 0 chưa đọc → gập.

// OGS-318 (Master Prompt V3 — PR 1/4, máy tính > 900px): trang Công việc chỉ còn 2 tab Công việc · Hộp xử lý (gộp Chờ tôi duyệt + AI cần tôi xử
// lý, ai cũng thấy, có số) + nút "Việc mới" (form gọn Quick Add). Tab Công việc: thanh trên ‹ › khoảng + Hôm nay · Ngày / Tuần / Tháng · phạm vi;
// 4 thẻ Chưa xong / Quá hạn / Đang chờ / Hoàn thành (bấm = lọc bảng, bấm lại = bỏ lọc; mặc định Chưa xong); hàng công cụ ô tìm không dấu ·
// Nhóm theo (PIC mặc định · Brand · Khách · Dự án · Không gian · Không nhóm) · Bộ lọc (Không gian · Ưu tiên · Đang chờ · Việc Dev/Agent) +
// Đặt lại · Danh sách / Lịch; tiến độ kỳ; bảng 1 dòng / việc đúng 7 cột (work-v3.tsx), khối cuối "Chưa có hạn". Bỏ ở máy tính: cột phải,
// cột Không gian, 6 ô trạng thái, Focus, ô Quick Add 1 dòng, "Hoàn thành gần đây", menu ⋯ trên dòng (sửa / lưu trữ / xoá trong chi tiết việc
// và trên điện thoại). Thẻ + chế độ lưu trên URL (?card=&mode=) + trình duyệt. Điện thoại giữ màn cũ tới PR 4. Luật: my-work-v3-model.ts.
// OGS-307: "Tất cả" chia 4 khối FIN → Client → People → OS (luật Không gian OGS-243, xếp quá hạn → hạn gần → xa → không hạn; khối trống ẩn —
// my-work-blocks-model.ts), vẽ bằng danh sách khối chung (WorkBlockList). Điện thoại: chip "Tất cả". Máy tính: chế độ Ngày + ô "Tất cả", thay
// các nhóm theo Không gian + nhóm "Chưa có hạn" (việc chưa có hạn nằm cuối khối); khối Client ghi tên khách trên dòng; việc xong vẫn gom vào
// "Đã xong (N)" cuối khối (OGS-315). Chỉ khi đang nhóm theo Khối (phạm vi Của tôi, hoặc Nhóm / Toàn công ty chọn Khối) — PIC / Brand-Client
// giữ khối riêng. Gập / mở chung cho 2 bản, lưu trong trình duyệt. Chip / ô khác, Tuần / Tháng / Focus, tab Lịch > Việc không đổi.

// OGS-350 (máy tính): chế độ Lịch Ngày / Tuần / Tháng mới (work-v3-calendar.tsx) — chip họp Google Calendar của CHÍNH người xem (mọi phạm
// vi) xếp trước chip việc; bấm chỗ trống trong ô ngày → form Tạo việc (Ngày làm = ngày đó). Cột trái: chấm lịch nhỏ gồm cả ngày có họp
// Google + khối "Lịch ngày đã chọn" (họp Google của ngày đang chọn — chế độ Lịch: ngày bấm trên lịch nhỏ, còn lại ngày mốc; nút "Xem lịch" → Lịch · Ngày). Họp Google đọc theo tháng
// (use-google-months.ts — dùng lại getGoogleCalendarEvents của Lịch W14, đã bỏ sự kiện OS tự đẩy sang), ghép với việc ở client
// (my-work-google-model.ts). Chưa kết nối / hết hạn → nhắc + nút Kết nối ở khối "Lịch ngày đã chọn"; việc OS vẫn hiện như cũ.

// OGS-351 (Công việc V3 · PR 4 — mockup My Task Studio): điện thoại (≤ 900px) dùng CHUNG trang V3 với máy tính — bỏ màn riêng của OGS-278
// (hàng chip Hôm nay · Trễ hạn · Chờ tôi duyệt · Tất cả · Focus · AI cần tôi, danh sách thẻ, trượt trái Sửa / Lưu trữ / Xoá, tấm Lọc kéo lên,
// Lịch hôm nay thu gọn, thanh tab Việc của tôi · Lịch) và chế độ Focus (OGS-310: link cũ ?plan=focus / lựa chọn đã lưu → Ngày, không báo).
// Điện thoại: 2 tab Công việc · Hộp xử lý (bộ đếm) + "＋ Việc mới" xếp dọc · ẩn cột trái (lịch nhỏ, Lịch ngày đã chọn, Nguyên tắc) · thanh ngày
// giãn hết hàng (‹ › 2 đầu) · Ngày / Tuần / Tháng · phạm vi · 4 thẻ số 2 cột · ô tìm cả hàng · nút "☷ Bộ lọc" mở / đóng khối lọc 2 cột (Nhóm
// theo · Không gian · Ưu tiên · Đang chờ · Việc Dev/Agent — thay nút Nhóm theo + khung Bộ lọc của máy tính) · Danh sách / Lịch / Kanban ·
// bảng 7 cột cuộn ngang trong khung (ô tick to, ô tick + Tên việc đứng yên). Điện thoại tải đúng kỳ đang chọn như máy tính (planLoadOf).
// Bấm việc → Chi tiết việc toàn khung (MyTaskMobileDetail) như cũ; Workload → thẻ theo PIC. Hộp xử lý giống máy tính, thẻ xếp dọc.

// OGS-334: "Sắp xếp: Theo hạn / Tự xếp" (chế độ Danh sách — máy tính: hàng công cụ cạnh Nhóm theo; điện thoại: khối Bộ lọc). Lựa chọn lưu
// theo từng người (cột user.my_work_sort — actions/my-work-order.ts setMyWorkSort; tải cùng dữ liệu: data.sort). Tự xếp: bảng có tay nắm,
// kéo trong từng khối → đổi tại chỗ (orderOverride) rồi lưu (saveMyWorkOrder); lỗi → dòng về chỗ cũ + "Không lưu được thứ tự, thử lại."
// Thứ tự riêng từng người: data.myOrder. Luật: src/lib/my-work-order-model.ts.
// OGS-364: thứ tự + kiểu khối theo mockup My Task Studio — đầu trang (mô tả · Việc mới; điện thoại: Việc mới dưới tab) → tab → khung thanh kỳ
// (datebar · Ngày / Tuần / Tháng · phạm vi) → 4 thẻ số → khung chính (ô tìm · Nhóm theo · ☷ Bộ lọc · Danh sách / Lịch / Kanban → dải Bộ lọc
// ẩn / hiện → Tiến độ → bảng / Kanban / Lịch → chân khung). Bộ lọc máy tính và điện thoại cùng là dải .filters (4 cột / 2 cột), không còn
// khung nổi. Số đo: work-v3-style.ts. Khối không hạn tên «Chưa có hạn».

const MOBILE_QUERY = MY_WORK_MOBILE_QUERY;
/** OGS-316: ?mode=workload — đang ở chế độ Workload. */
const WORKLOAD_MODE_PARAM = "mode";
const WORKLOAD_MODE = "workload";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const PRIMARY_BUTTON = `inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 ${FOCUS_RING}`;

type LoadState = { status: "ready" } | { status: "loading" } | { status: "error"; message: string };

/** Kế hoạch đang xem (OGS-173) — chế độ + ngày mốc + bộ lọc + phạm vi. */
export interface MyPlanInitial {
  view: MyWorkView;
  date: Ymd;
  filters: PlanFilters;
  scope: MyWorkScope;
  /** URL đã ghi trạng thái màn (khi đó không lấy lựa chọn đã lưu đè lên). */
  fromUrl: boolean;
  /** OGS-309: "Nhóm theo" đọc từ URL. Thiếu = Khối. */
  groupBy?: MyWorkGroupBy;
}

function readPrefs(scopes: readonly MyWorkScope[]): MyPlanPrefs {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(MY_PLAN_PREFS_KEY) ?? "null");
    const prefs = parsePlanPrefs(raw, scopes);
    // OGS-351: lựa chọn Focus đã lưu (bản cũ) → ghi lại thành Ngày (xoá lựa chọn cũ).
    if (hasLegacyFocusPrefs(raw)) writePrefs(prefs);
    return prefs;
  } catch {
    return parsePlanPrefs(null, scopes);
  }
}

function writePrefs(prefs: MyPlanPrefs) {
  try {
    // OGS-330: lọc ưu tiên không lưu — mở lại trang luôn bật đủ P0 / P1 / P2.
    window.localStorage.setItem(MY_PLAN_PREFS_KEY, JSON.stringify(planPrefsToSave(prefs)));
  } catch {
    // Chặn lưu (chế độ riêng tư…) → chỉ nhớ trên URL.
  }
}

/**
 * Đổi URL tại chỗ (không tải lại trang, không thêm lịch sử). Truyền `null` (KHÔNG truyền window.history.state): state có cờ nội bộ
 * `__NA` của Next.js → router bỏ qua, không ghi nhận URL mới → sau server action (tick Done…) router ghi đè lại URL cũ (OGS-310).
 */
function replaceUrl(url: URL) {
  window.history.replaceState(null, "", url);
}

/** Ghi trạng thái màn lên URL (không tải lại trang, không thêm lịch sử). */
function writeUrl(state: { view: MyWorkView; date: Ymd; today: Ymd; filters: PlanFilters; scope: MyWorkScope; groupBy: MyWorkGroupBy }) {
  const url = new URL(window.location.href);
  url.search = writePlanParams(url.searchParams, state).toString();
  if (url.href !== window.location.href) replaceUrl(url);
}

function EmptyState({ onCreate, view }: { onCreate: () => void; view: PlanView }) {
  const t = useTranslations("components.myTasks.myTasksView");
  const tPlan = useTranslations("components.myTasks.myWorkPlan");
  return (
    <ScreenEmpty
      icon={<CheckCircle2 size={22} className="text-emerald-600" />}
      title={view === "day" ? tPlan("khongCoViecNgay") : view === "week" ? tPlan("khongCoViecTuan") : tPlan("khongCoViecThang")}
      hint={t("viecDuocGiaoChoBan")}
      action={
        <button type="button" onClick={onCreate} aria-haspopup="dialog" className={PRIMARY_BUTTON}>
          <Plus size={15} aria-hidden />
          {t("taoViec")}
        </button>
      }
    />
  );
}

interface MyTasksViewProps {
  initialData: MyWorkData;
  /** Phạm vi tài khoản được xem (server tính — Nhân viên chỉ "mine"). */
  scopes: readonly MyWorkScope[];
  /** OGS-118: bộ chuyển Người / Agent AI / Tất cả. */
  workKind?: WorkKindContext | null;
  /**
   * OGS-141: người xem có quyền "Xem tất cả việc" (Admin / CEO) — phạm vi Toàn công ty có link "Mở Tất cả việc". `readOnlyOpen` = mở việc
   * ở phạm vi Toàn công ty bằng trang chỉ xem (/all-work/<id>) thay cho panel (người xem không là thành viên mọi space).
   */
  allWork?: { readOnlyOpen: boolean } | null;
  /** OGS-173: kế hoạch đọc từ URL trên server (chế độ, ngày, bộ lọc, phạm vi). */
  initialPlan?: MyPlanInitial;
  /**
   * OGS-294: tab mở đầu (?section=ai — bấm "AI cần tôi xử lý" từ tab Lịch) → tab Hộp xử lý, lọc AI cần xử lý. OGS-380: ?section=approvals
   * (link «Chờ tôi duyệt» từ Tổng quan CEO) → Hộp xử lý, lọc Chờ duyệt. Không có → Công việc.
   */
  initialSection?: MyWorkStart;
  /** OGS-318: thẻ đang lọc + chế độ xem đọc từ URL (?card=&mode=) trên server. */
  initialV3?: Partial<V3Prefs>;
  /** OGS-364: dòng mô tả trang — máy tính đặt trong hàng đầu trang (.hero của mockup) cạnh nút Việc mới. */
  intro?: ReactNode;
  /**
   * OGS-342: mở từ Tab 5 Hiệu suất công việc (link có tham số CEO) — `initialData` đã là đúng danh sách tạo nên số trên tab. Màn hiện chip
   * «Lọc từ CEO · Xoá lọc», không theo kỳ / lựa chọn đã lưu, không lọc Người / Agent (máy chủ đã chỉ lấy việc Người).
   */
  ceoLink?: CeoLinkView | null;
}

function readV3Prefs(): V3Prefs {
  try {
    return parseV3Prefs(JSON.parse(window.localStorage.getItem(V3_PREFS_KEY) ?? "null"));
  } catch {
    return DEFAULT_V3_PREFS;
  }
}

function writeV3Prefs(prefs: V3Prefs) {
  try {
    window.localStorage.setItem(V3_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Chặn lưu → chỉ nhớ trên URL.
  }
}

/** Người làm của việc — phân loại Người / Agent AI (OGS-118). */
const entryAssigneeId = (e: MyWorkEntry) => e.assignee?.id;
/** OGS-315: mã space của việc — việc ở space phát triển là "Việc Dev/Agent". */
const entrySpaceKey = (e: MyWorkEntry) => e.space.key;

/** Link "Mở Tất cả việc" ở phạm vi Toàn công ty (OGS-141). */
function AllWorkLink({ className }: { className?: string }) {
  const t = useTranslations("components.myTasks.myTasksView");
  return (
    <Link href={ALL_WORK_PATH} className={className} data-open-all-work>
      {t("moTatCaViec")}
      <ArrowRight size={14} aria-hidden />
    </Link>
  );
}

export function MyTasksView({
  initialData,
  scopes,
  workKind = null,
  allWork = null,
  initialPlan,
  initialSection = "tasks",
  initialV3,
  intro,
  ceoLink = null,
}: MyTasksViewProps) {
  const tMyWorkFormat = useTranslations("components.myTasks.myWorkFormat");
  const tWorkV3 = useTranslations("components.myTasks.workV3");
  const t = useTranslations("components.myTasks.myTasksView");
  const tPlan = useTranslations("components.myTasks.myWorkPlan");
  const tFilter = useTranslations("components.myTasks.myWorkFilter");
  const [data, setData] = useState<MyWorkData>(initialData);
  const [scope, setScope] = useState<MyWorkScope>(initialData.scope);
  const [view, setView] = useState<MyWorkView>(initialPlan?.view ?? initialData.plan?.view ?? "day");
  const [anchor, setAnchor] = useState<Ymd>(initialPlan?.date ?? initialData.plan?.from ?? initialData.today);
  const [filters, setFilters] = useState<PlanFilters>(initialPlan?.filters ?? DEFAULT_PLAN_FILTERS);
  /** OGS-309: "Nhóm theo" · khối đang thu gọn (khoá khối — không lưu). */
  const [groupBy, setGroupBy] = useState<MyWorkGroupBy>(initialPlan?.groupBy ?? DEFAULT_GROUP_BY);
  const [collapsedBlocks, setCollapsedBlocks] = useState<ReadonlySet<string>>(new Set());
  /** OGS-316: chế độ Workload (chỉ có hiệu lực ở phạm vi Team / Toàn công ty — workloadScope). */
  const [workload, setWorkload] = useState(false);
  const [load, setLoad] = useState<LoadState>({ status: "ready" });
  const [opened, setOpened] = useState<MyWorkEntry | null>(null);
  // Máy tính: panel chi tiết gắn bên phải (2 cột) → tạm ẩn cột trái cho bảng đủ rộng.
  const wide = useMediaQuery("(min-width: 1024px)", false);
  /** OGS-313: form gọn Quick Add (gợi ý nơi lưu) — null = đóng. */
  const [quickCreate, setQuickCreate] = useState<QuickSpaceHint | null>(null);
  /** OGS-350: form Tạo việc mở từ ô ngày của Lịch — Ngày làm điền sẵn ngày này. null = mở từ nút khác. */
  const [createDay, setCreateDay] = useState<Ymd | null>(null);
  /** OGS-189: trạng thái vừa đổi tại chỗ (entryKey → trạng thái + lúc đổi) trong lúc chờ tải lại — 4 thẻ số / tiến độ đổi ngay. */
  const [statusOverride, setStatusOverride] = useState<ReadonlyMap<string, { status: WorkItemStatus; at: string }>>(new Map());
  /** Ô "Tìm việc..." (không lưu). */
  const [search, setSearch] = useState("");
  /** Tháng đang xem của lịch nhỏ (ngày 1) — ‹ › chỉ đổi tháng này. */
  const [calMonth, setCalMonth] = useState<Ymd>(monthStart(initialPlan?.date ?? initialData.plan?.from ?? initialData.today));
  const [marks, setMarks] = useState<MyTaskDayMarks | null>(null);
  /** OGS-318: tab Công việc · Hộp xử lý · lọc Hộp xử lý · thẻ đang lọc bảng · Danh sách / Lịch / Kanban. */
  const [section, setSection] = useState<WorkPageSection>(initialSection === "tasks" ? "tasks" : "inbox");
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>(initialSection === "tasks" ? "all" : initialSection);
  /** OGS-342: bộ lọc "Lọc từ CEO" đang áp (null = trang thường). Đang lọc thì mở thẻ "Mọi việc" để đủ danh sách. */
  const [ceo, setCeo] = useState<CeoLinkView | null>(ceoLink);
  const ceoRef = useRef(ceo);
  useEffect(() => {
    ceoRef.current = ceo;
  });
  const openedFromCeoRef = useRef(ceoLink !== null);
  const [card, setCard] = useState<V3CardFilter>(ceoLink ? "all" : (initialV3?.card ?? DEFAULT_V3_PREFS.card));
  const [mode, setMode] = useState<V3Mode>(initialV3?.mode ?? DEFAULT_V3_PREFS.mode);
  /** OGS-334: Sắp xếp Theo hạn / Tự xếp (lưu theo người — data.sort) · số thứ tự vừa kéo / vừa lưu, chưa có trong dữ liệu đã tải. */
  const [sort, setSort] = useState<MyWorkSort>(initialData.sort ?? DEFAULT_MY_WORK_SORT);
  const [orderOverride, setOrderOverride] = useState<ReadonlyMap<string, number>>(new Map());
  /** Việc vừa bấm Hoàn thành — ẩn ngay trong lúc chờ tải lại (entryKey). */
  const [completedKeys, setCompletedKeys] = useState<ReadonlySet<string>>(new Set());
  /** OGS-351 (điện thoại): khối Bộ lọc đang mở (bấm "☷ Bộ lọc"). Không lưu. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const requestRef = useRef(0);
  const today = data.today;
  const isMobile = useMediaQuery(MOBILE_QUERY, false);
  // OGS-376: điện thoại — bấm ☷ Bộ lọc trên hàng dính khi đang cuộn giữa danh sách → dải Bộ lọc nằm trên, khuất → cuộn lên cho dải hiện
  // ngay dưới hàng dính. Dải đã thấy (trang ở trên cùng) → không cuộn.
  useEffect(() => {
    if (!filtersOpen) return;
    const strip = document.getElementById(filtersId);
    const bar = strip?.closest("[data-work-main]")?.querySelector<HTMLElement>("[data-work-toolbar-sticky]");
    if (!strip || !bar || getComputedStyle(bar).position !== "sticky") return;
    const gap = strip.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
    if (gap >= 0) return;
    const scroller = strip.closest("main");
    if (scroller) scroller.scrollBy({ top: gap, behavior: "smooth" });
    else window.scrollBy({ top: gap, behavior: "smooth" });
  }, [filtersOpen, filtersId]);

  /** Tải phạm vi + kế hoạch. quiet = giữ danh sách đang hiện trong lúc tải (sau khi đổi trạng thái / tạo việc). */
  const fetchPlan = useCallback((next: { scope: MyWorkScope; view: PlanView; from: Ymd }, quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setLoad({ status: "loading" });
    getMyTasks(next)
      .then((loaded) => {
        if (request !== requestRef.current) return;
        setData(loaded);
        // OGS-334: bỏ số thứ tự tại chỗ đã có trong dữ liệu mới (giữ số vừa kéo mà bản tải này chưa kịp có).
        setOrderOverride((current) => {
          const loadedOrder = loaded.myOrder ?? {};
          const next = new Map([...current].filter(([key, value]) => loadedOrder[key] !== value));
          return next.size === current.size ? current : next;
        });
        setCompletedKeys(new Set());
        setStatusOverride(new Map());
        setLoad({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        const message = actionErrorMessage(err, t("daCoLoiKhiTai"));
        if (quiet) toast.error(message);
        else setLoad({ status: "error", message });
      });
  }, [t]);

  /** OGS-342: tải lại danh sách "Lọc từ CEO" theo tham số đang có trên URL. Hết tham số hợp lệ → bỏ chip (giữ danh sách đang hiện). */
  const fetchCeo = useCallback((quiet = false) => {
    const request = ++requestRef.current;
    if (!quiet) setLoad({ status: "loading" });
    getCeoLinkedTasks({ query: window.location.search })
      .then((loaded) => {
        if (request !== requestRef.current) return;
        if (loaded) {
          const { data: next, ...view } = loaded;
          setData(next);
          setCeo(view);
        } else setCeo(null);
        setCompletedKeys(new Set());
        setStatusOverride(new Map());
        setLoad({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (request !== requestRef.current) return;
        const message = actionErrorMessage(err, t("daCoLoiKhiTai"));
        if (quiet) toast.error(message);
        else setLoad({ status: "error", message });
      });
  }, [t]);

  /** OGS-342: bỏ bộ lọc CEO — xoá mọi tham số CEO khỏi URL (không tải lại trang). */
  const exitCeo = useCallback(() => {
    setCeo(null);
    const url = new URL(window.location.href);
    url.search = withoutCeoLink(url.searchParams).toString();
    if (url.href !== window.location.href) replaceUrl(url);
  }, []);

  // Đọc lựa chọn sau khi gắn vào trang (server không có localStorage → tránh lệch HTML lúc hydrate): URL thắng; URL chưa ghi gì →
  // lấy lựa chọn đã lưu. Khác dữ liệu server đã tải (chế độ / phạm vi) → tải lại. CHỈ 1 lần: đổi VI | EN (router.refresh) đổi `t` /
  // `scopes` / initialData — chạy lại sẽ đè bộ lọc + chế độ đang chọn và tải lại cả kế hoạch (OGS-167).
  const prefsLoadedRef = useRef(false);
  useEffect(() => {
    if (prefsLoadedRef.current) return;
    prefsLoadedRef.current = true;
    // OGS-342: mở bằng link "Lọc từ CEO" → giữ đúng danh sách máy chủ đã chọn (không lấy lựa chọn đã lưu / kỳ đè lên).
    if (openedFromCeoRef.current) return;
    const saved = readPrefs(scopes);
    const params = new URLSearchParams(window.location.search);
    const url = planStateFromParams((name) => params.get(name));
    const merged = initialPlan?.fromUrl ? mergePlanState(url, saved, scopes) : saved;
    const date = url.date ?? initialData.plan?.from ?? initialData.today;
    const v3Url = v3StateFromParams((name) => params.get(name));
    const v3Saved = readV3Prefs();
    const v3 = initialPlan?.fromUrl || Object.keys(v3Url).length > 0 ? { ...v3Saved, ...v3Url } : v3Saved;
    setCard(v3.card);
    setMode(v3.mode);
    const want = planLoadOf({ view: merged.view, date, scope: merged.scope });
    setScope(merged.scope);
    setView(merged.view);
    setGroupBy(merged.groupBy);
    setWorkload(params.get(WORKLOAD_MODE_PARAM) === WORKLOAD_MODE);
    setAnchor(date);
    setCalMonth(monthStart(date));
    // Bộ lọc khách đã lưu của tài khoản khác cùng máy (ngoài quyền người đang xem) → về Mọi không gian.
    const nextFilters = { ...merged.filters, workspace: knownSpaceFilter(merged.filters.workspace, initialData.spaces) };
    setFilters(nextFilters);
    // OGS-351: link cũ ?plan=focus → Ngày (đã đọc thành Ngày) — sửa luôn URL, không báo gì.
    if (params.get("plan") === LEGACY_FOCUS_VIEW) {
      writeUrl({ view: merged.view, date, today: initialData.today, filters: nextFilters, scope: merged.scope, groupBy: merged.groupBy });
    }
    const loadedPlan = initialData.plan;
    const sameRange = loadedPlan && planRange(loadedPlan.view, loadedPlan.from).start === planRange(want.view, want.from).start && loadedPlan.view === want.view;
    if (want.scope !== initialData.scope || !sameRange) fetchPlan(want);
  }, [scopes, initialData, initialPlan?.fromUrl, fetchPlan]);

  // Lưu lựa chọn: URL (chế độ, ngày, bộ lọc, phạm vi) + trình duyệt (trừ ngày — quay lại sau vẫn mở hôm nay).
  const persist = useCallback(
    (next: { view: MyWorkView; date: Ymd; filters: PlanFilters; scope: MyWorkScope; groupBy: MyWorkGroupBy }) => {
      writePrefs({ scope: next.scope, view: next.view, filters: next.filters, groupBy: next.groupBy });
      writeUrl({ ...next, today });
    },
    [today],
  );
  const persistRef = useRef(persist);
  useEffect(() => {
    persistRef.current = persist;
  });
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    persistRef.current({ view, date: anchor, filters, scope, groupBy });
  }, [view, anchor, filters, scope, groupBy]);
  // OGS-318: thẻ đang lọc + Danh sách / Lịch — URL (?card=&mode=) + trình duyệt.
  const firstV3Render = useRef(true);
  useEffect(() => {
    if (firstV3Render.current) {
      firstV3Render.current = false;
      return;
    }
    const prefs = { card, mode };
    writeV3Prefs(prefs);
    const url = new URL(window.location.href);
    url.search = writeV3Params(url.searchParams, prefs).toString();
    if (url.href !== window.location.href) replaceUrl(url);
  }, [card, mode]);

  /**
   * OGS-350: ngày của khối "Lịch ngày đã chọn" do bấm lịch nhỏ ở chế độ Lịch (null = theo ngày mốc). Đổi kỳ / chế độ
   * (goTo) thì về ngày mốc.
   */
  const [agendaPick, setAgendaPick] = useState<Ymd | null>(null);
  const goTo = useCallback(
    (next: { view?: MyWorkView; date?: Ymd; scope?: MyWorkScope }) => {
      const nv = next.view ?? view;
      const nd = next.date ?? anchor;
      const ns = next.scope ?? scope;
      // OGS-342: đổi kỳ / chế độ / phạm vi khi đang "Lọc từ CEO" = rời bộ lọc CEO, về trang thường.
      if (ceoRef.current) exitCeo();
      setView(nv);
      setAnchor(nd);
      setCalMonth(monthStart(nd));
      setScope(ns);
      setOpened(null);
      setAgendaPick(null);
      fetchPlan(planLoadOf({ view: nv, date: nd, scope: ns }));
    },
    [view, anchor, scope, fetchPlan, exitCeo],
  );
  /** OGS-342: nút Xoá lọc của chip «Lọc từ CEO» — về bộ lọc thường của kỳ / phạm vi đang chọn. */
  const clearCeo = useCallback(() => {
    exitCeo();
    setCard(readV3Prefs().card);
    fetchPlan(planLoadOf({ view, date: anchor, scope }));
  }, [exitCeo, fetchPlan, view, anchor, scope]);
  const changeScope = useCallback(
    (next: MyWorkScope) => {
      // OGS-316: về Của tôi → tắt Workload (quay lại Team / Toàn công ty không tự bật lại).
      if (next === "mine") setWorkload(false);
      goTo({ scope: next });
    },
    [goTo],
  );
  const changeView = useCallback((next: MyWorkView) => goTo({ view: next }), [goTo]);
  const step = useCallback((dir: -1 | 1) => goTo({ date: shiftAnchor(view, anchor, dir) }), [goTo, view, anchor]);
  const goToday = useCallback(() => goTo({ date: today }), [goTo, today]);
  const pickDay = useCallback((day: Ymd) => goTo({ view: "day", date: day }), [goTo]);
  const stepCalMonth = useCallback((dir: -1 | 1) => setCalMonth((m) => addMonths(m, dir)), []);
  /** OGS-309: đổi "Nhóm theo" — chỉ đổi cách chia khối, giữ nguyên bộ lọc / kỳ / phạm vi (không tải lại). OGS-316: tắt Workload. */
  const changeGroupBy = useCallback((next: MyWorkGroupBy) => {
    setGroupBy(next);
    setWorkload(false);
  }, []);
  // OGS-316: Workload chỉ ở phạm vi Team / Toàn công ty (người chỉ có Của tôi không thấy nút).
  const workloadScope = scope === "team" || scope === "company" ? scope : null;
  const workloadActive = workload && workloadScope !== null && canGroupBy(scope);
  const workloadOption = useMemo<WorkloadOption | null>(
    () => (workloadScope ? { active: workloadActive, onSelect: () => setWorkload(true) } : null),
    [workloadScope, workloadActive],
  );
  // Lưu chế độ Workload trên URL (?mode=workload); tắt thì bỏ cả khoá kỳ / số đang mở của Workload.
  const workloadUrlRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    if (workloadUrlRef.current === workloadActive) return;
    const first = workloadUrlRef.current === null;
    workloadUrlRef.current = workloadActive;
    if (first && !workloadActive) return;
    const url = new URL(window.location.href);
    if (workloadActive) url.searchParams.set(WORKLOAD_MODE_PARAM, WORKLOAD_MODE);
    else url.searchParams.delete(WORKLOAD_MODE_PARAM);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
    if (!workloadActive) clearWorkloadUrl();
  }, [workloadActive]);
  const toggleBlock = useCallback((key: string) => {
    setCollapsedBlocks((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  const reload = useCallback(
    (quiet = false) => (ceoRef.current ? fetchCeo(quiet) : fetchPlan(planLoadOf({ view, date: anchor, scope }), quiet)),
    [fetchCeo, fetchPlan, scope, view, anchor],
  );

  // OGS-118: bộ chuyển lọc trước mọi ô đếm / bộ lọc. OGS-315: "agent" ở trang này = Việc Dev/Agent (space phát triển hoặc người làm agent).
  const wk = useWorkKind(workKind, "my-tasks", null, data.entries, entryAssigneeId, entrySpaceKey);
  // OGS-191: link "Mở trong Công việc" của Tổng quan CEO đặt sẵn bộ chuyển qua ?kind=people|agent|all — đọc 1 lần sau khi gắn vào
  // trang, lưu như người tự chọn rồi bỏ khỏi URL (đổi bộ chuyển sau đó không bị URL đè). Không có tham số → giữ lựa chọn cũ.
  const urlKindReadRef = useRef(false);
  const setWorkKind = wk.setKind;
  useEffect(() => {
    if (urlKindReadRef.current) return;
    urlKindReadRef.current = true;
    const url = new URL(window.location.href);
    const fromUrl = parseAssigneeKind(url.searchParams.get(ASSIGNEE_KIND_PARAM));
    if (!url.searchParams.has(ASSIGNEE_KIND_PARAM)) return;
    if (fromUrl) setWorkKind(fromUrl);
    url.searchParams.delete(ASSIGNEE_KIND_PARAM);
    replaceUrl(url);
  }, [setWorkKind]);
  const kindCounts = useMemo(() => countByWorkKind(data.entries, wk.kindOf), [data.entries, wk.kindOf]);
  /** Việc đã tải + trạng thái đổi tại chỗ — chưa qua bộ chuyển Người / Agent. */
  const liveEntries = useMemo(
    () =>
      data.entries.map((e) => {
        const override = statusOverride.get(entryKey(e));
        const status = override?.status;
        if (!status || status === e.status) return e;
        // Vừa đóng tại chỗ → ngày hoàn thành = lúc bấm; vừa mở lại → bỏ ngày hoàn thành.
        const closedAt = isClosedStatus(status) ? (isClosedStatus(e.status) ? e.closedAt : override.at) : null;
        return { ...e, status, closedAt };
      }),
    [data.entries, statusOverride],
  );
  // OGS-342: "Lọc từ CEO" — máy chủ đã chỉ lấy việc Người theo hàm lọc chung của Tab 5 → không lọc thêm Người / Agent (số phải khớp tab).
  const ceoOn = ceo !== null;
  const entries = useMemo(
    () => (ceoOn ? liveEntries : filterByAssigneeKind(liveEntries, wk.kind, wk.kindOf)).filter((e) => !completedKeys.has(entryKey(e))),
    [ceoOn, liveEntries, wk.kind, wk.kindOf, completedKeys],
  );
  const now = useMemo(() => new Date(data.loadedAt), [data.loadedAt]);
  // Dữ liệu đang hiện là của chế độ / ngày nào (trong lúc tải chế độ mới vẫn giữ dữ liệu cũ).
  const shownView: PlanView = data.plan?.view ?? view;
  const shownAnchor = data.plan?.from ?? anchor;
  // OGS-315: khung Bộ lọc — mục Việc Dev/Agent chỉ hiện khi người xem có bộ chuyển (Admin, hoặc có việc Dev/Agent trong dữ liệu).
  const kindVisible = wk.enabled && wk.switchVisible;

  // ---------- OGS-318: trang Công việc V3 (máy tính + điện thoại — OGS-351) ----------
  // 4 thẻ + tiến độ + bảng: cùng 1 kết quả (my-work-v3-model.ts). Nhóm theo áp cho mọi phạm vi; Bộ lọc gồm Không gian · Ưu tiên · Đang chờ ·
  // Việc Dev/Agent (số trên nút = số mục khác mặc định).
  const v3 = useMemo(
    () => buildV3(entries, { view: shownView, anchor: shownAnchor, now, filters, search, card, pinned: ceoOn }),
    [entries, shownView, shownAnchor, now, filters, search, card, ceoOn],
  );
  // OGS-334: Tự xếp — trong mỗi khối việc đã kéo đứng trước theo thứ tự riêng của người xem, việc chưa kéo đứng sau (giữ thứ tự Theo hạn).
  const manualSort = sort === "manual";
  const orderRanks = useMemo(() => new Map([...Object.entries(data.myOrder ?? {}), ...orderOverride]), [data.myOrder, orderOverride]);
  const v3Blocks = useMemo(() => {
    const blocks = buildV3Blocks(v3, groupBy, { viewerId: data.viewerId, now });
    return manualSort ? blocks.map((b) => ({ ...b, rows: applyManualOrder(b.rows, entryKey, orderRanks) })) : blocks;
  }, [v3, groupBy, data.viewerId, now, manualSort, orderRanks]);
  const v3Rows = useMemo(() => v3.dated.filter((e) => matchesV3Card(e, card, now)), [v3, card, now]);
  // OGS-349: Kanban — cùng tập việc với Danh sách (việc trong kỳ + Chưa có ngày, đã lọc thẻ).
  const v3Kanban = useMemo(() => buildV3Kanban(v3, now), [v3, now]);
  const byDay = useMemo(() => groupByDay(v3Rows, v3.days), [v3Rows, v3.days]);
  const filterCount =
    countFilterPanel({ priorities: filters.priorities, waiting: filters.waiting, kind: kindVisible ? wk.kind : null, groupBy: null }) +
    (filters.workspace !== null ? 1 : 0);
  const filtered = filterCount > 0 || search.trim() !== "";
  /** "Đặt lại" (khung / khối Bộ lọc + cạnh nút): Không gian, Ưu tiên, Đang chờ, Việc Dev/Agent về mặc định. `withSearch` = xoá cả ô tìm. */
  const resetFilters = useCallback(
    (withSearch: boolean) => {
      setFilters((f) => ({ ...f, priorities: [], waiting: false, workspace: null }));
      if (withSearch) setSearch("");
      if (kindVisible) setWorkKind(DEFAULT_DEV_AGENT_KIND);
    },
    [kindVisible, setWorkKind],
  );

  // Chấm lịch nhỏ: tải theo phạm vi đã tải + tháng đang xem; tải lại khi dữ liệu kế hoạch tải lại (tạo / đổi việc). Điện thoại không có
  // lịch nhỏ (cột trái ẩn) → không tải.
  const marksRequestRef = useRef(0);
  useEffect(() => {
    if (isMobile) return;
    const request = ++marksRequestRef.current;
    getMyTaskDayMarks({ scope: data.scope, month: calMonth })
      .then((loaded) => {
        if (request === marksRequestRef.current) setMarks(loaded);
      })
      .catch(() => {
        // Chấm lịch chỉ là gợi ý — lỗi thì không có chấm, không chặn màn.
        if (request === marksRequestRef.current) setMarks({ month: calMonth, days: {} });
      });
  }, [data.scope, data.loadedAt, calMonth, isMobile]);
  const marked = useMemo(() => {
    const set = new Set<Ymd>();
    if (!marks || marks.month !== calMonth) return set;
    for (const [day, keys] of Object.entries(marks.days)) if (keys.some((k) => spaceKeyMatches(k, filters.workspace))) set.add(day);
    return set;
  }, [marks, calMonth, filters.workspace]);
  const marksLoad = marks && marks.month === calMonth ? "ready" : "loading";

  // ---------- OGS-350: họp Google Calendar của người xem ----------
  const tCal = useTranslations("components.myTasks.workV3.calendar");
  const googleViewRange = useMemo(() => planRange(shownView, shownAnchor), [shownView, shownAnchor]);
  const agendaDay = agendaPick && mode === "calendar" && agendaPick >= googleViewRange.start && agendaPick <= googleViewRange.end ? agendaPick : anchor;
  const googleMonths = useMemo(() => monthsToLoad(googleViewRange, [calMonth, anchor, agendaDay]), [googleViewRange, calMonth, anchor, agendaDay]);
  const google = useGoogleMonths(googleMonths, {
    // Tab Công việc. OGS-351: điện thoại chỉ tải ở chế độ Lịch (cột trái có Lịch ngày đã chọn bị ẩn).
    enabled: section === "tasks" && (!isMobile || mode === "calendar"),
    skipMedia: mode === "calendar" ? undefined : MOBILE_QUERY,
    refreshKey: data.loadedAt,
    errorText: tCal("loiGoogle"),
  });
  const googleAll = useMemo(() => combineGoogleMonths(googleMonths, google.states), [googleMonths, google.states]);
  // OGS-371: cuộc họp Ogs OS của người xem — cùng các tháng với họp Google; chỉ ở lịch / khối Lịch ngày đã chọn, không vào số việc.
  const meetings = useMeetingMonths(googleMonths, { enabled: section === "tasks" && (!isMobile || mode === "calendar"), refreshKey: data.loadedAt });
  const [openedMeeting, setOpenedMeeting] = useState<string | null>(null);
  const googleDays = useMemo(
    () => (googleMonths.length > 0 ? googleByDay(googleAll.events, { start: googleMonths[0], end: monthSpan(googleMonths[googleMonths.length - 1]).end }) : new Map<Ymd, GoogleDayEvent[]>()),
    [googleAll.events, googleMonths],
  );
  // Lưới Lịch: trạng thái của các tháng thuộc kỳ đang xem · khối "Lịch ngày đã chọn": của tháng chứa ngày đang chọn.
  const googleGridView = useMemo(() => combineGoogleMonths(monthsToLoad(googleViewRange), google.states).view, [googleViewRange, google.states]);
  const googleAgendaView = useMemo(() => combineGoogleMonths([monthStart(agendaDay)], google.states).view, [agendaDay, google.states]);
  const markedAll = useMemo(() => {
    const out = new Set(marked);
    for (const day of googleMarkedDays(googleDays, monthSpan(calMonth))) out.add(day);
    // OGS-371: ngày có cuộc họp cũng có chấm.
    const span = monthSpan(calMonth);
    for (const day of meetings.byDay.keys()) if (day >= span.start && day <= span.end) out.add(day);
    return out;
  }, [marked, googleDays, calMonth, meetings.byDay]);
  const tGoogle = useTranslations("components.calendar.w14.view");
  const googleConnect = useGoogleConnect({
    failText: tGoogle("chuaKetNoiDuoc"),
    onConnected: (email) => {
      toast.success(tGoogle("daKetNoiGoogle", { email }));
      google.retry();
    },
    onPopupClosed: google.retry,
  });

  const closeDrawer = useCallback(() => setOpened(null), []);
  const router = useRouter();
  // OGS-141: Toàn công ty của người xem không là thành viên mọi space → mở trang chỉ xem (panel cần quyền của space).
  const readOnlyOpen = scope === "company" && data.scope === "company" && allWork?.readOnlyOpen === true;
  const openEntry = useCallback((entry: MyWorkEntry) => {
    if (readOnlyOpen) {
      router.push(allWorkItemHref(entry.workItemId));
      return;
    }
    setOpened(entry);
  }, [readOnlyOpen, router]);

  // Kéo xuống để làm mới (điện thoại — OGS-74): tải lại, giữ dữ liệu đang hiện trong lúc tải.
  useEffect(() => {
    const onPull = () => reload(true);
    window.addEventListener(PULL_REFRESH_EVENT, onPull);
    return () => window.removeEventListener(PULL_REFRESH_EVENT, onPull);
  }, [reload]);
  // OGS-239: người vừa bấm Có ở hộp "Đóng luôn việc cha?" → tải lại (việc cha đổi trạng thái, số đếm đổi).
  useOnParentClosed(() => reload(true));
  // OGS-314: việc đang hiện đổi trạng thái ở máy khác (PC / iPhone) / quay lại tab → tải lại ngầm (gom ~1 giây). Yêu cầu sau thắng
  // (requestRef) → bản tải cũ về muộn không đè.
  useTaskStatusSync({
    itemIds: [
      ...data.entries.flatMap((e) => [e.id, e.workItemId]),
      ...data.recentlyDone.map((e) => e.id),
      opened?.id,
    ],
    reload: () => reload(true),
    enabled: load.status === "ready",
  });

  const onChanged = useCallback(
    (entry: MyWorkEntry, change: TaskStatusChange) => {
      if (change.task.kind === entry.kind && change.task.id === entry.id) toast.success(`${entry.title}: ${V3_STATUS_LABEL(tMyWorkFormat, tWorkV3)[change.status]}`);
      reload(true);
    },
    [reload, tMyWorkFormat, tWorkV3],
  );

  // OGS-152: đổi hạn (ngày + giờ) trong chi tiết → tải lại (việc có thể sang ngày khác).
  const onDueChanged = useCallback(() => reload(true), [reload]);

  const markCompleted = useCallback((key: string, hidden: boolean) => {
    setCompletedKeys((current) => {
      const next = new Set(current);
      if (hidden) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  /**
   * Ô tick của 1 việc (dòng bảng, chi tiết). OGS-173: việc xong vẫn thuộc kế hoạch (ô Hoàn thành) → không ẩn khi đang xem ô Hoàn thành /
   * Tất cả; ô Chưa xong / Quá hạn thì ẩn ngay trong lúc chờ tải lại.
   */
  const overrideStatus = useCallback((key: string, status: WorkItemStatus) => {
    setStatusOverride((current) => new Map(current).set(key, { status, at: new Date().toISOString() }));
  }, []);
  const completeHandlers = useCallback(
    (entry: MyWorkEntry): CompleteTaskHandlers => ({
      onCompleted: (change) => {
        // OGS-189: ô tick (cả bỏ tick → Cần làm) — đổi tại chỗ để 4 thẻ số, tiến độ đổi ngay.
        overrideStatus(entryKey(entry), change.to);
        if (isClosedStatus(change.to) && (filters.status === "open" || filters.status === "overdue")) markCompleted(entryKey(entry), true);
        reload(true);
      },
      onUndone: (change) => {
        overrideStatus(entryKey(entry), change.to);
        markCompleted(entryKey(entry), false);
        reload(true);
      },
      onEvidence: () => openEntry(entry),
    }),
    [reload, markCompleted, openEntry, overrideStatus, filters.status],
  );

  // ---------- OGS-349: Kanban — kéo card / menu đổi trạng thái ----------
  const tKanban = useTranslations("components.myTasks.workV3.kanban");
  /** Card đang lưu đổi trạng thái · việc đang chờ nhập lý do (kéo vào cột Đang chờ). */
  const [kanbanBusy, setKanbanBusy] = useState<ReadonlySet<string>>(new Set());
  const [blockedAsk, setBlockedAsk] = useState<MyWorkEntry | null>(null);
  const forgetStatus = useCallback((key: string) => {
    setStatusOverride((current) => {
      const next = new Map(current);
      next.delete(key);
      return next;
    });
  }, []);
  /** Đổi tại chỗ (4 thẻ, tiến độ, Danh sách, Lịch, Kanban đổi ngay) rồi lưu; lỗi → card về cột cũ + báo lỗi. */
  const saveKanbanMove = useCallback(
    async (entry: MyWorkEntry, to: KanbanColumn, reason?: string) => {
      const key = entryKey(entry);
      setKanbanBusy((current) => new Set(current).add(key));
      overrideStatus(key, to);
      try {
        const result = await moveKanbanTask({ kind: entry.kind, id: entry.id, status: to, blockedReason: reason ?? null });
        toast.success(tKanban("daChuyen", { title: entry.title, status: V3_STATUS_LABEL(tMyWorkFormat, tWorkV3)[to] }));
        offerParentClose(result.parentReadyToClose); // OGS-239: việc con cuối cùng vừa xong → hỏi "Đóng luôn việc cha?".
        reload(true);
      } catch (err) {
        forgetStatus(key);
        toast.error(actionErrorMessage(err, tKanban("chuaDoiDuoc")));
      } finally {
        setKanbanBusy((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    },
    [overrideStatus, forgetStatus, reload, tKanban, tMyWorkFormat, tWorkV3],
  );
  const moveKanban = useCallback(
    (entry: MyWorkEntry, to: KanbanColumn) => {
      const check = kanbanMoveCheck({ kind: entry.kind, status: entry.status, needsApproval: entry.kind === "item" ? entry.needsApproval : false }, to);
      if (check.kind === "same") return;
      if (check.kind === "denied") {
        toast.error(check.reason === "needsApproval" ? tKanban("canDuyet") : tKanban("viecConTrangThai"));
        return;
      }
      if (check.kind === "reason") {
        setBlockedAsk(entry);
        return;
      }
      void saveKanbanMove(entry, to);
    },
    [saveKanbanMove, tKanban],
  );
  const cancelBlocked = useCallback(() => setBlockedAsk(null), []);
  const confirmBlocked = useCallback(
    (reason: string) => {
      const entry = blockedAsk;
      setBlockedAsk(null);
      if (entry) void saveKanbanMove(entry, "BLOCKED", reason);
    },
    [blockedAsk, saveKanbanMove],
  );

  // ---------- OGS-334: Sắp xếp Theo hạn / Tự xếp ----------
  const tV3Sort = useTranslations("components.myTasks.workV3");
  const changeSort = useCallback(
    (next: MyWorkSort) => {
      const prev = sort;
      setSort(next);
      setMyWorkSort({ sort: next }).catch(() => {
        setSort(prev);
        toast.error(tV3Sort("khongLuuSapXep"));
      });
    },
    [sort, tV3Sort],
  );
  /** Kéo xong 1 dòng trong 1 khối: đổi tại chỗ ngay, rồi lưu; lỗi → trả các số vừa đổi về như cũ (dòng về chỗ cũ) + báo lỗi. */
  const reorderRows = useCallback(
    (_blockKey: string, nextKeys: string[], movedKey: string) => {
      const keys = rankPrefix(nextKeys, movedKey, (key) => orderRanks.has(key));
      const updates = planRanks({ keys, moved: movedKey, ranks: orderRanks, globalMax: maxRank(orderRanks) });
      if (updates.size === 0) return;
      const before = new Map([...updates.keys()].map((key) => [key, orderOverride.get(key)]));
      setOrderOverride((current) => new Map([...current, ...updates]));
      saveMyWorkOrder({ keys, moved: movedKey })
        .then((res) => setOrderOverride((current) => new Map([...current, ...Object.entries(res.ranks)])))
        .catch(() => {
          setOrderOverride((current) => {
            const next = new Map(current);
            for (const [key, value] of before) {
              if (value === undefined) next.delete(key);
              else next.set(key, value);
            }
            return next;
          });
          toast.error(tV3Sort("khongLuuThuTu"));
        });
    },
    [orderRanks, orderOverride, tV3Sort],
  );
  const tableSort = useMemo<WorkTableSort | null>(() => (manualSort ? { onReorder: reorderRows } : null), [manualSort, reorderRows]);

  /** OGS-313: Quick Add tạo xong (đã báo "Đã tạo…") → nạp lại, việc vào đúng nhóm không cần tải lại trang. */
  const onCreated = useCallback(() => reload(true), [reload]);
  /** OGS-313: nút "＋ Việc mới" / màn trống → form gọn Quick Add (gợi ý nơi lưu: Không gian đang lọc → Nội bộ). */
  const openCreate = useCallback(() => {
    setCreateDay(null);
    setQuickCreate({ groupKey: null, spaceId: null, selectedKey: filters.workspace });
  }, [filters.workspace]);
  /** OGS-350: bấm chỗ trống trong ô ngày của Lịch → form Tạo việc, Ngày làm = ngày đó. */
  const openCreateOn = useCallback(
    (day: Ymd) => {
      setCreateDay(day);
      setQuickCreate({ groupKey: null, spaceId: null, selectedKey: filters.workspace });
    },
    [filters.workspace],
  );
  const closeQuickCreate = useCallback(() => {
    setQuickCreate(null);
    setCreateDay(null);
  }, []);
  /** OGS-350: nút "Xem lịch" của khối "Lịch ngày đã chọn" → chế độ Lịch · Ngày của ngày đang chọn. */
  const openDayCalendar = useCallback(() => {
    setMode("calendar");
    goTo({ view: "day", date: agendaDay });
  }, [goTo, agendaDay]);
  /**
   * OGS-350: bấm ngày trên lịch nhỏ. Chế độ Lịch → chỉ chọn ngày cho khối "Lịch ngày đã chọn" (ngày ngoài kỳ đang xem → chuyển kỳ, giữ
   * Ngày / Tuần / Tháng); "Xem lịch" mới mở Lịch · Ngày. Danh sách / Kanban giữ như cũ (chuyển sang Ngày của ngày đó).
   */
  const pickMiniDay = useCallback(
    (day: Ymd) => {
      if (mode !== "calendar") {
        setAgendaPick(null);
        pickDay(day);
        return;
      }
      // goTo đặt lại ngày đã chọn → gọi trước, rồi mới chọn ngày.
      if (day < googleViewRange.start || day > googleViewRange.end) goTo({ date: day });
      setAgendaPick(day);
    },
    [mode, pickDay, goTo, googleViewRange],
  );

  const listError = load.status === "error" ? load.message : null;
  const activeKey = opened ? entryKey(opened) : null;
  const docked = wide && opened !== null;

  // OGS-318: thân tab Công việc — tải / lỗi / trống (chưa có việc nào → Tạo việc) / không khớp (đang lọc → Đặt lại bộ lọc) / thẻ đang chọn
  // không có việc → câu ngắn; còn lại: bảng (Danh sách), lưới Ngày / Tuần / Tháng (Lịch) hoặc Kanban.
  const v3Total = v3.dated.length + v3.noDate.length;
  const v3Shown =
    mode === "list" ? v3RowCount(v3Blocks) : mode === "kanban" ? v3Kanban.reduce((n, c) => n + c.entries.length, 0) : v3Rows.length;
  const kindFiltered = kindVisible && wk.kind !== DEFAULT_DEV_AGENT_KIND;
  // OGS-364: thân nằm trong khung chính (.panel) — trạng thái tải / lỗi / trống và Lịch có lề 14px; bảng / Kanban tự canh lề theo mockup.
  const padded = (node: ReactNode) => <div className="p-[14px]">{node}</div>;
  let tasksBody: ReactNode;
  if (load.status === "loading") tasksBody = padded(<ScreenLoading variant="list" rows={6} label={tPlan("dangTai")} />);
  else if (load.status === "error") tasksBody = padded(<ScreenError title={tPlan("khongTaiDuoc")} message={load.message} onRetry={() => reload()} />);
  else if (mode === "calendar") {
    // OGS-350: Lịch luôn vẽ lưới (kể cả kỳ không có việc) — ô trống bấm để tạo việc, họp Google vẫn hiện.
    tasksBody = padded(
      <WorkCalendar
        view={shownView}
        anchor={shownAnchor}
        today={today}
        now={now}
        tasks={byDay}
        google={googleDays}
        meetings={meetings.byDay}
        onOpenMeeting={setOpenedMeeting}
        note={<GoogleGridNote view={googleGridView} onRetry={google.retry} />}
        onOpen={openEntry}
        onCreate={openCreateOn}
        onPickDay={pickDay}
      />,
    );
  } else if (v3Total === 0 && !filtered && !kindFiltered) tasksBody = padded(<EmptyState onCreate={openCreate} view={shownView} />);
  else if (v3Total === 0)
    tasksBody = padded(<ScreenNoResults hint={tPlan("khongCoViecKhopKy")} onClear={() => resetFilters(true)} clearLabel={tFilter("datLaiBoLoc")} />);
  else if (v3Shown === 0) tasksBody = padded(<ScreenEmpty icon={<CheckCircle2 size={22} className="text-emerald-600" />} title={tPlan("khongCoViecNao")} />);
  else if (mode === "kanban") {
    tasksBody = (
      <WorkKanban
        columns={v3Kanban}
        today={today}
        now={now}
        activeKey={activeKey}
        busyKeys={kanbanBusy}
        doneHidden={card === "open" || card === "overdue" || card === "waiting"}
        onShowAll={() => setCard("all")}
        onOpen={openEntry}
        onMove={moveKanban}
      />
    );
  } else {
    tasksBody = (
      <WorkTable
        blocks={v3Blocks}
        collapsed={collapsedBlocks}
        onToggle={toggleBlock}
        today={today}
        now={now}
        activeKey={activeKey}
        onOpen={openEntry}
        complete={completeHandlers}
        touch={isMobile}
        sort={tableSort}
      />
    );
  }

  // OGS-364: câu "có rất nhiều việc" là chân khung chính (.footer của mockup).
  const cappedNote = load.status === "ready" && data.capped && (
    <p role="note" className="px-4 py-3 text-right text-[12px] text-[#657168]" data-work-footer>
      {tPlan("coRatNhieu")}
    </p>
  );

  // ---------- Hộp xử lý (OGS-318; OGS-351: cả điện thoại) ----------
  const tApprovals = useTranslations("components.approvals.myApprovals");
  const tWs = useTranslations("common.workWorkspace");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const spaceLabel = useSpaceLabel();
  // Mọi người đều tải danh sách chờ duyệt (số trên tab Hộp xử lý) — server chỉ trả mục người xem đúng là cấp duyệt hiện tại.
  const approvals = useMyApprovals(tApprovals("khongTaiDuoc"), true);
  const approvalsCount = approvals.state.status === "ready" ? approvals.state.count : null;
  // OGS-318: việc chờ duyệt mã đã có thẻ Duyệt mã (nút Duyệt mã trên thẻ) → bỏ dòng trùng ở AI cần tôi xử lý (không đếm 2 lần).
  const codeAiKeys = useMemo(() => codeAiKeysOf({ state: approvals.state, tracks: approvals.tracks }), [approvals.state, approvals.tracks]);
  const aiEntries = useMemo(() => withoutApprovalDuplicates(data.ai ?? [], codeAiKeys), [data.ai, codeAiKeys]);
  const tV3 = useTranslations("components.myTasks.workV3");
  const aiCount = aiEntries.length;
  // Thẻ Duyệt mã vừa duyệt (đang gộp / PR xung đột / chờ gộp lâu) vẫn hiện ở phần Chờ duyệt tới khi biết kết quả.
  const mergeTracks = approvals.tracks.length;
  // Danh sách chờ duyệt lỗi → đếm 0 (phần Chờ duyệt vẫn hiện câu lỗi + Thử lại), đang tải → "…".
  const approvalsError = approvals.state.status === "error";
  const inboxApprovals = approvalsError ? 0 : approvalsCount;
  const inboxCounts: Record<InboxFilter, number | null> = {
    approvals: inboxApprovals,
    ai: aiCount,
    all: inboxApprovals === null ? null : inboxApprovals + aiCount,
  };
  const changeSection = useCallback(
    (next: WorkPageSection) => {
      setSection(next);
      setOpened(null);
      // Hộp xử lý: mở lại → tải lại lặng lẽ danh sách chờ duyệt.
      if (next === "inbox" && approvals.state.status !== "loading") approvals.load(true);
    },
    [approvals],
  );
  const aiList = <MyAiList entries={aiEntries} load={load.status} errorMessage={listError} onRetry={() => reload()} onChanged={() => reload(true)} />;
  let inboxBody: ReactNode;
  if (inboxFilter === "approvals") inboxBody = <MyApprovalsBody approvals={approvals} />;
  else if (inboxFilter === "ai") inboxBody = aiList;
  else if (inboxCounts.all === 0 && mergeTracks === 0 && !approvalsError && load.status === "ready")
    inboxBody = <ScreenEmpty icon={<CheckCircle2 size={22} className="text-emerald-600" />} title={tV3("inbox.trongTieuDe")} hint={tV3("inbox.trongGoiY")} />;
  else
    inboxBody = (
      <div className="space-y-5">
        {(approvalsCount !== 0 || approvalsError || mergeTracks > 0) && (
          <InboxSection title={tV3("inbox.approvals")}>
            <MyApprovalsBody approvals={approvals} />
          </InboxSection>
        )}
        {/* Việc đang tải / tải lỗi → vẫn hiện phần AI (khung chờ / câu lỗi + Thử lại), không để Hộp xử lý trắng trơn. */}
        {(aiCount > 0 || load.status !== "ready") && <InboxSection title={tV3("inbox.ai")}>{aiList}</InboxSection>}
      </div>
    );

  const wsOptions = workspaceOptions(data.spaces, tPlan("moiKhongGian"), WORKSPACE_LABEL(tWs), spaceLabel);
  const workspaceSelect = (
    <CustomSelect
      value={filters.workspace ?? "all"}
      onChange={(v) => setFilters((f) => ({ ...f, workspace: isPlanSpaceKey(v) ? v : null }))}
      options={wsOptions}
      size="sm"
      aria-label={tPlan("khongGian")}
      allValue="all"
      fullWidth
    />
  );
  const scopeToggle = scopes.length > 1 && (
    // OGS-351: điện thoại — cả hàng, cuộn ngang nếu chật. OGS-364: nút kiểu .seg của mockup.
    <div className="flex max-w-full flex-wrap items-center gap-2 max-[900px]:w-full max-[900px]:overflow-x-auto" data-work-scope>
      <ScopeToggle scopes={scopes} value={scope} disabled={load.status === "loading"} onChange={changeScope} variant="v3" />
      {scope === "company" && allWork && <AllWorkLink className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-os-primary underline min-[901px]:hidden" />}
    </div>
  );
  // OGS-364: dải Bộ lọc (.filters của mockup) — máy tính 4 cột, điện thoại 2 cột (OGS-351: thêm ô Nhóm theo, máy tính nằm ở hàng công cụ).
  // Cùng các ô lọc trước đây của khung Bộ lọc nổi (Không gian · Ưu tiên · Đang chờ · Việc Dev/Agent), chọn là lọc ngay.
  const filterStrip = filtersOpen && (
    <WorkFilterBlock id={filtersId} onClose={() => setFiltersOpen(false)} onReset={() => resetFilters(false)} canReset={filterCount > 0}>
      <WorkFilterCell label={tBlocks("nhomTheo")} desktopHidden>
        <GroupBySelect value={groupBy} onChange={changeGroupBy} workload={workloadOption} fullWidth />
      </WorkFilterCell>
      {!workloadActive && mode === "list" && (
        <WorkFilterCell label={tV3("sapXep")} desktopHidden>
          <SortSelect value={sort} onChange={changeSort} fullWidth />
        </WorkFilterCell>
      )}
      <WorkFilterCell label={tPlan("khongGian")}>{workspaceSelect}</WorkFilterCell>
      <WorkFilterCell label={tFilter("uuTien")}>
        <PriorityToggles filters={filters} onChange={setFilters} compact={isMobile} />
      </WorkFilterCell>
      <WorkFilterCell label={tFilter("dangCho")}>
        <WaitingToggle filters={filters} onChange={setFilters} compact={isMobile} />
      </WorkFilterCell>
      {kindVisible && (
        <WorkFilterCell label={tFilter("devAgent")} wide>
          {/* OGS-364: máy tính — 1 ô chọn rộng hết cột (như Không gian, theo mockup); điện thoại giữ 3 nút cả hàng. */}
          {isMobile ? (
            <DevAgentToggle value={wk.kind} onChange={wk.setKind} agentCount={kindCounts.agent} variant="grid" />
          ) : (
            <DevAgentSelect value={wk.kind} onChange={wk.setKind} agentCount={kindCounts.agent} />
          )}
        </WorkFilterCell>
      )}
    </WorkFilterBlock>
  );
  const filterToggle = <WorkFilterToggle open={filtersOpen} count={filterCount} controls={filtersId} onToggle={() => setFiltersOpen((v) => !v)} />;
  // OGS-364: khung thanh kỳ = .panel.toolbar của mockup (15px 16px, gap 10px, xuống dòng khi thiếu chỗ; điện thoại 12px).
  const toolbarPanel = cn(MT_PANEL, "flex flex-wrap items-center justify-between gap-[10px] px-4 py-[15px] max-[900px]:p-3");

  // OGS-316: chế độ Workload — thanh trên chỉ còn Nhóm theo + Phạm vi (Workload có kỳ Tuần / Tháng riêng); bảng (máy tính) / thẻ (điện thoại)
  // 4 số theo PIC thay 4 thẻ + bảng việc.
  const tasksView = workloadActive && workloadScope ? (
    <>
      <div className={cn(toolbarPanel, "mb-[13px]")} data-work-period-bar>
        <div className="max-[900px]:hidden">
          <GroupBySelect value={groupBy} onChange={changeGroupBy} workload={workloadOption} />
        </div>
        <div className="min-[901px]:hidden">{filterToggle}</div>
        {scopeToggle}
      </div>
      {filterStrip && <div className={cn(MT_PANEL, "mb-[13px] overflow-hidden min-[901px]:hidden")}>{filterStrip}</div>}
      <div className="min-w-0" data-my-tasks-workload>
        <MyWorkWorkload scope={workloadScope} today={today} viewerId={data.viewerId} mobile={isMobile} />
      </div>
    </>
  ) : (
    <>
      {/* Thanh trên (.panel.toolbar): ‹ khoảng › + Hôm nay · Ngày / Tuần / Tháng · Của tôi / Nhóm / Toàn công ty (chỉ phạm vi được phép). */}
      <div className={toolbarPanel} data-work-period-bar>
        {/* OGS-350: thiếu chỗ thì xuống dòng thay vì cắt khoảng ngày (tuần qua năm "28/12/2026 – 03/01/2027"). */}
        <div className="min-w-0 max-w-full max-[900px]:w-full">
          <PlanStepper view={view} anchor={anchor} today={today} disabled={load.status === "loading"} onStep={step} onToday={goToday} alwaysToday mobileSpread />
        </div>
        <PeriodToggle value={view} onChange={changeView} disabled={load.status === "loading"} />
        {scopeToggle}
      </div>
      {ceo && <CeoLinkChip view={ceo} loaded={data.entries.length} onClear={clearCeo} disabled={load.status === "loading"} />}
      <WorkCards counts={v3.counts} value={card} load={load.status} onChange={setCard} />
      {/* Khung chính (.panel): hàng công cụ → dải Bộ lọc → Tiến độ → bảng / Kanban / Lịch → chân khung. */}
      <section className={cn(MT_PANEL, "min-w-0")} data-work-main>
        {/* .listtop: ô tìm (điện thoại cả hàng) · Nhóm theo (điện thoại: trong dải Bộ lọc) · ☷ Bộ lọc (+ Đặt lại) · Danh sách / Lịch / Kanban.
            OGS-376: điện thoại (< 768px) — khung ngoài thành `contents`: ô tìm + ☷ Bộ lọc thành 1 hàng DÍNH ngay dưới thanh xanh khi cuộn
            (luôn mở được Bộ lọc → Sắp xếp); Đặt lại + Danh sách / Kanban / Lịch ở hàng dưới, cuộn theo trang. ≥ 768px: 2 khung con là
            `contents` → bố cục như cũ. */}
        <div className="flex flex-wrap items-center gap-[9px] border-b border-[#e3e9e1] px-4 py-[14px] max-[900px]:p-3 max-md:contents" data-work-toolbar>
          <div
            className="contents max-md:sticky max-md:top-0 max-md:z-40 max-md:flex max-md:items-center max-md:gap-[9px] max-md:rounded-t-[15px] max-md:border-b max-md:border-[#e3e9e1] max-md:bg-white max-md:p-3"
            data-work-toolbar-sticky
            data-sortable-sticky
          >
            <WorkSearch value={search} onChange={setSearch} />
            <div className="max-[900px]:hidden">
              <GroupBySelect value={groupBy} onChange={changeGroupBy} workload={workloadOption} />
            </div>
            {mode === "list" && (
              <div className="max-[900px]:hidden">
                <SortSelect value={sort} onChange={changeSort} />
              </div>
            )}
            <div className="contents max-md:block max-md:shrink-0">{filterToggle}</div>
          </div>
          <div className="contents max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-[9px] max-md:border-b max-md:border-[#e3e9e1] max-md:p-3">
            {filtered && load.status === "ready" && (
              <button
                type="button"
                onClick={() => resetFilters(true)}
                className={cn("shrink-0 rounded text-[13px] font-bold text-[#23623d] hover:underline max-[900px]:min-h-11", MT_FOCUS)}
                data-work-reset
              >
                {tFilter("datLaiBoLoc")}
              </button>
            )}
            <WorkModeSwitch value={mode} onChange={setMode} />
          </div>
        </div>
        {filterStrip}
        <WorkProgress view={shownView} progress={v3.progress} load={load.status} />
        {tasksBody}
        {cappedNote}
      </section>
    </>
  );

  return (
    <AgentIdsProvider ids={workKind?.agentIds}>
      {/* OGS-318: 2 tab Công việc · Hộp xử lý; cột trái lịch tháng nhỏ + Lịch ngày đã chọn + Nguyên tắc. OGS-351: điện thoại dùng chung (ẩn
          cột trái, các khối tự xếp theo khung ≤ 900px). OGS-364: đầu trang (.hero) trước tab; khoảng cách giữa các khối theo mockup (đầu trang
          23px · tab 18px · thẻ số 13px trên / dưới) — không dùng space-y. */}
      <div className="animate-fade-in" data-work-v3>
        <WorkHero intro={intro} onCreate={openCreate} />
        <WorkPageTabs value={section} onChange={changeSection} inboxCount={inboxCounts.all} onCreate={openCreate} />
        {section === "tasks" && workloadActive ? (
          <div className={cn("min-w-0", MT_TEXT)}>{tasksView}</div>
        ) : section === "tasks" ? (
          <div
            className={
              docked
                ? "grid grid-cols-1 gap-5 xl:grid-cols-[220px_minmax(0,1fr)]"
                : "grid grid-cols-[220px_minmax(0,1fr)] gap-5 max-[900px]:grid-cols-1 2xl:grid-cols-[240px_minmax(0,1fr)]"
            }
            data-my-tasks-columns
          >
            <div className={docked ? "hidden min-w-0 space-y-3 xl:block" : "min-w-0 space-y-3 max-[900px]:hidden"} data-my-tasks-left>
              <MiniMonthCalendar
                month={calMonth}
                today={today}
                selected={agendaDay}
                range={planRange(view, anchor)}
                marked={markedAll}
                load={marksLoad}
                onMonth={stepCalMonth}
                onPick={pickMiniDay}
              />
              <SelectedDayAgenda
                day={agendaDay}
                view={googleAgendaView}
                events={googleDays.get(agendaDay) ?? []}
                meetings={meetings.byDay.get(agendaDay) ?? []}
                onOpenMeeting={setOpenedMeeting}
                connecting={googleConnect.connecting}
                onConnect={googleConnect.connect}
                onRetry={google.retry}
                onOpenCalendar={openDayCalendar}
              />
              <PrincipleCard />
            </div>
            <div className={cn("min-w-0", MT_TEXT)}>{tasksView}</div>
          </div>
        ) : (
          <div className="min-w-0 max-w-4xl space-y-3" data-work-inbox>
            <InboxHeader />
            <InboxFilterChips value={inboxFilter} onChange={setInboxFilter} counts={inboxCounts} />
            {inboxBody}
          </div>
        )}
      </div>
      {quickCreate && (
        // OGS-369: form Tạo việc chung — Không gian theo ô lọc đang chọn, Lịch: Ngày làm = ngày bấm. Cờ createStudio.task tắt → form gọn cũ.
        <TaskCreateStudio
          context={{ source: createDay ? "calendar" : "myWork", ...studioContextOfPlanKey(quickCreate.selectedKey), startDate: createDay }}
          onClose={closeQuickCreate}
          onCreated={onCreated}
          legacy={() => (
            <QuickAddSheet
              mobile={isMobile}
              hint={quickCreate}
              defaultDate={createDay ? null : shownAnchor}
              workDate={createDay}
              onClose={closeQuickCreate}
              onCreated={onCreated}
            />
          )}
        />
      )}
      {/* OGS-349: kéo card vào cột Đang chờ → bắt buộc lý do; Huỷ → card ở nguyên cột cũ. OGS-364: chữ «Đang chờ» thay «Tạm hoãn». */}
      <BlockedReasonDialog
        open={blockedAsk !== null}
        title={tWorkV3("chuyenSangDangCho")}
        reasonLabel={tWorkV3("lyDoDangCho")}
        onCancel={cancelBlocked}
        onConfirm={confirmBlocked}
      />
      {openedMeeting && (
        <MeetingDetailDialog key={openedMeeting} meetingId={openedMeeting} onClose={() => setOpenedMeeting(null)} onChanged={meetings.reload} />
      )}
      {isMobile && opened ? (
        <MyTaskMobileDetail key={`${opened.kind}-${opened.id}`} entry={opened} today={today} onClose={closeDrawer} onChanged={onChanged} onDueChanged={onDueChanged} complete={completeHandlers} />
      ) : (
        <MyTaskDrawer entry={opened} today={today} onClose={closeDrawer} onChanged={onChanged} onDueChanged={onDueChanged} complete={completeHandlers} />
      )}
    </AgentIdsProvider>
  );
}
