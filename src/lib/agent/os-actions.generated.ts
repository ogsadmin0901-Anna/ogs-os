// TỰ SINH bởi scripts/gen-agent-os-actions.ts (chạy trước mỗi `npm run build`). KHÔNG sửa tay.
// Danh mục chức năng OS (server action) — sinh bởi scripts/gen-agent-os-actions.ts.
/* eslint-disable */
import type { OsActionMeta } from "./os-actions-model";

const m_activity = () => import("@/actions/activity") as Promise<Record<string, unknown>>;
const m_all_work = () => import("@/actions/all-work") as Promise<Record<string, unknown>>;
const m_app_settings = () => import("@/actions/app-settings") as Promise<Record<string, unknown>>;
const m_breadcrumb = () => import("@/actions/breadcrumb") as Promise<Record<string, unknown>>;
const m_bugs = () => import("@/actions/bugs") as Promise<Record<string, unknown>>;
const m_calendar_tasks = () => import("@/actions/calendar-tasks") as Promise<Record<string, unknown>>;
const m_ceo_overview = () => import("@/actions/ceo-overview") as Promise<Record<string, unknown>>;
const m_code_review = () => import("@/actions/code-review") as Promise<Record<string, unknown>>;
const m_comments = () => import("@/actions/comments") as Promise<Record<string, unknown>>;
const m_corp_memory = () => import("@/actions/corp-memory") as Promise<Record<string, unknown>>;
const m_crm_campaign = () => import("@/actions/crm-campaign") as Promise<Record<string, unknown>>;
const m_crm_customer_360 = () => import("@/actions/crm-customer-360") as Promise<Record<string, unknown>>;
const m_crm_customer_activities = () => import("@/actions/crm-customer-activities") as Promise<Record<string, unknown>>;
const m_crm_customer_brief = () => import("@/actions/crm-customer-brief") as Promise<Record<string, unknown>>;
const m_crm_customer_catalogs = () => import("@/actions/crm-customer-catalogs") as Promise<Record<string, unknown>>;
const m_crm_customer_excel = () => import("@/actions/crm-customer-excel") as Promise<Record<string, unknown>>;
const m_crm_customer_groups = () => import("@/actions/crm-customer-groups") as Promise<Record<string, unknown>>;
const m_crm_customer_import = () => import("@/actions/crm-customer-import") as Promise<Record<string, unknown>>;
const m_crm_customer_info = () => import("@/actions/crm-customer-info") as Promise<Record<string, unknown>>;
const m_crm_customer_insights = () => import("@/actions/crm-customer-insights") as Promise<Record<string, unknown>>;
const m_crm_customer_list = () => import("@/actions/crm-customer-list") as Promise<Record<string, unknown>>;
const m_crm_customer_metrics = () => import("@/actions/crm-customer-metrics") as Promise<Record<string, unknown>>;
const m_crm_customer_overview = () => import("@/actions/crm-customer-overview") as Promise<Record<string, unknown>>;
const m_crm_customer_profile = () => import("@/actions/crm-customer-profile") as Promise<Record<string, unknown>>;
const m_crm_customer_sheet = () => import("@/actions/crm-customer-sheet") as Promise<Record<string, unknown>>;
const m_crm_customer_stages = () => import("@/actions/crm-customer-stages") as Promise<Record<string, unknown>>;
const m_crm_customer_timeline = () => import("@/actions/crm-customer-timeline") as Promise<Record<string, unknown>>;
const m_crm_customer_work = () => import("@/actions/crm-customer-work") as Promise<Record<string, unknown>>;
const m_crm_deal_import = () => import("@/actions/crm-deal-import") as Promise<Record<string, unknown>>;
const m_crm_deals = () => import("@/actions/crm-deals") as Promise<Record<string, unknown>>;
const m_crm_lead_report = () => import("@/actions/crm-lead-report") as Promise<Record<string, unknown>>;
const m_crm_leads = () => import("@/actions/crm-leads") as Promise<Record<string, unknown>>;
const m_crm_partners = () => import("@/actions/crm-partners") as Promise<Record<string, unknown>>;
const m_crm_service_categories = () => import("@/actions/crm-service-categories") as Promise<Record<string, unknown>>;
const m_crm = () => import("@/actions/crm") as Promise<Record<string, unknown>>;
const m_custom_fields = () => import("@/actions/custom-fields") as Promise<Record<string, unknown>>;
const m_dashboard = () => import("@/actions/dashboard") as Promise<Record<string, unknown>>;
const m_demo_routes = () => import("@/actions/demo-routes") as Promise<Record<string, unknown>>;
const m_discussions = () => import("@/actions/discussions") as Promise<Record<string, unknown>>;
const m_enterprise = () => import("@/actions/enterprise") as Promise<Record<string, unknown>>;
const m_epics = () => import("@/actions/epics") as Promise<Record<string, unknown>>;
const m_feedback = () => import("@/actions/feedback") as Promise<Record<string, unknown>>;
const m_field_layout = () => import("@/actions/field-layout") as Promise<Record<string, unknown>>;
const m_global_search = () => import("@/actions/global-search") as Promise<Record<string, unknown>>;
const m_goal_attachments = () => import("@/actions/goal-attachments") as Promise<Record<string, unknown>>;
const m_goal_epics = () => import("@/actions/goal-epics") as Promise<Record<string, unknown>>;
const m_goal_key_results = () => import("@/actions/goal-key-results") as Promise<Record<string, unknown>>;
const m_goal_kr_detail = () => import("@/actions/goal-kr-detail") as Promise<Record<string, unknown>>;
const m_goal_meetings = () => import("@/actions/goal-meetings") as Promise<Record<string, unknown>>;
const m_goal_notes = () => import("@/actions/goal-notes") as Promise<Record<string, unknown>>;
const m_goal_updates = () => import("@/actions/goal-updates") as Promise<Record<string, unknown>>;
const m_goals = () => import("@/actions/goals") as Promise<Record<string, unknown>>;
const m_human_step = () => import("@/actions/human-step") as Promise<Record<string, unknown>>;
const m_labels = () => import("@/actions/labels") as Promise<Record<string, unknown>>;
const m_live_shifts = () => import("@/actions/live-shifts") as Promise<Record<string, unknown>>;
const m_lookups = () => import("@/actions/lookups") as Promise<Record<string, unknown>>;
const m_menus = () => import("@/actions/menus") as Promise<Record<string, unknown>>;
const m_milestones = () => import("@/actions/milestones") as Promise<Record<string, unknown>>;
const m_my_tasks = () => import("@/actions/my-tasks") as Promise<Record<string, unknown>>;
const m_notifications = () => import("@/actions/notifications") as Promise<Record<string, unknown>>;
const m_process_templates = () => import("@/actions/process-templates") as Promise<Record<string, unknown>>;
const m_product_roadmap = () => import("@/actions/product-roadmap") as Promise<Record<string, unknown>>;
const m_product_week = () => import("@/actions/product-week") as Promise<Record<string, unknown>>;
const m_products = () => import("@/actions/products") as Promise<Record<string, unknown>>;
const m_project_activity = () => import("@/actions/project-activity") as Promise<Record<string, unknown>>;
const m_project_files = () => import("@/actions/project-files") as Promise<Record<string, unknown>>;
const m_project_import = () => import("@/actions/project-import") as Promise<Record<string, unknown>>;
const m_project_plan_file = () => import("@/actions/project-plan-file") as Promise<Record<string, unknown>>;
const m_project_plan = () => import("@/actions/project-plan") as Promise<Record<string, unknown>>;
const m_project_progress = () => import("@/actions/project-progress") as Promise<Record<string, unknown>>;
const m_projects = () => import("@/actions/projects") as Promise<Record<string, unknown>>;
const m_quality = () => import("@/actions/quality") as Promise<Record<string, unknown>>;
const m_quick_create = () => import("@/actions/quick-create") as Promise<Record<string, unknown>>;
const m_release_pending = () => import("@/actions/release-pending") as Promise<Record<string, unknown>>;
const m_releases = () => import("@/actions/releases") as Promise<Record<string, unknown>>;
const m_sheets = () => import("@/actions/sheets") as Promise<Record<string, unknown>>;
const m_space_menu = () => import("@/actions/space-menu") as Promise<Record<string, unknown>>;
const m_spaces = () => import("@/actions/spaces") as Promise<Record<string, unknown>>;
const m_sprints = () => import("@/actions/sprints") as Promise<Record<string, unknown>>;
const m_team_week = () => import("@/actions/team-week") as Promise<Record<string, unknown>>;
const m_test_cases = () => import("@/actions/test-cases") as Promise<Record<string, unknown>>;
const m_time_block_comments = () => import("@/actions/time-block-comments") as Promise<Record<string, unknown>>;
const m_time_block_product = () => import("@/actions/time-block-product") as Promise<Record<string, unknown>>;
const m_time_blocks = () => import("@/actions/time-blocks") as Promise<Record<string, unknown>>;
const m_time_insight = () => import("@/actions/time-insight") as Promise<Record<string, unknown>>;
const m_time_logs = () => import("@/actions/time-logs") as Promise<Record<string, unknown>>;
const m_user_card = () => import("@/actions/user-card") as Promise<Record<string, unknown>>;
const m_weekly_goal = () => import("@/actions/weekly-goal") as Promise<Record<string, unknown>>;
const m_work_evidence = () => import("@/actions/work-evidence") as Promise<Record<string, unknown>>;
const m_work_item_agent_guide = () => import("@/actions/work-item-agent-guide") as Promise<Record<string, unknown>>;
const m_work_item_agent_start = () => import("@/actions/work-item-agent-start") as Promise<Record<string, unknown>>;
const m_work_item_attachments = () => import("@/actions/work-item-attachments") as Promise<Record<string, unknown>>;
const m_work_item_bug = () => import("@/actions/work-item-bug") as Promise<Record<string, unknown>>;
const m_work_item_delete = () => import("@/actions/work-item-delete") as Promise<Record<string, unknown>>;
const m_work_item_demo_video = () => import("@/actions/work-item-demo-video") as Promise<Record<string, unknown>>;
const m_work_item_intake = () => import("@/actions/work-item-intake") as Promise<Record<string, unknown>>;
const m_work_item_links = () => import("@/actions/work-item-links") as Promise<Record<string, unknown>>;
const m_work_item_panel = () => import("@/actions/work-item-panel") as Promise<Record<string, unknown>>;
const m_work_item_repos = () => import("@/actions/work-item-repos") as Promise<Record<string, unknown>>;
const m_work_item_sprints = () => import("@/actions/work-item-sprints") as Promise<Record<string, unknown>>;
const m_work_item_targets = () => import("@/actions/work-item-targets") as Promise<Record<string, unknown>>;
const m_work_items = () => import("@/actions/work-items") as Promise<Record<string, unknown>>;
const m_work_reminders = () => import("@/actions/work-reminders") as Promise<Record<string, unknown>>;
const m_work_week = () => import("@/actions/work-week") as Promise<Record<string, unknown>>;
const m_workload = () => import("@/actions/workload") as Promise<Record<string, unknown>>;

/** Mã chức năng → nạp module. */
export const OS_ACTION_MODULES: Readonly<Record<string, () => Promise<Record<string, unknown>>>> = {
  "activity": m_activity,
  "all-work": m_all_work,
  "app-settings": m_app_settings,
  "breadcrumb": m_breadcrumb,
  "bugs": m_bugs,
  "calendar-tasks": m_calendar_tasks,
  "ceo-overview": m_ceo_overview,
  "code-review": m_code_review,
  "comments": m_comments,
  "corp-memory": m_corp_memory,
  "crm-campaign": m_crm_campaign,
  "crm-customer-360": m_crm_customer_360,
  "crm-customer-activities": m_crm_customer_activities,
  "crm-customer-brief": m_crm_customer_brief,
  "crm-customer-catalogs": m_crm_customer_catalogs,
  "crm-customer-excel": m_crm_customer_excel,
  "crm-customer-groups": m_crm_customer_groups,
  "crm-customer-import": m_crm_customer_import,
  "crm-customer-info": m_crm_customer_info,
  "crm-customer-insights": m_crm_customer_insights,
  "crm-customer-list": m_crm_customer_list,
  "crm-customer-metrics": m_crm_customer_metrics,
  "crm-customer-overview": m_crm_customer_overview,
  "crm-customer-profile": m_crm_customer_profile,
  "crm-customer-sheet": m_crm_customer_sheet,
  "crm-customer-stages": m_crm_customer_stages,
  "crm-customer-timeline": m_crm_customer_timeline,
  "crm-customer-work": m_crm_customer_work,
  "crm-deal-import": m_crm_deal_import,
  "crm-deals": m_crm_deals,
  "crm-lead-report": m_crm_lead_report,
  "crm-leads": m_crm_leads,
  "crm-partners": m_crm_partners,
  "crm-service-categories": m_crm_service_categories,
  "crm": m_crm,
  "custom-fields": m_custom_fields,
  "dashboard": m_dashboard,
  "demo-routes": m_demo_routes,
  "discussions": m_discussions,
  "enterprise": m_enterprise,
  "epics": m_epics,
  "feedback": m_feedback,
  "field-layout": m_field_layout,
  "global-search": m_global_search,
  "goal-attachments": m_goal_attachments,
  "goal-epics": m_goal_epics,
  "goal-key-results": m_goal_key_results,
  "goal-kr-detail": m_goal_kr_detail,
  "goal-meetings": m_goal_meetings,
  "goal-notes": m_goal_notes,
  "goal-updates": m_goal_updates,
  "goals": m_goals,
  "human-step": m_human_step,
  "labels": m_labels,
  "live-shifts": m_live_shifts,
  "lookups": m_lookups,
  "menus": m_menus,
  "milestones": m_milestones,
  "my-tasks": m_my_tasks,
  "notifications": m_notifications,
  "process-templates": m_process_templates,
  "product-roadmap": m_product_roadmap,
  "product-week": m_product_week,
  "products": m_products,
  "project-activity": m_project_activity,
  "project-files": m_project_files,
  "project-import": m_project_import,
  "project-plan-file": m_project_plan_file,
  "project-plan": m_project_plan,
  "project-progress": m_project_progress,
  "projects": m_projects,
  "quality": m_quality,
  "quick-create": m_quick_create,
  "release-pending": m_release_pending,
  "releases": m_releases,
  "sheets": m_sheets,
  "space-menu": m_space_menu,
  "spaces": m_spaces,
  "sprints": m_sprints,
  "team-week": m_team_week,
  "test-cases": m_test_cases,
  "time-block-comments": m_time_block_comments,
  "time-block-product": m_time_block_product,
  "time-blocks": m_time_blocks,
  "time-insight": m_time_insight,
  "time-logs": m_time_logs,
  "user-card": m_user_card,
  "weekly-goal": m_weekly_goal,
  "work-evidence": m_work_evidence,
  "work-item-agent-guide": m_work_item_agent_guide,
  "work-item-agent-start": m_work_item_agent_start,
  "work-item-attachments": m_work_item_attachments,
  "work-item-bug": m_work_item_bug,
  "work-item-delete": m_work_item_delete,
  "work-item-demo-video": m_work_item_demo_video,
  "work-item-intake": m_work_item_intake,
  "work-item-links": m_work_item_links,
  "work-item-panel": m_work_item_panel,
  "work-item-repos": m_work_item_repos,
  "work-item-sprints": m_work_item_sprints,
  "work-item-targets": m_work_item_targets,
  "work-items": m_work_items,
  "work-reminders": m_work_reminders,
  "work-week": m_work_week,
  "workload": m_workload,
};

/** Mô tả từng nhóm chức năng (chú thích đầu file action). */
export const OS_MODULE_DOCS: Readonly<Record<string, string>> = {
  "activity": "Phạm vi đọc (docs/AUTHZ.md): chỉ hoạt động thuộc space người xem đọc được — không phải thành viên thì không thấy gì. Dữ liệu không thuộc space nào → chỉ ADMIN. Bug gắn work item có security level → chỉ thành viên level đó (kể cả ADMIN).",
  "all-work": "Màn \"Tất cả việc\" (OGS-141): tải danh sách theo bộ lọc (chuỗi query của URL) từ vị trí `offset` — nút \"Xem thêm\" / đổi bộ lọc. Kiểm quyền \"Xem tất cả việc\" ở dòng đầu; không có quyền → ActionError, không trả dữ liệu.",
  "app-settings": "Cài đặt giao diện (OGS-9): tên ứng dụng, logo, màu chủ đạo — CHỈ admin hệ thống (enum ADMIN hoặc role isAdmin), áp dụng cho mọi người. Logo tải lên trước qua /api/upload-app-logo (cũng chỉ admin) → action này chỉ nhận URL logo do route đó …",
  "breadcrumb": "Nhãn breadcrumb cho segment id (thay chữ \"Detail\"): mã / tên thật của thực thể (src/components/breadcrumb.tsx). Server action là endpoint public → loại thực thể theo WHITELIST, id 1–40 ký tự, và MỖI loại kiểm quyền như trang chi tiết của n…",
  "bugs": "Bug QMS (model Bug, khác work item loại Bug). Đọc (readableQmsWhere): bug thuộc space → thành viên space đó / ADMIN; bug không thuộc space nào → mọi người đã đăng nhập (tracker QMS dùng chung). Ghi: bug gắn space → cần quyền space (\"create…",
  "calendar-tasks": "Việc trên Calendar cá nhân: xem tiến độ / checklist / Ước lượng – Đã làm – Còn lại – Sắp tới, đổi trạng thái việc và tick checklist (subtask). Server action = endpoint POST public → mọi hàm tự validate (zod) + kiểm quyền: xem = space của v…",
  "ceo-overview": "Tổng quan CEO (OGS-36) — endpoint của thẻ, danh sách chung và Xuất CSV. MỌI hàm kiểm quyền \"Xem Tổng quan CEO\" ở máy chủ (requireCeoViewer) TRƯỚC khi đọc gì; không có quyền → ActionError, không trả dữ liệu. Phạm vi số = dữ liệu người gọi đ…",
  "code-review": "\"Duyệt code\" / \"Góp ý\" khi US ở ai:cho-duyet-code (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md mục 4.3). ĐƯỜNG DUY NHẤT rời bước chờ duyệt code (đường bot /state luôn 403 — HUMAN_ONLY_EDGES). Ai bấm được: canAppr…",
  "comments": "Bình luận gắn với ĐÚNG 1 đối tượng cha. Quyền (docs/AUTHZ.md): - Xem: xem được đối tượng cha — work item / subtask: thành viên space + security level; bug / test case: thành viên space (bug / test case không thuộc space nào = QMS dùng chun…",
  "corp-memory": "Bộ nhớ công ty — trang Users → Agent AI → Bộ nhớ (spec docs/superpowers/specs/2026-11-18-corp-memory-design.md). Quyền: mọi người đăng nhập xem / thêm / sửa / xoá (có lịch sử); bot không dùng được các action này. Thư mục dự án / thư mục sp…",
  "crm-campaign": "Chiến dịch tiếp thị (QMSDEV-20, docs/specs/CRM-campaign.md). Quyền (space CRM): xem = thành viên. Tạo = \"customer.create\". Sửa / xoá chiến dịch, thêm / bớt khách, đổi người thực hiện = người phụ trách hoặc người tạo chiến dịch, hoặc \"custo…",
  "crm-customer-360": "Khách hàng là trung tâm (customer 360): thông tin + chỉ số deal / tương tác của 1 khách, danh sách deal của khách. Port phần CRM của arena src/actions/sales/orders-customer.ts — doanh thu / đã thu / công nợ / đơn hàng đã bỏ cùng Bán hàng. …",
  "crm-customer-activities": "Hoạt động chăm sóc khách (gọi, gặp, email, nhắn, ghé thăm, ghi chú) + việc cần làm tiếp, và lịch sử đổi thông tin khách — phục vụ trang khách hàng (khách hàng là trung tâm). Bình luận khách: src/actions/comments.ts. Quyền (docs/crm-sales/D…",
  "crm-customer-brief": "Brief khách hàng (OGS-134) — khối đầu tab Tổng quan của hồ sơ khách. - Quyền (customer-access.ts): xem brief / lịch sử / 1 bản = xem được khách (thành viên space của khách hoặc ADMIN); lưu / khôi phục = sửa được khách (\"customer.edit\", hoặ…",
  "crm-customer-catalogs": "Danh mục Ngành + Trạng thái hồ sơ khách của space CRM (OGS-57) — làm theo mẫu Nhóm khách / Nguồn lead: theo space, đọc = thành viên space CRM, thêm / sửa / ẩn / sắp xếp / xoá = quản trị space CRM (\"pipeline.manage\", như Nguồn lead). Mục đa…",
  "crm-customer-excel": "Import / Export Excel khách hàng (docs/specs/CRM-lead-dashboard.md 6.8). File đọc / ghi ở client (thư viện xlsx); server nhận bảng chuỗi, kiểm lại TOÀN BỘ (không tin preview của client) rồi mới ghi. Quyền (vai trò trong space): import = \"c…",
  "crm-customer-groups": "Danh mục Nhóm khách hàng của space CRM (EXC-2176) — làm theo mẫu Nguồn lead (crm-leads.ts): theo space, quyền sửa \"pipeline.manage\", nhóm đang có khách thì không xoá được mà \"Ngừng dùng\". Luật thuần: src/lib/crm/customer-group-model.ts.",
  "crm-customer-import": "Cài đặt CRM → Nhập khách (OGS-92 DATA-04): nhập khách từ SALES Sheet tab \"Customer & Deal Reference\", chế độ chỉ khách. Quyền: CHỈ Admin (isSystemAdmin) — kiểm ĐẦU TIÊN ở MỌI action (xem trước, nhập, hoàn tác, danh sách lô), trước khi đọc …",
  "crm-customer-info": "Hồ sơ khách — tab \"Thông tin & Đầu mối\" (OGS-59). - getCustomerInfo: trường hồ sơ mới (pháp nhân, thương hiệu, website, đối tác, lý do chưa xác định đầu mối, người tạo, ngày tạo / sửa) + 3 trường hoá đơn CHỈ khi có \"customer.billing.view\" …",
  "crm-customer-insights": "Insight KH (EXC-2291): tạo từ nút Gửi phản hồi góc phải (mọi trang), xem ở thẻ \"Insight KH\" của trang khách. Insight thuộc space CRM của khách (không theo trang đang đứng) và không vào bảng Discovery. Quyền (spec mục 8): xem / tìm / tạo = …",
  "crm-customer-list": "Dữ liệu đổi theo thời gian của danh sách Khách hàng (OGS-63): khách, chỉ số deal, giá trị trường tuỳ chỉnh. Trang dựng lần đầu ở máy chủ; nút Làm mới / Thử lại gọi lại action này ở client → mất mạng thì danh sách giữ số cũ + cờ \"Số liệu cũ…",
  "crm-customer-metrics": "Chỉ số theo từng khách của space CRM (danh sách khách, xuất Excel): số deal đang mở + giá trị dự kiến, tương tác gần nhất (hoạt động chăm sóc / bình luận). Port phần CRM của arena getCustomerListMetrics (src/actions/sales/orders-customer.t…",
  "crm-customer-overview": "Hồ sơ khách (OGS-58): tương tác gần nhất (thẻ Tổng quan). Dự án / việc của khách lấy từ getCustomerWork (OGS-61). Quyền: THÀNH VIÊN space CRM (requireSales).",
  "crm-customer-profile": "Hồ sơ khách hàng (port phần chung của arena src/actions/crm-club.ts — đã bỏ club / bàn / bảng điểm / phần mềm / mặt bằng / giá giờ / sản phẩm đã bán / sản phẩm đã dùng): quốc gia, tỉnh thành, Start Date, người mang khách về, điểm mạnh / yế…",
  "crm-customer-sheet": "Sheet khách hàng (EXC-2027, spec mục 8–11) — lưu nhiều ô của nhiều khách trong 1 lần gọi (gõ, dán, kéo điền, hoàn tác). Cùng luật với sửa từng khách: quyền \"của mình / của người khác\" kiểm THEO TỪNG khách (updateCustomer), đổi PIC cần \"cus…",
  "crm-customer-stages": "Stage khách hàng (outreach) — EXC-1953, EXC-2218 (stage gắn 1 trường Ngày của khách — đổi khách sang stage thì trường đang trống được điền ngày hôm nay, giờ VN). OGS-16: đã bỏ kiểu xem Kanban / Bản đồ của trang Khách hàng; stage vẫn đổi ở …",
  "crm-customer-timeline": "Dòng thời gian hợp nhất của 1 khách (mới nhất trước): deal (tạo / đổi trạng thái…), bình luận deal + khách, hoạt động chăm sóc, lịch sử đổi thông tin. Port từ arena src/actions/sales/orders-customer-timeline.ts — đơn hàng / phiếu thu / ghi…",
  "crm-customer-work": "Tab \"Dự án & Việc\" của hồ sơ khách (OGS-61): gắn dự án / task CÓ SẴN (kể cả ở space khác) vào khách bằng bảng nối (crm_customer_project, crm_customer_work_item), gỡ, tạo task mới gắn khách, đổi trạng thái / hạn ngay trong tab. Đổi trạng th…",
  "crm-deal-import": "Import deal từ file Sale Funnel (Jira CRM export) / file mẫu QMS vào Pipeline của space CRM. 2 bước: xem trước (kiểm dòng + gợi ý ghép giá trị) → ghi (kiểm lại toàn bộ, không tin client). Mã Jira (Khóa issue) lưu ở WorkItem.externalKey: im…",
  "crm-deals": "Tab Deal trong hồ sơ khách (OGS-60 · CRM-04): đọc deal của khách (bảng + kanban). Thêm / sửa / đổi stage deal đi qua createWorkItem / updateWorkItem / moveWorkItemToStage (src/actions/work-items.ts) — quyền việc trong space CRM như cũ, luậ…",
  "crm-lead-report": "Dashboard Khai thác khách hàng (Reports → Khai thác KH) — docs/specs/CRM-lead-dashboard.md 7.5. Xem: thành viên space CRM (global ADMIN luôn được). Chỉ tính deal người xem thấy được (security level, không bypass ADMIN). Dịch vụ = Service C…",
  "crm-leads": "Khai thác lead (docs/specs/CRM-lead-dashboard.md): danh mục Nguồn lead của space CRM + danh mục chọn cho form khách / deal / bộ lọc dashboard. Sản phẩm = Product line (Product, dùng chung toàn hệ thống). Đọc: thành viên space CRM. Thêm / s…",
  "crm-partners": "Danh mục Đối tác giới thiệu khách của space CRM (OGS-59) — Cài đặt CRM → Đối tác. Chỉ tên + quan hệ, KHÔNG có tài khoản đăng nhập. Đọc = thành viên space CRM (ô \"Đối tác giới thiệu\" ở hồ sơ khách); thêm / sửa / xoá = quản trị space CRM (\"p…",
  "crm-service-categories": "Danh mục Service Category của deal (OGS-60) — theo space CRM, như Nguồn lead: đọc = thành viên space CRM; thêm / sửa / sắp xếp / ngừng dùng / xoá = \"pipeline.manage\" (mặc định Owner / Quản lý). Đang có deal dùng thì chỉ ngừng dùng, không x…",
  "crm": "",
  "custom-fields": "Trường tuỳ chỉnh của work item / khách hàng. Server action = endpoint public → mỗi hàm tự kiểm quyền (docs/AUTHZ.md): - Cấu hình trường (tạo / sửa / xoá / sắp xếp): manage = OWNER space / ADMIN (requireSpaceManager). - Đọc định nghĩa / giá…",
  "dashboard": "",
  "demo-routes": "Users → Agent AI → Group nhận demo (/users/agents/demo-groups — spec docs/superpowers/specs/2026-11-23-demo-video-group-chat-design.md): bảng ghép group chat nhận video demo của bot Tester (demo_channel_route). 3 phần: Sản phẩm (mọi sản ph…",
  "discussions": "Server actions phiên trao đổi với Claude (giao diện Discovery: khung \"Đề xuất từ trao đổi với Claude\" + hộp duyệt). Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md. Lõi dùng chung với connector MCP: src/lib/dis…",
  "enterprise": "JSON của automation / notification rule (chỉ OWNER / ADMIN ghi được) — giới hạn hình dạng + kích thước, chỉ giá trị vô hướng.",
  "epics": "",
  "feedback": "",
  "field-layout": "Field layout theo loại work item. Đọc: thành viên space của loại đó (space lấy từ workItemType, KHÔNG tin spaceId client gửi). Lưu: cấu hình space → \"manage\" (OWNER / ADMIN). Chính sách: docs/AUTHZ.md.",
  "global-search": "Tìm chung trên thanh trên (OGS-62): khách (tên, mã CUS / KH… — OGS-93: bỏ tìm theo Mã cũ), deal (tên, mã DEAL, khoá OGS-…), dự án (tên), task (tên, khoá theo space OGS-…). LỌC QUYỀN Ở SERVER cho cả dòng gợi ý lẫn số đếm — mỗi nhóm đếm bằng…",
  "goal-attachments": "",
  "goal-epics": "Goal ↔ Epic: 1 epic gắn tối đa 1 goal (WorkItem.goalId), CHỈ epic. Gắn/gỡ = sửa epic → ai sửa được epic (thành viên space có \"Sửa việc của người khác\", hoặc \"Sửa việc của mình\" khi mình tạo / được giao / phụ trách epic; xem được security l…",
  "goal-key-results": "Key Result NHẬP TAY — như goal nhưng là lá (không KR con). Trạng thái/điểm/ngày mục tiêu/Current đổi qua update (goal-updates.ts); Target sửa trực tiếp ở đây. Quyền (goal-rules.ts): thêm / xoá KR = sửa goal; sửa KR = sửa được goal, hoặc PI…",
  "goal-kr-detail": "Người mời họp: không gồm tài khoản hệ thống (admin). Cùng luật với requireKeyResultEditor (create/delete/đổi trạng thái meeting) → UI không ẩn nút server cho phép.",
  "goal-meetings": "1 createMany thay vì N insert tuần tự.",
  "goal-notes": "Learnings / Risks / Decisions của goal (tab như Atlassian Goals). Thêm: sửa được goal, hoặc PIC của 1 KR trong goal (goals.edit_own) — goal-rules.ts canWriteGoalNotes.",
  "goal-updates": "Cập nhật tiến độ kiểu Jira (Atlassian Goals) cho Goal HOẶC KR. Trạng thái/điểm hiện tại của goal/KR = update mới nhất — KHÔNG có gì tự tính từ dữ liệu khác.",
  "goals": "Goal NHẬP TAY (kiểu Jira): không engine tự tính, không rollup. Trạng thái/điểm đổi qua update (phần 2).",
  "human-step": "Bước NGƯỜI tự thêm của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 8) — khung trên panel việc / subtask (components/spaces/work-item-human-step.tsx). Việc ở ai:cho-nguoi + con trỏ ai_step = id bước. C…",
  "labels": "Nhãn của space (docs/AUTHZ.md): xem = thành viên; tạo = quyền create; xoá nhãn = quyền delete; gắn / gỡ nhãn trên item = quyền SỬA item, và nhãn phải thuộc đúng space của item.",
  "live-shifts": "Ca live của tôi + Check-in (OGS-64). Ca live = sự kiện Lịch có cờ isLiveShift và gắn việc; người được giao = người làm của sự kiện (TimeBlock.userId). Chỉ chính người đó xem danh sách / check-in được — người khác bị chặn bằng ActionError. …",
  "lookups": "Danh mục dùng chung cho picker (sản phẩm, người dùng) — server action là endpoint public nên phải đăng nhập.",
  "menus": "Left Menu tuỳ chỉnh (QMSDEV-14, docs/specs/left-menu.md). - Menu cá nhân: ai đăng nhập cũng tự sửa được, trừ khi profile đang áp dụng bị khoá. - Profile: \"menus.manage\" (admin luôn pass). Gán người = đặt user.menuProfileId (mỗi người tối đ…",
  "milestones": "Mốc dự án (= Epic của dự án — OGS-66): nhóm \"Bàn giao\" (ngày chốt thay đổi, người duyệt, phiên bản đầu ra, link bàn giao, ghi chú hoàn thành) + \"Khách nghiệm thu\" (ngày, người xác nhận phía khách, link BBNT) + nút \"Tạo việc cho Finance\". L…",
  "my-tasks": "Tab My Tasks (Calendar ?view=tasks, OGS-56): tải lại danh sách theo phạm vi xem (Của tôi / Team / Toàn công ty). Quyền phạm vi kiểm ở server (src/lib/my-work-scope.ts) — phạm vi không được phép → ActionError.",
  "notifications": "Tạo thông báo từ server (sau khi action đã tự kiểm quyền): createNotification ở @/lib/notify (server-only).",
  "process-templates": "Áp mẫu quy trình vào dự án (OGS-67): hộp thoại 3 bước ở trang danh sách Dự án — chọn mẫu (lọc Service Category) → chọn khách / dự án → xem trước (Epic, Ngày bắt đầu, bỏ tích việc) → tạo. Việc thuộc dự án qua Epic (SpaceProjectEpic) như Tạo…",
  "product-roadmap": "Tab Roadmap của space (dòng thời gian + bảng giai đoạn). Mọi hàm kiểm quyền TRƯỚC khi đọc / ghi (docs/AUTHZ.md): - getRoadmapPanelData: người xem ĐỌC được item → Epic mở EpicDetailPanel, việc khác mở WorkItemDetailPanel. `projectEditor` = …",
  "product-week": "Calendar → tab \"Theo sản phẩm\" (?view=product&product=<id>&date=<ngày>): mọi việc của 1 sản phẩm trong 1 tuần — ai làm, tiến độ, khối lịch. Server action = endpoint POST public → tự validate (zod) + kiểm quyền như Calendar (đăng nhập, chỉ …",
  "products": "",
  "project-activity": "",
  "project-files": "Tab \"File dự án\" (EXC-2061): danh sách link Google Sheet của dự án + thêm / đổi tên / xoá. Chỉ lưu link — không gọi Google API, agent không đọc. Quyền (spec mục 8): xem = ai xem được dự án (loadProjectAccess, giữ luật Riêng tư); thêm / đổi…",
  "project-import": "Cài đặt space → Nhập dự án (OGS-112): nhập dự án từ SALES Sheet tab \"Customer & Deal Reference\", giữ Project_ID làm mã chính thức. Quyền: CHỈ Admin hệ thống (isSystemAdmin) — kiểm ĐẦU TIÊN ở MỌI action (xem trước, nhập, hoàn tác, danh sách…",
  "project-plan-file": "Xoá File plan của dự án (tải lên ở /api/upload-project-plan-file). Quyền sửa dự án. Plan đã lên giữ nguyên. Bộ nhớ công ty: File plan.md ghi \"đã xoá\" (không xoá file trong bộ nhớ).",
  "project-plan": "Người duyệt (PIC dự án hoặc vai trò hệ thống ADMIN, người thật — isPlanReviewer; bot không bao giờ duyệt) duyệt TỪNG việc Agent PO đề xuất (docs/superpowers/specs/2026-11-17-project-per-item-approval-design.md, luật thuần ở src/lib/project…",
  "project-progress": "Tab \"Tiến độ\" của trang dự án (OGS-66): việc còn mở của các Epic trong dự án chia Quá hạn / Hôm nay / Tuần này (giờ VN), khối Bị chặn kèm lý do, Mốc chưa có người phụ trách. Luật: lib/projects/project-progress-model.ts. Quyền: ai XEM được …",
  "projects": "",
  "quality": "Điểm chất lượng theo dev (bug được giao). Quyền: getQualityComparison (trang Quality) và getQualityScorecard đều cần RBAC \"quality.view\" (leaderboard Dashboard — dashboard.ts — chỉ hiện cho người có quyền này). Lọc theo space → phải là thà…",
  "quick-create": "Nút \"+ Tạo nhanh\" trên thanh trên (EXC-1731 → OGS-71 → OGS-62): danh sách space tạo được User Story / Task, thành viên + sprint của space để chọn người làm / sprint, và tạo việc — tạo thật bằng createWorkItem (kiểm quyền tạo + người làm là…",
  "release-pending": "Users → Agent AI → Chờ phát hành (/users/agents/releases — docs/superpowers/specs/2026-11-20-work-stage-release-design.md mục 4.2): việc agent đã gộp code nhưng chưa lên production, nhóm theo repo; mỗi nhóm có nút \"Đã phát hành bản này\" (m…",
  "releases": "Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): đọc = thành viên space; tạo / sửa / phát hành release = \"release.manage\" (Thành viên mặc định có); gán item vào release = \"issue.edit\" trên item; xoá / gộp release (gộp xoá re…",
  "sheets": "Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): xem sheet + kết quả = thành viên space (item lọc thêm theo security level); tạo sheet / sửa template sheet dùng chung = \"sheet.manage\"; xoá sheet = người tạo sheet (khi còn là…",
  "space-menu": "Thanh menu nằm ở layout /spaces/[spaceId] → làm mới cả layout cho mọi trang của space.",
  "spaces": "Quyền (docs/AUTHZ.md): xem space (thông tin, thành viên, loại work item) = thành viên hoặc ADMIN; cấu hình space (tên / mô tả, thành viên, loại work item, xoá space) = \"manage\" (\"space.manage\": Owner, vai trò được cấp, ADMIN). Vai trò tron…",
  "sprints": "Quyền (docs/AUTHZ.md, vai trò của space — docs/SPACE-ROLES.md): đọc = thành viên space; tạo / sửa / bắt đầu / hoàn thành sprint = \"sprint.manage\" (Thành viên mặc định có); đưa item vào sprint = \"issue.edit\" trên item; xoá sprint = \"sprint.…",
  "team-week": "Calendar → tab \"Toàn đội\" (src/lib/team-week/model.ts): công việc tuần của MỌI người mình xem được lịch (cùng space / Admin: mọi người — như bộ chọn người của Lịch), mỗi người = tập việc của tab Công việc tuần (loadWeekTasks chế độ \"sprint…",
  "test-cases": "Test case QMS. Đọc (readableQmsWhere): test case thuộc space → thành viên space đó / ADMIN; không thuộc space nào (tạo từ trang /test-cases) → mọi người đã đăng nhập. Lọc theo space → phải đọc được space đó. Ghi: test case gắn space → quyề…",
  "time-block-comments": "Popup sự kiện / việc trên Calendar (cả tab \"Theo sản phẩm\"): phần Mô tả + Bình luận (owner 2026-10-28). Server action = endpoint POST public → mọi hàm tự validate (zod — src/lib/calendar-discussion.ts) + kiểm quyền:",
  "time-block-product": "Calendar ↔ sản phẩm (owner 2026-10-28): (1) sản phẩm của 1 việc → form sự kiện hiện \"theo công việc\"; (2) 1 sự kiện theo id → tab \"Theo sản phẩm\" bấm chip giờ mở đúng popup sự kiện của Lịch. Server action = endpoint POST public → tự valida…",
  "time-blocks": "",
  "time-insight": "Calendar → tab \"Phân bổ thời gian\" (?view=time&person=<id>&month=YYYY-MM): 1 người, 1 tháng — thời gian cho việc gì, hiệu quả, thời gian trống. Server action = endpoint POST public → tự validate (zod) + kiểm quyền như Calendar: đăng nhập, …",
  "time-logs": "Time log của work item (docs/AUTHZ.md): xem = xem được item; ghi giờ = quyền SỬA item (userId luôn là người gọi); xoá = người ghi (khi còn xem được item); time log của người khác = quyền \"issue.delete\" (\"Xoá việc của người khác\") của space…",
  "user-card": "Thẻ hồ sơ người dùng (popup khi bấm vào avatar / tên ở mọi nơi). Danh bạ nội bộ: mọi người đã đăng nhập xem được thông tin liên hệ công việc của đồng nghiệp (tên, chức danh, SĐT, email liên hệ, vai trò). KHÔNG trả tên đăng nhập (lộ nửa thô…",
  "weekly-goal": "Hộp thoại \"Goal tuần\" của 1 người (EXC-1797 mục 5) — mở từ tab Toàn đội và dải \"Goal tuần\" của Calendar. Xem Goal tuần của ai: như xem lịch người đó (resolveCalendarPerson — cùng space / Admin, giữ quyền 2 tab). Dự án / US lọc theo quyền đ…",
  "work-evidence": "\"Thêm bằng chứng\" trên Chi tiết việc (điện thoại — OGS-64): lưu thành bình luận của việc / subtask, mở đầu bằng nhãn \"Bằng chứng\" (src/lib/work-evidence-model.ts). Quyền = quyền bình luận (addComment: xem được việc + \"comment.create\" của s…",
  "work-item-agent-guide": "Ô \"Hướng dẫn chi tiết cho Agent\" trong panel việc (lib/agent/agent-guide-model.ts). Quyền (docs/AUTHZ.md): xem được việc → đọc; sửa = đúng quyền sửa việc như Mô tả (assertWorkItemAccess \"edit\"). API agent KHÔNG có đường ghi ô này (bot chỉ …",
  "work-item-agent-start": "Ô \"Agent bắt đầu từ\" trong Details của panel việc (lib/agent/agent-start-model.ts). Xem được việc → thấy; đổi = quyền sửa việc như các ô khác (assertWorkItemAccess \"edit\"). Bot không đổi được (tên hàm có \"Agent\" → bị chặn ở cổng chức năng …",
  "work-item-attachments": "File đính kèm của work item. File được /api/upload-work-item đẩy lên R2 (key `tasks/<workItemId>-<ms>-<tên>`) rồi mới gắn ở đây. Quyền (docs/AUTHZ.md): - Xem: xem được item (thành viên space + security level). - Gắn file: quyền SỬA item. C…",
  "work-item-bug": "3 trường \"xử lý bug\" (Root Cause / Solution / Expected Solve Date) của 1 work item loại Bug — panel chi tiết việc tự đọc (mọi màn mở panel đều dùng được). Lấy của work item, trống thì lấy của Bug liên kết (bên module Bugs / QC).",
  "work-item-delete": "",
  "work-item-demo-video": "Ô \"Quay video demo\" trong Details của panel việc (lib/agent/demo-video-model.ts). Xem được việc → thấy; đổi = quyền sửa việc như các ô khác (assertWorkItemAccess \"edit\"). API agent KHÔNG có đường ghi ô này (bot chỉ đọc — GET /tasks/KEY-12 …",
  "work-item-intake": "",
  "work-item-links": "Liên kết work item → work item / bug / test case (được phép khác space). Quyền (docs/AUTHZ.md): - Tạo: quyền SỬA item nguồn; đích phải xem được (work item: thành viên space + security level; bug / test case: thuộc space mình đọc được, hoặc…",
  "work-item-panel": "Ô người làm có nhóm \"Agent\" (bot AI) dưới người thật — trừ space CRM (chỉ người thật như cũ).",
  "work-item-repos": "Ô \"Repo\" trong panel việc: việc đụng tới những repo nào (work_item.repoKeys) — agent làm nhiều repo, docs/superpowers/specs/2026-11-10-multi-repo-agents-design.md. Quyền (docs/AUTHZ.md): xem được việc → thấy danh sách repo đang dùng (chỉ k…",
  "work-item-sprints": "Danh sách sprint 1 việc đã đi qua (bảng work_item_sprint — trigger DB ghi mỗi lần sprintId đổi, schema.prisma WorkItemSprint). Xem: quyền đọc việc. Gỡ (ghi sai): quyền sửa việc; gỡ đúng sprint hiện tại → việc về backlog qua updateWorkItem …",
  "work-item-targets": "Ô Dự án + Chỉ tiêu phục vụ trong khung chi tiết Epic / Story / Task (EXC-1791). Đổi dự án của Epic ở actions/projects.ts (setEpicProject); Story / Task không có cột dự án — dự án = dự án của Epic cha, đổi bằng ô Epic (updateWorkItem parent…",
  "work-items": "",
  "work-reminders": "Dòng \"Nhắc hạn\" của panel việc / mốc (OGS-66): người nhận, giờ nhắc, trạng thái (Chờ gửi / Đã gửi · Đã đọc|Chưa đọc / Đã hủy). Đọc / chưa đọc lấy từ Chuông đã nối (Notification.read) — chưa SENT thì không bao giờ ghi \"Đã gửi\". Ai xem được …",
  "work-week": "",
  "workload": "Tab \"Workload\" của space (OGS-79, spec 02.4): tải việc theo PIC lấy thẳng từ việc gốc + năng lực tuần (User.weeklyCapacityHours). Luật: lib/projects/workload-model.ts. Quyền: - Xem: ai xem được tab Projects của space (thành viên space Scru…"
};

export const OS_ACTIONS: readonly OsActionMeta[] = [
 {
  "id": "activity#getRecentActivity",
  "module": "activity",
  "name": "getRecentActivity",
  "kind": "read",
  "doc": "Hoạt động gần đây — cần RBAC \"activity.view\" (trang Activity cũng kiểm, guard đi cùng dữ liệu) và chỉ gồm hoạt động trong các space người xem đọc được.",
  "params": "limit?: number"
 },
 {
  "id": "all-work#getAllWork",
  "module": "all-work",
  "name": "getAllWork",
  "kind": "read",
  "doc": "",
  "params": "input: { query: string; offset: number }"
 },
 {
  "id": "app-settings#getAppearanceSettings",
  "module": "app-settings",
  "name": "getAppearanceSettings",
  "kind": "read",
  "doc": "Cài đặt đang lưu (giá trị thô, chưa ghép mặc định) cho form trang Cài đặt giao diện.",
  "params": ""
 },
 {
  "id": "app-settings#saveAppearanceSettings",
  "module": "app-settings",
  "name": "saveAppearanceSettings",
  "kind": "write",
  "doc": "Lưu cài đặt giao diện. Logo đổi / về mặc định → xoá file logo cũ trên R2 (best-effort).",
  "params": "input: { appName: null | string; logoUrl: null | string; themeColor: string }"
 },
 {
  "id": "app-settings#discardUploadedLogo",
  "module": "app-settings",
  "name": "discardUploadedLogo",
  "kind": "write",
  "doc": "Logo vừa tải lên nhưng lưu cài đặt thất bại → xoá file khỏi R2 (best-effort). Chỉ xoá file app-logo/ do route tạo và không phải logo đang dùng.",
  "params": "logoUrl: string"
 },
 {
  "id": "app-settings#getFinanceSpaceSettings",
  "module": "app-settings",
  "name": "getFinanceSpaceSettings",
  "kind": "read",
  "doc": "Space Finance đang chọn + danh sách space để chọn (tab Cài đặt → Dự án).",
  "params": ""
 },
 {
  "id": "app-settings#saveFinanceSpace",
  "module": "app-settings",
  "name": "saveFinanceSpace",
  "kind": "write",
  "doc": "Lưu Space Finance (null / \"\" = bỏ chọn).",
  "params": "spaceId: null | string"
 },
 {
  "id": "breadcrumb#getBreadcrumbLabel",
  "module": "breadcrumb",
  "name": "getBreadcrumbLabel",
  "kind": "read",
  "doc": "Nhãn breadcrumb của 1 thực thể, hoặc null khi người xem không được xem / không tồn tại. `spaceId` bắt buộc với thực thể trong space (khách hàng, chiến dịch, work item, sheet, release, dự án).",
  "params": "kind: 'customer' | 'campaign' | 'workItem' | 'sheet' | 'release' | 'project' | 'space' | 'goal' | 'bug' | 'testCase', id: string, spaceId?: undefined | string"
 },
 {
  "id": "breadcrumb#getCustomerContextTrail",
  "module": "breadcrumb",
  "name": "getCustomerContextTrail",
  "kind": "read",
  "doc": "Các cấp phía trên trang dự án / task khi mở từ hồ sơ khách. KIỂM QUYỀN TỪNG CẤP như breadcrumb thường (cùng resolver): khách — thành viên space CRM (requireSales); dự án — thành viên space + luật Riêng tư; task — loadVisibleWorkItem. Cấp không có quyền → null (client bỏ khỏi breadcrumb). Task không xem được → không trả gì (không lộ dự án / khách qua task).",
  "params": "from: string, kind: 'workItem' | 'project', id: string, spaceId: string"
 },
 {
  "id": "bugs#createBug",
  "module": "bugs",
  "name": "createBug",
  "kind": "write",
  "doc": "",
  "params": "data: { title: string; description: string; environment: 'BETA' | 'PRODUCTION'; severity: 'CRITICAL' | 'MAJOR' | 'MINOR'; status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED'; spaceId?: undefined | null | string; productId?: undefined | string; stepsToReproduce?: undefined | string; rootCause?: undefined | string; solution?: undefined | string; expectedSolveDate?: undefined | string; assigneeId?: undefined | null | string }"
 },
 {
  "id": "bugs#updateBug",
  "module": "bugs",
  "name": "updateBug",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "bugs#getBugHistory",
  "module": "bugs",
  "name": "getBugHistory",
  "kind": "read",
  "doc": "",
  "params": "bugId: string"
 },
 {
  "id": "bugs#deleteBug",
  "module": "bugs",
  "name": "deleteBug",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "bugs#addAttachment",
  "module": "bugs",
  "name": "addAttachment",
  "kind": "write",
  "doc": "",
  "params": "data: { bugId: string; fileName: string; fileUrl: string; fileSize: number; mimeType: string }"
 },
 {
  "id": "bugs#getBugAttachments",
  "module": "bugs",
  "name": "getBugAttachments",
  "kind": "read",
  "doc": "",
  "params": "bugId: string"
 },
 {
  "id": "bugs#getBugs",
  "module": "bugs",
  "name": "getBugs",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; environment?: undefined | string; severity?: undefined | string; status?: undefined | string; productId?: undefined | string; search?: undefined | string }"
 },
 {
  "id": "bugs#getBug",
  "module": "bugs",
  "name": "getBug",
  "kind": "read",
  "doc": "Bug người gọi xem được; không có / không xem được → null (trang notFound).",
  "params": "id: string"
 },
 {
  "id": "calendar-tasks#getCalendarTaskDetail",
  "module": "calendar-tasks",
  "name": "getCalendarTaskDetail",
  "kind": "read",
  "doc": "Chi tiết 1 việc (work item / subtask).",
  "params": "input: { task: { kind: 'item' | 'subtask'; id: string } }"
 },
 {
  "id": "calendar-tasks#getCalendarTaskPlan",
  "module": "calendar-tasks",
  "name": "getCalendarTaskPlan",
  "kind": "read",
  "doc": "Mốc thời gian đã xếp lên Calendar của 1 việc — mục \"Kế hoạch\" trong panel work item / subtask (Backlog). Thêm / xoá mốc đi qua createTimeBlock / deleteTimeBlock (src/actions/time-blocks.ts) → cùng luật quyền, thông báo, Google Meet.",
  "params": "input: { task: { kind: 'item' | 'subtask'; id: string } }"
 },
 {
  "id": "calendar-tasks#setCalendarTaskStatus",
  "module": "calendar-tasks",
  "name": "setCalendarTaskStatus",
  "kind": "write",
  "doc": "Đổi trạng thái (tiến độ) của việc hoặc tick / bỏ tick 1 mục checklist (subtask: DONE ↔ TODO). Work item đi qua updateWorkItem → giữ nguyên lịch sử thay đổi, đồng bộ Bug liên kết, automation, SLA, thông báo. Trả lại chi tiết mới của việc đang xem (`view`, mặc định chính việc vừa đổi).",
  "params": "input: { task: { kind: 'item' | 'subtask'; id: string }; status: 'IN_PROGRESS' | 'TODO' | 'DONE' | 'IN_REVIEW' | 'BLOCKED' | 'CANCELLED'; blockedReason?: undefined | string; view?: undefined | { kind: 'item' | 'subtask'; id: string } }"
 },
 {
  "id": "ceo-overview#getCeoOverview",
  "module": "ceo-overview",
  "name": "getCeoOverview",
  "kind": "read",
  "doc": "4 thẻ theo kỳ + bộ lọc.",
  "params": "input: unknown"
 },
 {
  "id": "ceo-overview#getCeoList",
  "module": "ceo-overview",
  "name": "getCeoList",
  "kind": "read",
  "doc": "1 trang danh sách chung của thẻ (`card`). Thẻ \"Chưa có\" → page null + lý do.",
  "params": "input: unknown"
 },
 {
  "id": "ceo-overview#exportCeoListCsv",
  "module": "ceo-overview",
  "name": "exportCeoListCsv",
  "kind": "read",
  "doc": "Xuất CSV toàn bộ danh sách của thẻ — cùng hàm chọn ID với thẻ, nên số dòng = số trên thẻ.",
  "params": "input: unknown"
 },
 {
  "id": "code-review#approveCode",
  "module": "code-review",
  "name": "approveCode",
  "kind": "write",
  "doc": "Duyệt code: ai:cho-duyet-code → bước kế sau \"Người duyệt code\" (thường ai:dang-gop + \"✅ Duyệt code — gộp vào nhánh dev\"). Quy trình tắt bước gộp → Xong / bước người sau gộp + ghi rõ \"người gộp PR\" (bộ chạy Dev không gộp).",
  "params": "input: { workItemId: string } | { subtaskId: string }"
 },
 {
  "id": "code-review#requestCodeChanges",
  "module": "code-review",
  "name": "requestCodeChanges",
  "kind": "write",
  "doc": "Góp ý (bắt buộc 1–2000 ký tự): ai:cho-duyet-code → ai:dang-code + bình luận góp ý — Agent Dev sửa tiếp trên cùng nhánh.",
  "params": "input: { workItemId: string; } & { note: string; } | { subtaskId: string; } & { note: string; }"
 },
 {
  "id": "code-review#requestFollowUp",
  "module": "code-review",
  "name": "requestFollowUp",
  "kind": "write",
  "doc": "Yêu cầu sửa tiếp (bắt buộc 1–2000 ký tự) khi việc đã xong: ai:xong → ai:dang-code + bình luận yêu cầu, việc DONE → Đang làm. Cùng người bấm được như Duyệt code / Góp ý. Agent Dev đọc như góp ý người (sửa / làm thêm trên cùng nhánh, PR mới).",
  "params": "input: { workItemId: string; } & { note: string; } | { subtaskId: string; } & { note: string; }"
 },
 {
  "id": "code-review#getAiPipeline",
  "module": "code-review",
  "name": "getAiPipeline",
  "kind": "read",
  "doc": "Chip bước AI của việc / subtask: trạng thái + (đang code) bình luận Dev mới nhất. Xem được việc là xem được.",
  "params": "input: { workItemId: string } | { subtaskId: string }"
 },
 {
  "id": "code-review#getCodeReview",
  "module": "code-review",
  "name": "getCodeReview",
  "kind": "read",
  "doc": "Dữ liệu khối \"Duyệt code\" của trang việc / panel subtask. null khi việc không ở bước có khối (codeBlockOf: chờ duyệt / đang gộp / đã xong) — trừ ca gộp hỏng (đang code, bình luận Dev mới nhất là CẦN CẬP NHẬT NHÁNH): khối thông báo chưa gộp + lý do. Xem được việc là xem được khối; canApprove tính ở server (isCodeApprover — subtask: theo việc cha) — nút chỉ là gợi ý, approveCode / requestCodeChange…",
  "params": "input: { workItemId: string } | { subtaskId: string }"
 },
 {
  "id": "comments#addComment",
  "module": "comments",
  "name": "addComment",
  "kind": "write",
  "doc": "",
  "params": "data: { content: string; } & Partial<Record<CommentParentKey | 'dealId', string>>"
 },
 {
  "id": "comments#getComments",
  "module": "comments",
  "name": "getComments",
  "kind": "read",
  "doc": "",
  "params": "params: { bugId?: any; testCaseId?: any; workItemId?: any; subtaskId?: any; goalId?: any; customerId?: any; dealId?: any }"
 },
 {
  "id": "comments#getCommentThread",
  "module": "comments",
  "name": "getCommentThread",
  "kind": "read",
  "doc": "Bình luận + cờ quyền của người xem (cho UI). Không xem được cha → rỗng, không quyền gì.",
  "params": "params: { bugId?: any; testCaseId?: any; workItemId?: any; subtaskId?: any; goalId?: any; customerId?: any; dealId?: any }"
 },
 {
  "id": "comments#updateComment",
  "module": "comments",
  "name": "updateComment",
  "kind": "write",
  "doc": "",
  "params": "id: string, content: string"
 },
 {
  "id": "comments#deleteComment",
  "module": "comments",
  "name": "deleteComment",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "corp-memory#getMemoryTree",
  "module": "corp-memory",
  "name": "getMemoryTree",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "corp-memory#getProjectMemoryTree",
  "module": "corp-memory",
  "name": "getProjectMemoryTree",
  "kind": "read",
  "doc": "Tab \"Bộ nhớ\" của trang dự án: thư mục của dự án + thư mục con (cùng luật xem với cây đầy đủ). Không thấy thư mục dự án (không đọc được space / dự án không có) → null.",
  "params": "projectId: string"
 },
 {
  "id": "corp-memory#listMemoryFolderFiles",
  "module": "corp-memory",
  "name": "listMemoryFolderFiles",
  "kind": "read",
  "doc": "File trong 1 thư mục, mới sửa trước.",
  "params": "folderId: string"
 },
 {
  "id": "corp-memory#getMemoryFile",
  "module": "corp-memory",
  "name": "getMemoryFile",
  "kind": "read",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "corp-memory#searchMemoryFiles",
  "module": "corp-memory",
  "name": "searchMemoryFiles",
  "kind": "read",
  "doc": "Tìm theo tên + nội dung (không phân biệt hoa thường), trong các thư mục người xem thấy, ≤ 50 file mới sửa trước. `withinFolderId` → chỉ trong thư mục đó + thư mục con (tab Bộ nhớ của dự án).",
  "params": "query: string, withinFolderId?: undefined | string"
 },
 {
  "id": "corp-memory#listMemoryFileVersions",
  "module": "corp-memory",
  "name": "listMemoryFileVersions",
  "kind": "read",
  "doc": "",
  "params": "fileId: string"
 },
 {
  "id": "corp-memory#getMemoryFileVersion",
  "module": "corp-memory",
  "name": "getMemoryFileVersion",
  "kind": "read",
  "doc": "",
  "params": "versionId: string"
 },
 {
  "id": "corp-memory#createMemoryFolder",
  "module": "corp-memory",
  "name": "createMemoryFolder",
  "kind": "write",
  "doc": "",
  "params": "input: { parentId: string; name: string }"
 },
 {
  "id": "corp-memory#renameMemoryFolder",
  "module": "corp-memory",
  "name": "renameMemoryFolder",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string; name: string }"
 },
 {
  "id": "corp-memory#deleteMemoryFolder",
  "module": "corp-memory",
  "name": "deleteMemoryFolder",
  "kind": "write",
  "doc": "Xoá thư mục tự tạo kèm mọi thư mục con + file bên trong. Thư mục sản phẩm / dự án / hệ thống không xoá được.",
  "params": "input: { id: string }"
 },
 {
  "id": "corp-memory#resyncProjectFolder",
  "module": "corp-memory",
  "name": "resyncProjectFolder",
  "kind": "write",
  "doc": "Thư mục dự án: dựng lại Check-in.md / Bài học.md / File plan.md.",
  "params": "input: { folderId: string }"
 },
 {
  "id": "corp-memory#createMemoryFile",
  "module": "corp-memory",
  "name": "createMemoryFile",
  "kind": "write",
  "doc": "",
  "params": "input: { folderId: string; name: string; contentMd: string; summary?: undefined | string; note?: undefined | string; source?: undefined | 'manual' | 'upload' }"
 },
 {
  "id": "corp-memory#updateMemoryFile",
  "module": "corp-memory",
  "name": "updateMemoryFile",
  "kind": "write",
  "doc": "Sửa tên / nội dung / tóm tắt (file người viết, tải lên, agent ghi). Mỗi lần lưu 1 bản lịch sử.",
  "params": "input: { id: string; name?: undefined | string; contentMd?: undefined | string; summary?: undefined | string; note?: undefined | string; expectedUpdatedAt?: undefined | string }"
 },
 {
  "id": "corp-memory#deleteMemoryFile",
  "module": "corp-memory",
  "name": "deleteMemoryFile",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string }"
 },
 {
  "id": "corp-memory#restoreMemoryFileVersion",
  "module": "corp-memory",
  "name": "restoreMemoryFileVersion",
  "kind": "write",
  "doc": "Khôi phục: lưu nội dung + tên của bản cũ thành bản mới (lịch sử giữ đủ).",
  "params": "input: { versionId: string }"
 },
 {
  "id": "crm-campaign#listCampaigns",
  "module": "crm-campaign",
  "name": "listCampaigns",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "crm-campaign#getCampaign",
  "module": "crm-campaign",
  "name": "getCampaign",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, campaignId: string"
 },
 {
  "id": "crm-campaign#getCustomerCampaigns",
  "module": "crm-campaign",
  "name": "getCustomerCampaigns",
  "kind": "read",
  "doc": "Chiến dịch có khách này (thẻ khách hàng).",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-campaign#createCampaign",
  "module": "crm-campaign",
  "name": "createCampaign",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; } & { name: string; description?: string | null | undefined; status?: 'DONE' | 'CANCELLED' | 'PLANNED' | 'RUNNING' | undefined; startDate?: string | null | undefined; endDate?: string | null | undefined; ownerId?: string | null | undefined; }"
 },
 {
  "id": "crm-campaign#updateCampaign",
  "module": "crm-campaign",
  "name": "updateCampaign",
  "kind": "write",
  "doc": "",
  "params": "campaignId: string, data: { name?: undefined | string; description?: undefined | null | string; status?: undefined | 'DONE' | 'CANCELLED' | 'PLANNED' | 'RUNNING'; startDate?: undefined | null | string; endDate?: undefined | null | string; ownerId?: undefined | null | string }"
 },
 {
  "id": "crm-campaign#deleteCampaign",
  "module": "crm-campaign",
  "name": "deleteCampaign",
  "kind": "write",
  "doc": "Xoá chiến dịch + danh sách khách trong đó (khách, deal, hoạt động đã ghi trên thẻ khách giữ nguyên).",
  "params": "campaignId: string"
 },
 {
  "id": "crm-campaign#getPickableCustomers",
  "module": "crm-campaign",
  "name": "getPickableCustomers",
  "kind": "read",
  "doc": "Khách của space để chọn thêm vào chiến dịch (kèm cờ đã có trong chiến dịch).",
  "params": "campaignId: string"
 },
 {
  "id": "crm-campaign#addCampaignContacts",
  "module": "crm-campaign",
  "name": "addCampaignContacts",
  "kind": "write",
  "doc": "Thêm khách (bỏ qua khách đã có). Người thực hiện mặc định = người phụ trách chiến dịch.",
  "params": "campaignId: string, customerIds: string[]"
 },
 {
  "id": "crm-campaign#removeCampaignContacts",
  "module": "crm-campaign",
  "name": "removeCampaignContacts",
  "kind": "write",
  "doc": "",
  "params": "campaignId: string, contactIds: string[]"
 },
 {
  "id": "crm-campaign#assignCampaignContacts",
  "module": "crm-campaign",
  "name": "assignCampaignContacts",
  "kind": "write",
  "doc": "Đổi người thực hiện cho nhiều khách (null = bỏ gán).",
  "params": "campaignId: string, contactIds: string[], assigneeId: null | string"
 },
 {
  "id": "crm-campaign#updateCampaignContact",
  "module": "crm-campaign",
  "name": "updateCampaignContact",
  "kind": "write",
  "doc": "Ghi kết quả 1 khách + ghi 1 hoạt động lên thẻ khách.",
  "params": "contactId: string, data: { status: 'PENDING' | 'CONTACTED' | 'UNREACHABLE' | 'INTERESTED' | 'NOT_INTERESTED'; reasonId?: undefined | null | string; note?: undefined | null | string }"
 },
 {
  "id": "crm-campaign#linkCampaignContactDeal",
  "module": "crm-campaign",
  "name": "linkCampaignContactDeal",
  "kind": "write",
  "doc": "Gắn deal (deal của đúng khách này, cùng space) vào khách trong chiến dịch — dùng sau khi tạo deal từ chiến dịch hoặc chọn deal có sẵn. Tự chuyển kết quả sang \"Có nhu cầu\" + ghi hoạt động. dealId null = gỡ liên kết.",
  "params": "contactId: string, dealId: null | string"
 },
 {
  "id": "crm-campaign#getCustomerDealOptions",
  "module": "crm-campaign",
  "name": "getCustomerDealOptions",
  "kind": "read",
  "doc": "Deal hiện có của khách (để gắn vào chiến dịch).",
  "params": "contactId: string"
 },
 {
  "id": "crm-campaign#listCampaignReasons",
  "module": "crm-campaign",
  "name": "listCampaignReasons",
  "kind": "read",
  "doc": "Lý do thất bại (có sẵn danh sách mặc định khi space chưa có).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-campaign#createCampaignReason",
  "module": "crm-campaign",
  "name": "createCampaignReason",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, name: string"
 },
 {
  "id": "crm-campaign#updateCampaignReason",
  "module": "crm-campaign",
  "name": "updateCampaignReason",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; active?: undefined | false | true }"
 },
 {
  "id": "crm-campaign#deleteCampaignReason",
  "module": "crm-campaign",
  "name": "deleteCampaignReason",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "crm-campaign#getDealCampaigns",
  "module": "crm-campaign",
  "name": "getDealCampaigns",
  "kind": "read",
  "doc": "Chiến dịch đã chuyển khách thành deal này (trang deal → link ngược về chiến dịch).",
  "params": "dealId: string"
 },
 {
  "id": "crm-customer-360#getCustomer360",
  "module": "crm-customer-360",
  "name": "getCustomer360",
  "kind": "read",
  "doc": "Header trang khách: thông tin + deal đang mở / thắng / thua + tương tác gần nhất + số mục các tab.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-360#getCustomerDeals",
  "module": "crm-customer-360",
  "name": "getCustomerDeals",
  "kind": "read",
  "doc": "Mọi deal của khách (mới nhất trước, tối đa 500).",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-activities#getCustomerActivities",
  "module": "crm-customer-activities",
  "name": "getCustomerActivities",
  "kind": "read",
  "doc": "",
  "params": "input: { customerId: string; page?: undefined | number; type?: undefined | null | 'CALL' | 'MEETING' | 'EMAIL' | 'MESSAGE' | 'VISIT' | 'NOTE'; followUp?: undefined | null | 'open' | 'overdue' | 'done' }"
 },
 {
  "id": "crm-customer-activities#getCustomerFollowUps",
  "module": "crm-customer-activities",
  "name": "getCustomerFollowUps",
  "kind": "read",
  "doc": "Việc cần làm còn mở của 1 khách (mọi người được giao), hạn sớm nhất trước — khối \"Việc cần làm\" trên dòng thời gian.",
  "params": "input: { customerId: string }"
 },
 {
  "id": "crm-customer-activities#createCustomerActivity",
  "module": "crm-customer-activities",
  "name": "createCustomerActivity",
  "kind": "write",
  "doc": "Ghi hoạt động / việc cần làm: quyền sửa KHÁCH ĐÓ — khách mình phụ trách (\"customer.edit_own\") hoặc \"customer.edit\" (Người xem không ghi được; Thành viên không ghi lên khách của người khác). Có follow up → tạo / gắn task + dòng nối khách ↔ task + tương tác trong CÙNG MỘT GIAO DỊCH (AC5: lỗi thì không có tương tác, task hay dòng nối nào).",
  "params": "input: { customerId: string; type: 'CALL' | 'MEETING' | 'EMAIL' | 'NOTE'; title?: undefined | null | string; note?: undefined | null | string; occurredAt?: undefined | string; dealId?: undefined | null | string; followUpAt?: undefined | null | string; followUpNote?: undefined | null | string; followUpById?: undefined | null | string; participants?: undefined | { kind: 'user'; id: string; } | { kind: 'contact'; id: string; } | { kind: 'text'; name: string; }[]; commitment?: undefined | null | string; documents?: undefined | { kind: 'MINUTES' | 'BRIEF' | 'QUOTE' | 'OTHER'; url: string; name?: string | undefined; restricted?: boolean | undefined; }[]; followUpTask?: undefined | null | { mode: 'create'; task: unknown } | { mode: 'link'; workItemId: string } }"
 },
 {
  "id": "crm-customer-activities#updateCustomerActivity",
  "module": "crm-customer-activities",
  "name": "updateCustomerActivity",
  "kind": "write",
  "doc": "Sửa: người tạo có \"customer.edit_own\" (hoặc ADMIN) — hoạt động của người khác không ai sửa được. Đánh dấu \"đã làm\" việc tiếp theo (chỉ gửi `followUpDone`): thêm người được giao (kể cả khi không có quyền sửa khách). Chưa có task follow up thì thêm được (tạo / gắn) — cùng giao dịch như lúc tạo.",
  "params": "id: string, input: { type?: undefined | 'CALL' | 'MEETING' | 'EMAIL' | 'MESSAGE' | 'VISIT' | 'NOTE'; title?: undefined | null | string; note?: undefined | null | string; occurredAt?: undefined | string; dealId?: undefined | null | string; followUpAt?: undefined | null | string; followUpNote?: undefined | null | string; followUpById?: undefined | null | string; participants?: undefined | { kind: 'user'; id: string; } | { kind: 'contact'; id: string; } | { kind: 'text'; name: string; }[]; commitment?: undefined | null | string; documents?: undefined | { kind: 'MINUTES' | 'BRIEF' | 'QUOTE' | 'OTHER'; url: string; name?: string | undefined; restricted?: boolean | undefined; }[]; followUpTask?: undefined | null | { mode: 'create'; task: unknown } | { mode: 'link'; workItemId: string }; followUpDone?: undefined | false | true }"
 },
 {
  "id": "crm-customer-activities#deleteCustomerActivity",
  "module": "crm-customer-activities",
  "name": "deleteCustomerActivity",
  "kind": "write",
  "doc": "Xoá: của mình cần \"customer.edit_own\"; của người khác cần \"customer.activity.delete\" (ADMIN luôn được).",
  "params": "id: string"
 },
 {
  "id": "crm-customer-activities#getCustomerChangeLogs",
  "module": "crm-customer-activities",
  "name": "getCustomerChangeLogs",
  "kind": "read",
  "doc": "Lịch sử đổi thông tin khách (mới nhất trước).",
  "params": "input: { customerId: string; page?: undefined | number }"
 },
 {
  "id": "crm-customer-activities#getMyCustomerFollowUps",
  "module": "crm-customer-activities",
  "name": "getMyCustomerFollowUps",
  "kind": "read",
  "doc": "Việc chăm sóc khách cần làm của tôi (đến hạn / quá hạn, chưa xong) trong space.",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-brief#getCustomerBrief",
  "module": "crm-customer-brief",
  "name": "getCustomerBrief",
  "kind": "read",
  "doc": "Brief hiện tại + Notes cũ + cờ sửa được.",
  "params": "customerId: string"
 },
 {
  "id": "crm-customer-brief#saveCustomerBrief",
  "module": "crm-customer-brief",
  "name": "saveCustomerBrief",
  "kind": "write",
  "doc": "Lưu brief. `baseVersionId` = bản đang sửa (null khi chưa có bản nào).",
  "params": "customerId: string, input: { content: string; baseVersionId: null | string }"
 },
 {
  "id": "crm-customer-brief#listCustomerBriefVersions",
  "module": "crm-customer-brief",
  "name": "listCustomerBriefVersions",
  "kind": "read",
  "doc": "Danh sách bản, mới nhất trước.",
  "params": "customerId: string"
 },
 {
  "id": "crm-customer-brief#getCustomerBriefVersion",
  "module": "crm-customer-brief",
  "name": "getCustomerBriefVersion",
  "kind": "read",
  "doc": "1 bản (kèm nội dung) — để so với bản hiện tại.",
  "params": "customerId: string, versionId: string"
 },
 {
  "id": "crm-customer-brief#restoreCustomerBriefVersion",
  "module": "crm-customer-brief",
  "name": "restoreCustomerBriefVersion",
  "kind": "write",
  "doc": "Khôi phục bản cũ = lưu nội dung bản đó thành bản mới. Trùng nội dung hiện tại → \"unchanged\".",
  "params": "customerId: string, input: { versionId: string; baseVersionId: null | string }"
 },
 {
  "id": "crm-customer-catalogs#listCustomerCatalog",
  "module": "crm-customer-catalogs",
  "name": "listCustomerCatalog",
  "kind": "read",
  "doc": "Danh sách mục kèm số khách (trang Cài đặt) — thành viên space CRM xem được. Space còn trống → nạp giá trị mặc định.",
  "params": "kind: 'industry' | 'profileStatus', spaceId: string"
 },
 {
  "id": "crm-customer-catalogs#createCustomerCatalogItem",
  "module": "crm-customer-catalogs",
  "name": "createCustomerCatalogItem",
  "kind": "write",
  "doc": "Thêm mục vào cuối danh sách; tên trùng trong space (không phân biệt hoa thường) bị chặn.",
  "params": "kind: 'industry' | 'profileStatus', data: { spaceId: string; name: string; color?: undefined | null | string }"
 },
 {
  "id": "crm-customer-catalogs#updateCustomerCatalogItem",
  "module": "crm-customer-catalogs",
  "name": "updateCustomerCatalogItem",
  "kind": "write",
  "doc": "Đổi tên / màu (chỉ Trạng thái hồ sơ) / Ngừng dùng (ẩn khỏi ô chọn, khách cũ vẫn giữ) / Dùng lại 1 mục.",
  "params": "kind: 'industry' | 'profileStatus', id: string, data: { name?: undefined | string; active?: undefined | false | true; color?: undefined | null | string }"
 },
 {
  "id": "crm-customer-catalogs#deleteCustomerCatalogItem",
  "module": "crm-customer-catalogs",
  "name": "deleteCustomerCatalogItem",
  "kind": "write",
  "doc": "Xoá chỉ khi chưa khách nào dùng — đang có khách thì \"Ngừng dùng\". Khách gắn vào đúng lúc xoá: khoá ngoại SET NULL.",
  "params": "kind: 'industry' | 'profileStatus', id: string"
 },
 {
  "id": "crm-customer-catalogs#reorderCustomerCatalog",
  "module": "crm-customer-catalogs",
  "name": "reorderCustomerCatalog",
  "kind": "write",
  "doc": "Sắp xếp lại: `orderedIds` = toàn bộ mục của space theo thứ tự mới.",
  "params": "kind: 'industry' | 'profileStatus', spaceId: string, orderedIds: string[]"
 },
 {
  "id": "crm-customer-excel#getCustomerExcelMeta",
  "module": "crm-customer-excel",
  "name": "getCustomerExcelMeta",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-excel#previewCustomerImport",
  "module": "crm-customer-excel",
  "name": "previewCustomerImport",
  "kind": "read",
  "doc": "Bước 1: kiểm file, KHÔNG ghi gì.",
  "params": "spaceId: string, table: string[][]"
 },
 {
  "id": "crm-customer-excel#commitCustomerImport",
  "module": "crm-customer-excel",
  "name": "commitCustomerImport",
  "kind": "write",
  "doc": "Bước 2: kiểm lại từ đầu rồi ghi theo lô 500 dòng / transaction. Dòng lỗi không chặn dòng hợp lệ. OGS-57: khách mới nhận mã CUS (bộ đếm dùng chung với form); tên trùng khách đã có / dòng trước → bỏ qua dòng, báo lỗi (kiểm lại trong transaction, khoá theo space — người khác vừa tạo cùng tên cũng bị bắt).",
  "params": "spaceId: string, table: string[][], mode: 'skip' | 'update'"
 },
 {
  "id": "crm-customer-excel#exportCustomers",
  "module": "crm-customer-excel",
  "name": "exportCustomers",
  "kind": "read",
  "doc": "Dữ liệu file xuất — `customerIds` = các khách đang hiện theo bộ lọc (null = tất cả).",
  "params": "spaceId: string, customerIds: null | string[]"
 },
 {
  "id": "crm-customer-groups#listCustomerGroups",
  "module": "crm-customer-groups",
  "name": "listCustomerGroups",
  "kind": "read",
  "doc": "Danh sách nhóm kèm số khách (trang Cài đặt) — thành viên space CRM xem được.",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-groups#createCustomerGroup",
  "module": "crm-customer-groups",
  "name": "createCustomerGroup",
  "kind": "write",
  "doc": "Thêm nhóm vào cuối danh sách; tên trùng trong space (không phân biệt hoa thường) bị chặn.",
  "params": "data: { spaceId: string; name: string }"
 },
 {
  "id": "crm-customer-groups#updateCustomerGroup",
  "module": "crm-customer-groups",
  "name": "updateCustomerGroup",
  "kind": "write",
  "doc": "Đổi tên / Ngừng dùng / Dùng lại 1 nhóm. Ngừng dùng: ẩn khỏi ô chọn nhóm, khách cũ vẫn giữ nhóm.",
  "params": "id: string, data: { name?: undefined | string; active?: undefined | false | true }"
 },
 {
  "id": "crm-customer-groups#deleteCustomerGroup",
  "module": "crm-customer-groups",
  "name": "deleteCustomerGroup",
  "kind": "write",
  "doc": "Xoá chỉ khi chưa khách nào thuộc nhóm — đang có khách thì \"Ngừng dùng\" (giống Nguồn lead, spec mục 9). Khách thêm vào nhóm đúng lúc xoá vẫn an toàn: khoá ngoại SET NULL đưa khách về \"Chưa có nhóm\".",
  "params": "id: string"
 },
 {
  "id": "crm-customer-groups#reorderCustomerGroups",
  "module": "crm-customer-groups",
  "name": "reorderCustomerGroups",
  "kind": "write",
  "doc": "Sắp xếp lại: `orderedIds` = toàn bộ nhóm của space theo thứ tự mới.",
  "params": "spaceId: string, orderedIds: string[]"
 },
 {
  "id": "crm-customer-import#undoCustomerImport",
  "module": "crm-customer-import",
  "name": "undoCustomerImport",
  "kind": "write",
  "doc": "Hoàn tác cả lô (luật OGS-70) — ghi người / lúc hoàn tác. Có hồ sơ vướng → dừng, trả danh sách, không xoá gì.",
  "params": "spaceId: string, code: string"
 },
 {
  "id": "crm-customer-import#listCustomerImportBatches",
  "module": "crm-customer-import",
  "name": "listCustomerImportBatches",
  "kind": "read",
  "doc": "Lịch sử lô Nhập khách của space (mới nhất trước).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-info#getCustomerInfo",
  "module": "crm-customer-info",
  "name": "getCustomerInfo",
  "kind": "read",
  "doc": "Thông tin hồ sơ (OGS-59) cho phần Thông tin của tab. 3 trường hoá đơn chỉ có khi người xem có quyền.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-info#getCustomerContacts",
  "module": "crm-customer-info",
  "name": "getCustomerContacts",
  "kind": "read",
  "doc": "Đầu mối của khách: chính trước, còn hiệu lực trước, rồi theo ngày tạo.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-info#createCustomerContact",
  "module": "crm-customer-info",
  "name": "createCustomerContact",
  "kind": "write",
  "doc": "Thêm đầu mối. Đặt làm chính → đầu mối chính cũ tự bỏ chính. Trả danh sách mới.",
  "params": "customerId: string, data: { fullName: string; title?: undefined | null | string; company?: undefined | null | string; role?: undefined | null | '' | 'DECISION' | 'OPERATION' | 'ACCOUNTING'; email?: undefined | null | string; phone?: undefined | null | string; channel?: undefined | null | '' | 'EMAIL' | 'OTHER' | 'PHONE' | 'ZALO'; isPrimary?: undefined | false | true; isActive?: undefined | false | true }"
 },
 {
  "id": "crm-customer-info#updateCustomerContact",
  "module": "crm-customer-info",
  "name": "updateCustomerContact",
  "kind": "write",
  "doc": "Sửa đầu mối (gửi đủ form). Đặt làm chính → đầu mối chính cũ tự bỏ chính.",
  "params": "contactId: string, data: { fullName: string; title?: undefined | null | string; company?: undefined | null | string; role?: undefined | null | '' | 'DECISION' | 'OPERATION' | 'ACCOUNTING'; email?: undefined | null | string; phone?: undefined | null | string; channel?: undefined | null | '' | 'EMAIL' | 'OTHER' | 'PHONE' | 'ZALO'; isPrimary?: undefined | false | true; isActive?: undefined | false | true }"
 },
 {
  "id": "crm-customer-info#deleteCustomerContact",
  "module": "crm-customer-info",
  "name": "deleteCustomerContact",
  "kind": "write",
  "doc": "Xoá đầu mối (giao diện hỏi xác nhận trước). Xoá đầu mối chính không chặn — kể cả khách đang Active (spec mục 9).",
  "params": "contactId: string"
 },
 {
  "id": "crm-customer-insights#getCustomerInsightAccess",
  "module": "crm-customer-insights",
  "name": "getCustomerInsightAccess",
  "kind": "read",
  "doc": "Có hiện loại \"Insight KH\" trong form Gửi phản hồi không — người không xem được khách ở space CRM nào thì ẩn.",
  "params": ""
 },
 {
  "id": "crm-customer-insights#searchInsightCustomers",
  "module": "crm-customer-insights",
  "name": "searchInsightCustomers",
  "kind": "read",
  "doc": "Ô chọn khách của form Insight KH: chỉ khách thuộc các space CRM người gọi xem được; tìm theo tên / SĐT / công ty.",
  "params": "input: { query?: undefined | string }"
 },
 {
  "id": "crm-customer-insights#createCustomerInsight",
  "module": "crm-customer-insights",
  "name": "createCustomerInsight",
  "kind": "write",
  "doc": "Lưu insight cho 1 khách. spaceId lấy từ khách (spec mục 6). Không tạo gì trên bảng Discovery.",
  "params": "input: { customerId: string; title: string; description?: undefined | null | string }"
 },
 {
  "id": "crm-customer-insights#listCustomerInsights",
  "module": "crm-customer-insights",
  "name": "listCustomerInsights",
  "kind": "read",
  "doc": "Mọi insight của 1 khách, mới nhất lên đầu — thẻ \"Insight KH\" ở trang chi tiết khách. Ai xem được khách thì xem được.",
  "params": "customerId: string"
 },
 {
  "id": "crm-customer-list#getCustomerListSnapshot",
  "module": "crm-customer-list",
  "name": "getCustomerListSnapshot",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-metrics#getCustomerListMetrics",
  "module": "crm-customer-metrics",
  "name": "getCustomerListMetrics",
  "kind": "read",
  "doc": "Gộp theo customerId — 1 truy vấn mỗi loại cho cả space (không N+1).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-overview#getCustomerLastInteraction",
  "module": "crm-customer-overview",
  "name": "getCustomerLastInteraction",
  "kind": "read",
  "doc": "Tương tác gần nhất với khách: hoạt động chăm sóc hoặc bình luận về khách (lấy cái mới hơn). null = chưa có.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-profile#getCustomerProfile",
  "module": "crm-customer-profile",
  "name": "getCustomerProfile",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-profile#updateCustomerProfile",
  "module": "crm-customer-profile",
  "name": "updateCustomerProfile",
  "kind": "write",
  "doc": "Sửa hồ sơ khách — chỉ ghi trường client gửi. Mỗi trường đổi ghi 1 dòng CustomerChangeLog.",
  "params": "customerId: string, data: { country?: undefined | null | string; province?: undefined | null | string; startDate?: undefined | null | string; referrerId?: undefined | null | string; strengths?: undefined | null | string; weaknesses?: undefined | null | string }"
 },
 {
  "id": "crm-customer-sheet#updateCustomerCells",
  "module": "crm-customer-sheet",
  "name": "updateCustomerCells",
  "kind": "write",
  "doc": "Lưu các ô của Sheet khách hàng trong 1 space (tối đa 500 ô / lần). Không phải thành viên space → lỗi chung; còn lại trả kết quả từng ô (ok / lỗi + lý do). Ô trùng (cùng khách + cột) → lấy giá trị sau cùng.",
  "params": "spaceId: string, cells: { customerId: string; column: string; value: null | string }[]"
 },
 {
  "id": "crm-customer-stages#getCustomerPageCrmLookups",
  "module": "crm-customer-stages",
  "name": "getCustomerPageCrmLookups",
  "kind": "read",
  "doc": "Người xem có dùng được Stage khách hàng không (thành viên space CRM) + danh mục cho Sheet. null = không dùng được → trang Khách hàng ẩn cột Stage (spec EXC-2191 mục 8).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-customer-stages#moveCustomerStage",
  "module": "crm-customer-stages",
  "name": "moveCustomerStage",
  "kind": "write",
  "doc": "Đổi stage của 1 khách: lưu stage + ghi 1 dòng lịch sử \"Stage khách hàng: A → B\" (tên stage lúc đổi). EXC-2218: stage đích gắn trường Ngày và trường của khách đang trống → ghi ngày hôm nay (giờ VN) + 1 dòng lịch sử của trường đó, chung transaction với đổi stage. Ghi ngày lỗi thì đổi stage lại 1 lần không kèm ngày — ghi ngày không được làm hỏng việc đổi stage (spec mục 9). Không cần quyền thêm: ai …",
  "params": "input: { spaceId: string; customerId: string; stageId: string }"
 },
 {
  "id": "crm-customer-stages#getCustomerStageName",
  "module": "crm-customer-stages",
  "name": "getCustomerStageName",
  "kind": "read",
  "doc": "Tên stage hiện tại của 1 khách (chi tiết khách — chỉ đọc).",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-stages#listCustomerStages",
  "module": "crm-customer-stages",
  "name": "listCustomerStages",
  "kind": "read",
  "doc": "",
  "params": "input: { spaceId: string }"
 },
 {
  "id": "crm-customer-stages#listCustomerStageDateFields",
  "module": "crm-customer-stages",
  "name": "listCustomerStageDateFields",
  "kind": "read",
  "doc": "Trường tuỳ chỉnh dạng Ngày của khách trong space — lựa chọn của ô \"Tự điền ngày vào trường\" (EXC-2218).",
  "params": "input: { spaceId: string }"
 },
 {
  "id": "crm-customer-stages#setCustomerStageDateField",
  "module": "crm-customer-stages",
  "name": "setCustomerStageDateField",
  "kind": "write",
  "doc": "Gắn / bỏ trường Ngày tự điền cho 1 stage (EXC-2218) — cùng quyền cài stage; trường phải cùng space, của khách, dạng Ngày.",
  "params": "input: { spaceId: string; stageId: string; dateFieldId: null | string }"
 },
 {
  "id": "crm-customer-stages#createCustomerStage",
  "module": "crm-customer-stages",
  "name": "createCustomerStage",
  "kind": "write",
  "doc": "",
  "params": "input: { spaceId: string; name: string }"
 },
 {
  "id": "crm-customer-stages#renameCustomerStage",
  "module": "crm-customer-stages",
  "name": "renameCustomerStage",
  "kind": "write",
  "doc": "",
  "params": "input: { spaceId: string; stageId: string; name: string }"
 },
 {
  "id": "crm-customer-stages#deleteCustomerStage",
  "module": "crm-customer-stages",
  "name": "deleteCustomerStage",
  "kind": "write",
  "doc": "Xoá stage: khách đang ở stage đó (gồm khách chưa có stage nếu xoá stage đầu) chuyển hẳn về stage đầu tiên còn lại, mỗi khách 1 dòng lịch sử (spec mục 9). Không xoá stage cuối cùng.",
  "params": "input: { spaceId: string; stageId: string }"
 },
 {
  "id": "crm-customer-stages#reorderCustomerStages",
  "module": "crm-customer-stages",
  "name": "reorderCustomerStages",
  "kind": "write",
  "doc": "Sắp xếp lại: `stageIds` = toàn bộ stage của space theo thứ tự mới.",
  "params": "input: { spaceId: string; stageIds: string[] }"
 },
 {
  "id": "crm-customer-timeline#getCustomerTimeline",
  "module": "crm-customer-timeline",
  "name": "getCustomerTimeline",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, customerId: string, limit?: number, filter?: 'CALL' | 'MEETING' | 'EMAIL' | 'NOTE' | 'all' | 'system'"
 },
 {
  "id": "crm-customer-work#getCustomerWork",
  "module": "crm-customer-work",
  "name": "getCustomerWork",
  "kind": "read",
  "doc": "Dữ liệu tab: dự án + task đã gắn khách mà người xem xem được.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-customer-work#searchCustomerLinkableTasks",
  "module": "crm-customer-work",
  "name": "searchCustomerLinkableTasks",
  "kind": "read",
  "doc": "Tìm task theo mã TASK-#### (vd \"TASK-0042\"), mã cũ (vd \"OGS-55\" — cả task ở Backlog) hoặc tiêu đề, trong các space người dùng xem được. Kết quả đánh dấu task đã gắn.",
  "params": "spaceId: string, customerId: string, query: string"
 },
 {
  "id": "crm-customer-work#linkCustomerTask",
  "module": "crm-customer-work",
  "name": "linkCustomerTask",
  "kind": "write",
  "doc": "Gắn task có sẵn vào khách. Đã gắn → { status: \"already\" } (không tạo dòng mới).",
  "params": "spaceId: string, customerId: string, workItemId: string"
 },
 {
  "id": "crm-customer-work#unlinkCustomerTask",
  "module": "crm-customer-work",
  "name": "unlinkCustomerTask",
  "kind": "write",
  "doc": "Gỡ liên kết khách ↔ task (task gốc giữ nguyên).",
  "params": "spaceId: string, customerId: string, workItemId: string"
 },
 {
  "id": "crm-customer-work#searchCustomerLinkableProjects",
  "module": "crm-customer-work",
  "name": "searchCustomerLinkableProjects",
  "kind": "read",
  "doc": "Tìm dự án theo tên trong các dự án người dùng xem được (mọi space).",
  "params": "spaceId: string, customerId: string, query: string"
 },
 {
  "id": "crm-customer-work#linkCustomerProject",
  "module": "crm-customer-work",
  "name": "linkCustomerProject",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, customerId: string, projectId: string"
 },
 {
  "id": "crm-customer-work#unlinkCustomerProject",
  "module": "crm-customer-work",
  "name": "unlinkCustomerProject",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, customerId: string, projectId: string"
 },
 {
  "id": "crm-customer-work#setCustomerTaskStatus",
  "module": "crm-customer-work",
  "name": "setCustomerTaskStatus",
  "kind": "write",
  "doc": "Đổi trạng thái task gốc — gọi updateWorkItem (kiểm quyền sửa ở space gốc, ghi lịch sử, Board / Backlog thấy ngay). updateWorkItem kiểm điều kiện trạng thái đích (OGS-35): PIC, lý do khi Bị chặn (`blockedReason`), minh chứng khi Xong.",
  "params": "spaceId: string, customerId: string, workItemId: string, status: string, blockedReason?: undefined | string"
 },
 {
  "id": "crm-customer-work#setCustomerTaskDeadline",
  "module": "crm-customer-work",
  "name": "setCustomerTaskDeadline",
  "kind": "write",
  "doc": "Đổi \"Hạn (ngày giờ)\" của task gốc (ISO hoặc null = xoá) — updateWorkItem ghi luôn ô ngày cũ theo GMT+7.",
  "params": "spaceId: string, customerId: string, workItemId: string, deadlineAt: null | string"
 },
 {
  "id": "crm-customer-work#listCustomerProjectEpics",
  "module": "crm-customer-work",
  "name": "listCustomerProjectEpics",
  "kind": "read",
  "doc": "Nhóm việc (Epic) của 1 dự án đã gắn khách — để chọn khi \"Tạo task\" trong dự án.",
  "params": "spaceId: string, customerId: string, projectId: string"
 },
 {
  "id": "crm-customer-work#createCustomerTask",
  "module": "crm-customer-work",
  "name": "createCustomerTask",
  "kind": "write",
  "doc": "Tạo task (form chuẩn: loại User Story / Task, tên, mô tả, người làm, hạn ngày giờ) và gắn luôn khách. Không chọn dự án = task follow up chỉ gắn khách (không sinh dự án). Kiểm quyền tạo ở space gốc trước (planCustomerTask); task + dòng nối ghi CÙNG MỘT GIAO DỊCH (OGS-65).",
  "params": "spaceId: string, customerId: string, input: { typeId: string; title: string; description?: undefined | string; assigneeId?: undefined | string; projectId?: undefined | string; epicId?: undefined | string; targetSpaceId?: undefined | string; deadlineAt?: undefined | string; status?: undefined | string; priority?: undefined | string; estimate?: undefined | number; collaboratorIds?: undefined | string[]; reviewerId?: undefined | string; inputLinks?: undefined | string[]; resultLinks?: undefined | string[]; blockedReason?: undefined | string; remindUserIds?: undefined | string[]; remindAt?: undefined | string }"
 },
 {
  "id": "crm-customer-work#createProjectForCustomer",
  "module": "crm-customer-work",
  "name": "createProjectForCustomer",
  "kind": "write",
  "doc": "Tạo Dự án (bản ghi Project, mã PRJ kế tiếp) trong space CRM của khách (\"Clients\") và gắn luôn khách — nút tạo của hồ sơ khách tạo thẳng Dự án (OGS-142). Quyền: thành viên space CRM xem được khách + có quyền tạo việc ở space đó (như \"Tạo dự án\" ở tab Dự án). PIC (mặc định ở form = người phụ trách khách) phải là người, thành viên space; Ngày bắt đầu trống → hôm nay (giờ VN).",
  "params": "spaceId: string, customerId: string, input: { name: string; ownerId?: undefined | null | string; startDate?: undefined | null | string }"
 },
 {
  "id": "crm-deal-import#previewDealImport",
  "module": "crm-deal-import",
  "name": "previewDealImport",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, table: string[][]"
 },
 {
  "id": "crm-deal-import#commitDealImport",
  "module": "crm-deal-import",
  "name": "commitDealImport",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, table: string[][], mapping: { statuses: Record<string, string>; products: Record<string, string>; sources: Record<string, string>; owners: Record<string, string> }, mode: 'skip' | 'update'"
 },
 {
  "id": "crm-deals#getCustomerDealTab",
  "module": "crm-deals",
  "name": "getCustomerDealTab",
  "kind": "read",
  "doc": "Deal của khách mà người xem thấy (security level) + danh mục cho form. Tối đa 500 deal, mới nhất trước.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "crm-deals#getDealWonResult",
  "module": "crm-deals",
  "name": "getDealWonResult",
  "kind": "read",
  "doc": "Gọi ngay sau khi deal vào nhóm Thắng: dự án vừa tạo (để báo \"Đã tạo dự án PRJ…\") + có hỏi đổi trạng thái khách không.",
  "params": "dealId: string"
 },
 {
  "id": "crm-lead-report#getLeadReport",
  "module": "crm-lead-report",
  "name": "getLeadReport",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, filters: { year: number; period: 'custom' | 'year' | 'q1' | 'q2' | 'q3' | 'q4' | 'm6' | 'm4' | 'm1' | 'm2' | 'm3' | 'm5' | 'm10' | 'm7' | 'm8' | 'm9' | 'm11' | 'm12'; from: null | string; to: null | string; granularity: 'month' | 'week'; serviceIds: string[]; sourceIds: string[]; leadByIds: string[] }"
 },
 {
  "id": "crm-lead-report#getLeadSegmentDeals",
  "module": "crm-lead-report",
  "name": "getLeadSegmentDeals",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, filters: { year: number; period: 'custom' | 'year' | 'q1' | 'q2' | 'q3' | 'q4' | 'm6' | 'm4' | 'm1' | 'm2' | 'm3' | 'm5' | 'm10' | 'm7' | 'm8' | 'm9' | 'm11' | 'm12'; from: null | string; to: null | string; granularity: 'month' | 'week'; serviceIds: string[]; sourceIds: string[]; leadByIds: string[] }, segment: { bucket: string; kind: 'source' | 'phase' | 'person'; key: string; part?: undefined | 'open' | 'all' | 'won' }"
 },
 {
  "id": "crm-leads#getLeadOptions",
  "module": "crm-leads",
  "name": "getLeadOptions",
  "kind": "read",
  "doc": "Danh mục chọn — thành viên space CRM; space khác / không phải thành viên → rỗng.",
  "params": "spaceId: string"
 },
 {
  "id": "crm-leads#listLeadSources",
  "module": "crm-leads",
  "name": "listLeadSources",
  "kind": "read",
  "doc": "Danh sách nguồn kèm số khách / deal đang dùng (trang Settings).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-leads#createLeadSource",
  "module": "crm-leads",
  "name": "createLeadSource",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; color?: undefined | string }"
 },
 {
  "id": "crm-leads#updateLeadSource",
  "module": "crm-leads",
  "name": "updateLeadSource",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; color?: undefined | string; active?: undefined | false | true }"
 },
 {
  "id": "crm-leads#deleteLeadSource",
  "module": "crm-leads",
  "name": "deleteLeadSource",
  "kind": "write",
  "doc": "Xoá chỉ khi chưa khách / deal nào dùng — đang dùng thì \"Ngừng dùng\" (spec 7.1).",
  "params": "id: string"
 },
 {
  "id": "crm-leads#reorderLeadSources",
  "module": "crm-leads",
  "name": "reorderLeadSources",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, orderedIds: string[]"
 },
 {
  "id": "crm-partners#listCrmPartners",
  "module": "crm-partners",
  "name": "listCrmPartners",
  "kind": "read",
  "doc": "Đối tác của space (theo tên) kèm số khách đang dùng — thành viên space CRM xem được.",
  "params": "spaceId: string"
 },
 {
  "id": "crm-partners#createCrmPartner",
  "module": "crm-partners",
  "name": "createCrmPartner",
  "kind": "write",
  "doc": "Thêm đối tác; tên trùng trong space (không phân biệt hoa thường) bị chặn.",
  "params": "data: { spaceId: string; name: string; relation?: undefined | null | string }"
 },
 {
  "id": "crm-partners#updateCrmPartner",
  "module": "crm-partners",
  "name": "updateCrmPartner",
  "kind": "write",
  "doc": "Sửa tên / quan hệ. Khách đang dùng đối tác thấy tên mới (lịch sử thay đổi giữ tên lúc đổi).",
  "params": "id: string, data: { name?: undefined | string; relation?: undefined | null | string }"
 },
 {
  "id": "crm-partners#deleteCrmPartner",
  "module": "crm-partners",
  "name": "deleteCrmPartner",
  "kind": "write",
  "doc": "Xoá chỉ khi chưa khách nào dùng — còn khách dùng thì chặn, báo số khách (khoá ngoại cũng chặn nếu khách gắn đúng lúc xoá).",
  "params": "id: string"
 },
 {
  "id": "crm-service-categories#listServiceCategories",
  "module": "crm-service-categories",
  "name": "listServiceCategories",
  "kind": "read",
  "doc": "Danh mục kèm số deal đang dùng (trang Cài đặt + ô chọn của form deal).",
  "params": "spaceId: string"
 },
 {
  "id": "crm-service-categories#createServiceCategory",
  "module": "crm-service-categories",
  "name": "createServiceCategory",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string }"
 },
 {
  "id": "crm-service-categories#updateServiceCategory",
  "module": "crm-service-categories",
  "name": "updateServiceCategory",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; active?: undefined | false | true }"
 },
 {
  "id": "crm-service-categories#deleteServiceCategory",
  "module": "crm-service-categories",
  "name": "deleteServiceCategory",
  "kind": "write",
  "doc": "Xoá chỉ khi chưa deal nào dùng — đang dùng thì \"Ngừng dùng\".",
  "params": "id: string"
 },
 {
  "id": "crm-service-categories#reorderServiceCategories",
  "module": "crm-service-categories",
  "name": "reorderServiceCategories",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, orderedIds: string[]"
 },
 {
  "id": "crm#getPipelineStages",
  "module": "crm",
  "name": "getPipelineStages",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "crm#createPipelineStage",
  "module": "crm",
  "name": "createPipelineStage",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; color?: undefined | string; phase?: undefined | string; spaceId: string }"
 },
 {
  "id": "crm#updatePipelineStage",
  "module": "crm",
  "name": "updatePipelineStage",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; color?: undefined | string; phase?: undefined | string }"
 },
 {
  "id": "crm#deletePipelineStage",
  "module": "crm",
  "name": "deletePipelineStage",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "crm#getCustomers",
  "module": "crm",
  "name": "getCustomers",
  "kind": "read",
  "doc": "Khách của space. `search` (OGS-57): tên, mã KH (CUS / KH), công ty, email, SĐT — không phân biệt hoa thường (OGS-93: bỏ tìm theo Mã cũ). Trang Khách hàng nạp cả danh sách 1 lần rồi tìm / lọc / view ở trình duyệt (src/lib/crm/customer-list-filter.ts — cùng luật tìm); số deal mở, việc tới hạn, tương tác gần nhất gộp theo khách ở getCustomerListMetrics (không truy vấn từng dòng).",
  "params": "spaceId: string, filters?: undefined | { search?: undefined | string; tag?: undefined | string }"
 },
 {
  "id": "crm#createCustomer",
  "module": "crm",
  "name": "createCustomer",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; email?: undefined | string; phone?: undefined | string; company?: undefined | string; address?: undefined | string; notes?: undefined | string; tags?: undefined | string; spaceId: string; ownerId?: undefined | string; leadSourceId?: undefined | string; industryId?: undefined | string; profileStatusId?: undefined | string; legalEntity?: undefined | string; brand?: undefined | string; website?: undefined | string; partnerId?: undefined | string; contactUnknownReason?: undefined | string; taxCode?: undefined | string; invoiceName?: undefined | string; billingAddress?: undefined | string; primaryContact?: undefined | { fullName: string; title?: undefined | null | string; phone?: undefined | null | string; email?: undefined | null | string } }"
 },
 {
  "id": "crm#updateCustomer",
  "module": "crm",
  "name": "updateCustomer",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "crm#changeCustomerCode",
  "module": "crm",
  "name": "changeCustomerCode",
  "kind": "write",
  "doc": "Đổi Mã KH (OGS-93) — CHỈ Admin hệ thống (User.role ADMIN), kiểm ở dòng đầu. Mã mới đúng dạng CUS + 3 chữ số, không trùng khách nào trong space (trùng → nêu tên khách đang giữ). 1 transaction: cập nhật mã + nâng bộ đếm CUS bằng GREATEST (không lùi) + ghi Lịch sử thay đổi \"Mã KH: X → Y\". Lỗi → không ghi gì. Deal / dự án / việc / hoạt động nối theo id → không đổi.",
  "params": "customerId: string, newCode: string"
 },
 {
  "id": "crm#deleteCustomer",
  "module": "crm",
  "name": "deleteCustomer",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "crm#deleteCustomers",
  "module": "crm",
  "name": "deleteCustomers",
  "kind": "write",
  "doc": "Xoá nhiều khách đã chọn trong 1 space (danh sách khách CRM). Cùng luật với deleteCustomer cho TỪNG khách: quyền \"của mình / của người khác\". Khách không xoá được → bỏ qua, trả lý do (không huỷ cả lô).",
  "params": "spaceId: string, ids: string[]"
 },
 {
  "id": "custom-fields#getCustomFields",
  "module": "custom-fields",
  "name": "getCustomFields",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "custom-fields#createCustomField",
  "module": "custom-fields",
  "name": "createCustomField",
  "kind": "write",
  "doc": "",
  "params": "data: CustomFieldInput & { spaceId: string; entity?: string | undefined; }"
 },
 {
  "id": "custom-fields#updateCustomField",
  "module": "custom-fields",
  "name": "updateCustomField",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; type?: undefined | string; description?: undefined | string; options?: undefined | string[]; required?: undefined | false | true; defaultValue?: undefined | string; workItemTypeIds?: undefined | string[] }"
 },
 {
  "id": "custom-fields#deleteCustomField",
  "module": "custom-fields",
  "name": "deleteCustomField",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "custom-fields#reorderCustomFields",
  "module": "custom-fields",
  "name": "reorderCustomFields",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, orderedIds: string[]"
 },
 {
  "id": "custom-fields#getCustomFieldValues",
  "module": "custom-fields",
  "name": "getCustomFieldValues",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "custom-fields#setCustomFieldValue",
  "module": "custom-fields",
  "name": "setCustomFieldValue",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, customFieldId: string, value: string"
 },
 {
  "id": "custom-fields#getCustomerCustomFields",
  "module": "custom-fields",
  "name": "getCustomerCustomFields",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "custom-fields#getCustomerFieldValues",
  "module": "custom-fields",
  "name": "getCustomerFieldValues",
  "kind": "read",
  "doc": "",
  "params": "customerId: string"
 },
 {
  "id": "custom-fields#getCustomerListFieldValues",
  "module": "custom-fields",
  "name": "getCustomerListFieldValues",
  "kind": "read",
  "doc": "Trường tuỳ chỉnh khách + giá trị của MỌI khách trong space — 1 lần cho cả danh sách khách (cột ẩn / hiện, EXC-1477), không truy vấn riêng từng khách. Không phải thành viên space → rỗng.",
  "params": "spaceId: string"
 },
 {
  "id": "custom-fields#setCustomerFieldValue",
  "module": "custom-fields",
  "name": "setCustomerFieldValue",
  "kind": "write",
  "doc": "Sửa 1 trường tuỳ chỉnh của khách — thành viên space + quyền sửa KHÁCH ĐÓ (src/lib/crm/customer-permissions.ts: \"customer.edit\", hoặc \"customer.edit_own\" khi mình phụ trách); ghi lịch sử \"cf:<id>\" khi đổi.",
  "params": "customerId: string, customFieldId: string, value: string"
 },
 {
  "id": "dashboard#getDashboardStats",
  "module": "dashboard",
  "name": "getDashboardStats",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getBugsByEnvironment",
  "module": "dashboard",
  "name": "getBugsByEnvironment",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getBugsByStatus",
  "module": "dashboard",
  "name": "getBugsByStatus",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getMonthlyBugTrend",
  "module": "dashboard",
  "name": "getMonthlyBugTrend",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getBugsByPerson",
  "module": "dashboard",
  "name": "getBugsByPerson",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getBugsByProduct",
  "module": "dashboard",
  "name": "getBugsByProduct",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getDailyBugTimeline",
  "module": "dashboard",
  "name": "getDailyBugTimeline",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getSeverityEnvHeatmap",
  "module": "dashboard",
  "name": "getSeverityEnvHeatmap",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getKpiLeaderboard",
  "module": "dashboard",
  "name": "getKpiLeaderboard",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "dashboard#getCumulativeBugFlow",
  "module": "dashboard",
  "name": "getCumulativeBugFlow",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; sprintId?: undefined | string; productId?: undefined | string; dateRange?: undefined | string }"
 },
 {
  "id": "demo-routes#getDemoRoutes",
  "module": "demo-routes",
  "name": "getDemoRoutes",
  "kind": "read",
  "doc": "Dữ liệu màn hình: mọi sản phẩm, mọi repo đã đăng ký, dòng mặc định + các kênh nhóm chọn được.",
  "params": ""
 },
 {
  "id": "demo-routes#setDemoRoute",
  "module": "demo-routes",
  "name": "setDemoRoute",
  "kind": "write",
  "doc": "Đặt group nhận demo cho 1 dòng; `channelId` null = bỏ ghép (việc đó rơi xuống phần sau: repo → mặc định).",
  "params": "input: { kind: string; refKey: string; channelId: null | string }"
 },
 {
  "id": "discussions#listDiscussions",
  "module": "discussions",
  "name": "listDiscussions",
  "kind": "read",
  "doc": "Phiên còn US chờ của space (≤ 30 ngày, chưa ẩn), mới nhất trước; `projectId` = chỉ phiên của dự án đó (trang dự án).",
  "params": "input: { spaceId: string; projectId?: undefined | null | string }"
 },
 {
  "id": "discussions#getDiscussion",
  "module": "discussions",
  "name": "getDiscussion",
  "kind": "read",
  "doc": "Chi tiết 1 phiên cho hộp duyệt (mọi US kể cả đã quyết; canDecide = được đưa vào / bỏ / sửa).",
  "params": "id: string"
 },
 {
  "id": "discussions#updateDiscussionStory",
  "module": "discussions",
  "name": "updateDiscussionStory",
  "kind": "write",
  "doc": "Sửa tại chỗ 1 US còn chờ duyệt: chỉ trường gửi lên (cùng giới hạn độ dài như lúc tạo).",
  "params": "input: { id: string; title?: undefined | string; story?: undefined | string; acceptance?: undefined | string[]; priority?: undefined | 'HIGH' | 'MEDIUM' | 'LOW' }"
 },
 {
  "id": "discussions#decideDiscussionStories",
  "module": "discussions",
  "name": "decideDiscussionStories",
  "kind": "write",
  "doc": "Đưa vào Discovery (`add`) / bỏ (`drop`) theo id US. US đã quyết / không thuộc phiên → `skipped` (không huỷ cả lệnh).",
  "params": "input: { sessionId: string; add: string[]; drop: string[] }"
 },
 {
  "id": "discussions#hideDiscussion",
  "module": "discussions",
  "name": "hideDiscussion",
  "kind": "write",
  "doc": "Ẩn phiên khỏi khung đề xuất (US giữ nguyên; link phiên vẫn mở được).",
  "params": "id: string"
 },
 {
  "id": "enterprise#getSecurityLevels",
  "module": "enterprise",
  "name": "getSecurityLevels",
  "kind": "read",
  "doc": "Ngày từ client: undefined → undefined (giữ nguyên), null / \"\" → null, chuỗi ngày không hợp lệ → ActionError.",
  "params": "spaceId: string"
 },
 {
  "id": "enterprise#createSecurityLevel",
  "module": "enterprise",
  "name": "createSecurityLevel",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; description?: undefined | string; userIds?: undefined | string[] }"
 },
 {
  "id": "enterprise#updateSecurityLevel",
  "module": "enterprise",
  "name": "updateSecurityLevel",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; description?: undefined | string; userIds?: undefined | string[] }"
 },
 {
  "id": "enterprise#deleteSecurityLevel",
  "module": "enterprise",
  "name": "deleteSecurityLevel",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "enterprise#getAutomationRules",
  "module": "enterprise",
  "name": "getAutomationRules",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "enterprise#createAutomationRule",
  "module": "enterprise",
  "name": "createAutomationRule",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; trigger: string; conditions?: undefined | { field: string; op: string; value: string; }[]; actions?: undefined | { type: string; params: Record<string, unknown>; }[]; enabled?: undefined | false | true }"
 },
 {
  "id": "enterprise#updateAutomationRule",
  "module": "enterprise",
  "name": "updateAutomationRule",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; trigger?: undefined | string; enabled?: undefined | false | true; conditions?: undefined | { field: string; op: string; value: string; }[]; actions?: undefined | { type: string; params: Record<string, unknown>; }[] }"
 },
 {
  "id": "enterprise#deleteAutomationRule",
  "module": "enterprise",
  "name": "deleteAutomationRule",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "enterprise#getSlaDefinitions",
  "module": "enterprise",
  "name": "getSlaDefinitions",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "enterprise#createSlaDefinition",
  "module": "enterprise",
  "name": "createSlaDefinition",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; description?: undefined | string; startStatus?: undefined | string; stopStatus?: undefined | string; goalMinutes: number; filterTypeId?: undefined | string; filterPriority?: undefined | string }"
 },
 {
  "id": "enterprise#deleteSlaDefinition",
  "module": "enterprise",
  "name": "deleteSlaDefinition",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "enterprise#getNotificationRules",
  "module": "enterprise",
  "name": "getNotificationRules",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "enterprise#createNotificationRule",
  "module": "enterprise",
  "name": "createNotificationRule",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; event: string; recipients?: undefined | { type: string; value?: string | undefined; }[]; channels?: undefined | string[]; enabled?: undefined | false | true }"
 },
 {
  "id": "enterprise#deleteNotificationRule",
  "module": "enterprise",
  "name": "deleteNotificationRule",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "enterprise#getPermissionSchemes",
  "module": "enterprise",
  "name": "getPermissionSchemes",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "enterprise#getSavedQueries",
  "module": "enterprise",
  "name": "getSavedQueries",
  "kind": "write",
  "doc": "",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "enterprise#createSavedQuery",
  "module": "enterprise",
  "name": "createSavedQuery",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; query: string; spaceId?: undefined | string; shared?: undefined | false | true }"
 },
 {
  "id": "enterprise#deleteSavedQuery",
  "module": "enterprise",
  "name": "deleteSavedQuery",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "enterprise#runJqlSearch",
  "module": "enterprise",
  "name": "runJqlSearch",
  "kind": "write",
  "doc": "Tìm work item bằng JQL-lite: có spaceId → phải đọc được space đó; luôn lọc theo space đọc được + security level. Không lọc `intake` → chỉ việc đã vào Backlog (parseJql thêm IN_DELIVERY); `intake = PROPOSED|NEXT|LATER` để xem Discovery.",
  "params": "jql: string, spaceId?: undefined | string"
 },
 {
  "id": "epics#getEpics",
  "module": "epics",
  "name": "getEpics",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { status?: undefined | string; productId?: undefined | string; goalId?: undefined | string; spaceId?: undefined | string; includeProposals?: undefined | false | true }"
 },
 {
  "id": "epics#getEpic",
  "module": "epics",
  "name": "getEpic",
  "kind": "read",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "epics#createEpic",
  "module": "epics",
  "name": "createEpic",
  "kind": "write",
  "doc": "",
  "params": "data: { title: string; description?: undefined | string; priority?: undefined | string; startDate?: undefined | string; endDate?: undefined | string; productId?: undefined | string; goalId?: undefined | string; assigneeId?: undefined | string; spaceId: string }"
 },
 {
  "id": "epics#updateEpic",
  "module": "epics",
  "name": "updateEpic",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "epics#deleteEpic",
  "module": "epics",
  "name": "deleteEpic",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "epics#getEpicsTimeline",
  "module": "epics",
  "name": "getEpicsTimeline",
  "kind": "read",
  "doc": "",
  "params": "productId?: undefined | string"
 },
 {
  "id": "feedback#createFeedback",
  "module": "feedback",
  "name": "createFeedback",
  "kind": "write",
  "doc": "Không có spaceId (nút tròn góc màn hình — OGS-8): ai đăng nhập cũng gửi được, kể cả người ngoài space / dự án Riêng tư (không mở thêm quyền xem); vào dự án nhận phản hồi (env FEEDBACK_PROJECT_ID, tìm theo ID) — space lấy từ dự án, loại luôn là User Story, không gắn sản phẩm. Dự án không có → FEEDBACK_INBOX_MISSING, không tạo gì, ghi log. Có spaceId (nút Add trên tab Discovery): vào bảng của space…",
  "params": "data: { title: string; description?: undefined | string; feedbackType: 'US' | 'BUG' | 'IDEA'; spaceId?: undefined | string; productId?: undefined | null | string; projectId?: undefined | null | string }"
 },
 {
  "id": "feedback#getFeedbacks",
  "module": "feedback",
  "name": "getFeedbacks",
  "kind": "read",
  "doc": "projectId: chỉ feedback gắn dự án đó (tab Discovery của trang dự án — EXC-1563); không có → cả bảng của space.",
  "params": "spaceId?: undefined | string, projectId?: undefined | string"
 },
 {
  "id": "feedback#updateFeedback",
  "module": "feedback",
  "name": "updateFeedback",
  "kind": "write",
  "doc": "Cập nhật feedback. Chuyển sang APPROVED = tự đưa vào Backlog (tạo work item nếu chưa có). Trả về mã work item vừa tạo (nếu có) để UI báo.",
  "params": "id: string, data: { title?: undefined | string; description?: undefined | null | string; feedbackType?: undefined | 'US' | 'BUG' | 'IDEA'; status?: undefined | 'NEW' | 'DISCOVERY' | 'REVIEWING' | 'APPROVED' | 'REJECTED'; reach?: undefined | number; impact?: undefined | number; effort?: undefined | number; assigneeId?: undefined | null | string; productId?: undefined | null | string; projectId?: undefined | null | string; epicId?: undefined | null | string; sprintId?: undefined | null | string; category?: undefined | null | string; targetMonth?: undefined | null | string }"
 },
 {
  "id": "feedback#getFeedbackEpics",
  "module": "feedback",
  "name": "getFeedbackEpics",
  "kind": "read",
  "doc": "Epic của space chứa bảng (người xem thấy được — security level) — chọn để gom feedback; item tạo khi Approved nằm dưới epic.",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "feedback#getFeedbackProjects",
  "module": "feedback",
  "name": "getFeedbackProjects",
  "kind": "read",
  "doc": "Dự án của space chứa bảng — lựa chọn cho cột \"Dự án\" (EXC-1563). Thành viên space xem được mọi dự án của space.",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "feedback#getFeedbackProjectTargets",
  "module": "feedback",
  "name": "getFeedbackProjectTargets",
  "kind": "read",
  "doc": "Chỉ tiêu của 1 dự án trong space chứa bảng — lựa chọn cho cột \"Chỉ tiêu\" và thứ tự nhóm khi Group by \"Chỉ tiêu\". Dự án không thuộc space / Riêng tư người xem không thấy → [] (không lộ tên chỉ tiêu).",
  "params": "spaceId: string, projectId: string"
 },
 {
  "id": "feedback#setFeedbackTargets",
  "module": "feedback",
  "name": "setFeedbackTargets",
  "kind": "write",
  "doc": "Lưu cả bộ chỉ tiêu của 1 feedback (thay toàn bộ). Quyền = sửa được feedback đó (như updateFeedback: \"issue.edit\", hoặc \"issue.edit_own\" với feedback của mình). Chỉ tiêu phải thuộc dự án hiện tại của feedback — gọi thẳng với chỉ tiêu dự án khác bị chặn, không ghi gì.",
  "params": "input: { feedbackId: string; targetIds: string[] }"
 },
 {
  "id": "feedback#getFeedbackSprints",
  "module": "feedback",
  "name": "getFeedbackSprints",
  "kind": "read",
  "doc": "Sprint chưa kết thúc của space phát triển (đang chạy trước, rồi tới sprint lên kế hoạch).",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "feedback#getFeedbackThemes",
  "module": "feedback",
  "name": "getFeedbackThemes",
  "kind": "read",
  "doc": "Tên theme: danh sách đã lưu + theme đang dùng mà chưa có trong danh sách.",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "feedback#addFeedbackTheme",
  "module": "feedback",
  "name": "addFeedbackTheme",
  "kind": "write",
  "doc": "Thêm theme = thêm 1 lựa chọn cho field Theme (không đụng feedback nào) → \"issue.edit_own\": ai sửa được feedback của mình cũng gõ theme mới được từ ô chọn (updateFeedback).",
  "params": "name: string, spaceId?: undefined | string"
 },
 {
  "id": "feedback#renameFeedbackTheme",
  "module": "feedback",
  "name": "renameFeedbackTheme",
  "kind": "write",
  "doc": "Đổi tên theme — mọi feedback đang gắn theme cũ chuyển sang tên mới (trùng tên có sẵn = gộp). Ghi đè hàng loạt: \"issue.delete\".",
  "params": "oldName: string, newName: string, spaceId?: undefined | string"
 },
 {
  "id": "feedback#deleteFeedbackTheme",
  "module": "feedback",
  "name": "deleteFeedbackTheme",
  "kind": "write",
  "doc": "Xoá theme — feedback đang gắn theme đó trở về \"không theme\". \"issue.delete\".",
  "params": "name: string, spaceId?: undefined | string"
 },
 {
  "id": "feedback#getFeedbackActivity",
  "module": "feedback",
  "name": "getFeedbackActivity",
  "kind": "read",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "feedback#addFeedbackComment",
  "module": "feedback",
  "name": "addFeedbackComment",
  "kind": "write",
  "doc": "",
  "params": "id: string, content: string"
 },
 {
  "id": "feedback#deleteFeedback",
  "module": "feedback",
  "name": "deleteFeedback",
  "kind": "write",
  "doc": "Xoá feedback (\"issue.delete\", hoặc \"issue.delete_own\" với feedback của mình). Work item đã tạo trong Backlog vẫn giữ (chỉ mất liên kết); comment / insight bị xoá theo.",
  "params": "id: string"
 },
 {
  "id": "feedback#updateFeedbackComment",
  "module": "feedback",
  "name": "updateFeedbackComment",
  "kind": "write",
  "doc": "",
  "params": "commentId: string, content: string"
 },
 {
  "id": "feedback#deleteFeedbackComment",
  "module": "feedback",
  "name": "deleteFeedbackComment",
  "kind": "write",
  "doc": "",
  "params": "commentId: string"
 },
 {
  "id": "feedback#addFeedbackInsight",
  "module": "feedback",
  "name": "addFeedbackInsight",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { content: string; link?: undefined | string }"
 },
 {
  "id": "feedback#updateFeedbackInsight",
  "module": "feedback",
  "name": "updateFeedbackInsight",
  "kind": "write",
  "doc": "",
  "params": "insightId: string, data: { content: string; link?: undefined | string }"
 },
 {
  "id": "feedback#deleteFeedbackInsight",
  "module": "feedback",
  "name": "deleteFeedbackInsight",
  "kind": "write",
  "doc": "",
  "params": "insightId: string"
 },
 {
  "id": "feedback#getFeedbackFieldSettings",
  "module": "feedback",
  "name": "getFeedbackFieldSettings",
  "kind": "read",
  "doc": "",
  "params": "spaceId?: undefined | string"
 },
 {
  "id": "feedback#saveFeedbackFieldSetting",
  "module": "feedback",
  "name": "saveFeedbackFieldSetting",
  "kind": "write",
  "doc": "Mô tả field = cấu hình bảng của space: \"space.manage\".",
  "params": "key: string, description: string, spaceId?: undefined | string"
 },
 {
  "id": "field-layout#getFieldLayout",
  "module": "field-layout",
  "name": "getFieldLayout",
  "kind": "read",
  "doc": "Get the field layout for a specific work item type (trang cấu hình field). Không đọc được → layout mặc định.",
  "params": "workItemTypeId: string"
 },
 {
  "id": "field-layout#getFieldLayoutForPanel",
  "module": "field-layout",
  "name": "getFieldLayoutForPanel",
  "kind": "read",
  "doc": "Get field layout for panel — uses work type ID. `spaceId` phải khớp space của loại, ngược lại layout mặc định.",
  "params": "spaceId: string, workItemTypeId: null | string"
 },
 {
  "id": "field-layout#saveFieldLayout",
  "module": "field-layout",
  "name": "saveFieldLayout",
  "kind": "write",
  "doc": "Save the layout for a specific work item type (cấu hình space → OWNER / ADMIN).",
  "params": "spaceId: string, workItemTypeId: string, items: { fieldKey: string; section: string; sortOrder: number; width: string }[]"
 },
 {
  "id": "global-search#searchGlobal",
  "module": "global-search",
  "name": "searchGlobal",
  "kind": "read",
  "doc": "Tìm khách / deal / dự án / task người gọi xem được. Từ khoá dưới 2 ký tự → không tìm (groups rỗng). Kết quả: mỗi nhóm tối đa 5 dòng (đúng mã đứng đầu) + tổng đã lọc quyền; nhóm không có dòng nào bị bỏ; nhóm có dòng đúng mã đứng đầu.",
  "params": "query: unknown"
 },
 {
  "id": "goal-attachments#attachGoalFile",
  "module": "goal-attachments",
  "name": "attachGoalFile",
  "kind": "write",
  "doc": "Lưu file đã upload (qua /api/upload-goal) vào goal.",
  "params": "input: { goalId: string; fileName: string; fileUrl: string; fileSize: number; mimeType: string }"
 },
 {
  "id": "goal-attachments#removeGoalFile",
  "module": "goal-attachments",
  "name": "removeGoalFile",
  "kind": "write",
  "doc": "Gỡ file khỏi goal: xoá object trên R2 (best-effort, chỉ file goal không còn ai dùng) rồi xoá record.",
  "params": "rawId: string"
 },
 {
  "id": "goal-epics#getGoalEpics",
  "module": "goal-epics",
  "name": "getGoalEpics",
  "kind": "read",
  "doc": "Epic đang gắn với goal (tab Epic), nhóm theo space ở client. `canEdit` = được gỡ epic khỏi goal.",
  "params": "goalId: string"
 },
 {
  "id": "goal-epics#searchEpicsToLink",
  "module": "goal-epics",
  "name": "searchEpicsToLink",
  "kind": "read",
  "doc": "Tìm epic CHƯA gắn goal để gắn vào goal (theo tên hoặc mã \"APP-12\"). Chỉ epic user được sửa.",
  "params": "query: string"
 },
 {
  "id": "goal-epics#getEpicGoalPickerData",
  "module": "goal-epics",
  "name": "getEpicGoalPickerData",
  "kind": "read",
  "doc": "Ô \"Goal\" trên epic: user có xem goal được không, có sửa epic được không, + danh sách goal để chọn.",
  "params": "epicId: string"
 },
 {
  "id": "goal-epics#setEpicGoal",
  "module": "goal-epics",
  "name": "setEpicGoal",
  "kind": "write",
  "doc": "Gắn / gỡ goal cho 1 epic. goalId = null để gỡ.",
  "params": "epicId: string, goalId: null | string"
 },
 {
  "id": "goal-epics#getSpaceTimelineGoals",
  "module": "goal-epics",
  "name": "getSpaceTimelineGoals",
  "kind": "read",
  "doc": "Goal hiện trên Timeline của space: goal có ≥1 epic (user thấy được) của space này gắn tới. Người ngoài space không đọc được gì của space (ném như assertSpaceAccess). Không có `goals.view` → canView=false, không trả goal nào (timeline vẫn chạy, ẩn phần goal).",
  "params": "spaceId: string"
 },
 {
  "id": "goal-key-results#createKeyResult",
  "module": "goal-key-results",
  "name": "createKeyResult",
  "kind": "write",
  "doc": "",
  "params": "input: { goalId: string; title: string; description?: undefined | null | string; ownerId?: undefined | null | string; startDate?: unknown; endDate?: unknown; targetValue?: undefined | null | number; currentValue?: undefined | null | number }"
 },
 {
  "id": "goal-key-results#updateKeyResult",
  "module": "goal-key-results",
  "name": "updateKeyResult",
  "kind": "write",
  "doc": "",
  "params": "id: string, input: { title?: undefined | string; description?: undefined | null | string; ownerId?: undefined | null | string; startDate?: unknown; targetValue?: undefined | null | number }"
 },
 {
  "id": "goal-key-results#deleteKeyResult",
  "module": "goal-key-results",
  "name": "deleteKeyResult",
  "kind": "write",
  "doc": "",
  "params": "rawId: string"
 },
 {
  "id": "goal-kr-detail#getKeyResultDetail",
  "module": "goal-kr-detail",
  "name": "getKeyResultDetail",
  "kind": "read",
  "doc": "Meeting review của KR + danh sách user (cho picker) — nạp khi mở popup KR.",
  "params": "keyResultId: string"
 },
 {
  "id": "goal-kr-detail#createKeyResultMeeting",
  "module": "goal-kr-detail",
  "name": "createKeyResultMeeting",
  "kind": "write",
  "doc": "",
  "params": "data: { keyResultId: string; title: string; scheduledAt: string; notes?: undefined | null | string; blockers?: undefined | null | string; meetingUrl?: undefined | null | string; attendeeIds?: undefined | string[] }"
 },
 {
  "id": "goal-kr-detail#setKeyResultMeetingStatus",
  "module": "goal-kr-detail",
  "name": "setKeyResultMeetingStatus",
  "kind": "write",
  "doc": "",
  "params": "data: { meetingId: string; status: string; conclusion?: undefined | null | string }"
 },
 {
  "id": "goal-kr-detail#deleteKeyResultMeeting",
  "module": "goal-kr-detail",
  "name": "deleteKeyResultMeeting",
  "kind": "write",
  "doc": "",
  "params": "rawMeetingId: string"
 },
 {
  "id": "goal-meetings#createGoalMeeting",
  "module": "goal-meetings",
  "name": "createGoalMeeting",
  "kind": "write",
  "doc": "Meeting review goal + action plan. Mọi thao tác = sửa goal (goals.edit, hoặc goals.edit_own khi là PIC / người tạo).",
  "params": "input: { goalId: string; title: string; scheduledAt: unknown; slippageReason?: undefined | string; blockers?: undefined | string; notes?: undefined | string; attendeeIds?: undefined | string[]; meetingUrl?: undefined | string }"
 },
 {
  "id": "goal-meetings#setMeetingStatus",
  "module": "goal-meetings",
  "name": "setMeetingStatus",
  "kind": "write",
  "doc": "",
  "params": "input: { meetingId: string; status: 'CANCELLED' | 'COMPLETED' | 'SCHEDULED'; conclusion?: undefined | string }"
 },
 {
  "id": "goal-meetings#createActionItem",
  "module": "goal-meetings",
  "name": "createActionItem",
  "kind": "write",
  "doc": "",
  "params": "input: { goalId: string; title: string; meetingId?: undefined | string; description?: undefined | string; assigneeId?: undefined | null | string; dueDate?: unknown }"
 },
 {
  "id": "goal-meetings#setActionItemStatus",
  "module": "goal-meetings",
  "name": "setActionItemStatus",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string; status: 'IN_PROGRESS' | 'DONE' | 'CANCELLED' | 'OPEN' }"
 },
 {
  "id": "goal-notes#getGoalNotes",
  "module": "goal-notes",
  "name": "getGoalNotes",
  "kind": "read",
  "doc": "",
  "params": "goalId: string"
 },
 {
  "id": "goal-notes#createGoalNote",
  "module": "goal-notes",
  "name": "createGoalNote",
  "kind": "write",
  "doc": "",
  "params": "input: { goalId: string; kind: 'DECISION' | 'LEARNING' | 'RISK'; title: string; body?: undefined | null | string; deciderId?: undefined | null | string; dueDate?: unknown; reason?: undefined | null | string }"
 },
 {
  "id": "goal-notes#updateGoalNote",
  "module": "goal-notes",
  "name": "updateGoalNote",
  "kind": "write",
  "doc": "",
  "params": "id: string, input: { title?: undefined | string; body?: undefined | null | string; resolved?: undefined | false | true; deciderId?: undefined | null | string; dueDate?: unknown; reason?: undefined | null | string; status?: undefined | 'CANCELLED' | 'OPEN' | 'DECIDED' }"
 },
 {
  "id": "goal-notes#deleteGoalNote",
  "module": "goal-notes",
  "name": "deleteGoalNote",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "goal-updates#getGoalUpdates",
  "module": "goal-updates",
  "name": "getGoalUpdates",
  "kind": "write",
  "doc": "Lịch sử update của goal hoặc KR (mới nhất trước).",
  "params": "target: { goalId: string; keyResultId?: undefined } | { keyResultId: string; goalId?: undefined }"
 },
 {
  "id": "goal-updates#createGoalUpdate",
  "module": "goal-updates",
  "name": "createGoalUpdate",
  "kind": "write",
  "doc": "Đăng update: ghi lịch sử + đặt trạng thái/điểm/ngày mục tiêu (+ Current của KR) hiện tại của goal hoặc KR.",
  "params": "input: { status: 'DONE' | 'CANCELLED' | 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'PAUSED'; body: string; goalId?: undefined | string; keyResultId?: undefined | string; score?: undefined | null | number; targetDate?: unknown; currentValue?: undefined | null | number }"
 },
 {
  "id": "goal-updates#editGoalUpdate",
  "module": "goal-updates",
  "name": "editGoalUpdate",
  "kind": "write",
  "doc": "Sửa nội dung chữ của update (không đổi trạng thái/điểm — muốn đổi thì đăng update mới).",
  "params": "id: string, input: { body: string }"
 },
 {
  "id": "goal-updates#deleteGoalUpdate",
  "module": "goal-updates",
  "name": "deleteGoalUpdate",
  "kind": "write",
  "doc": "Xoá update. Update mới nhất → goal/KR quay về update liền trước (hoặc trạng thái trước update này khi không còn update nào). Update cũ hơn → nối lại chuỗi \"giá trị trước\" của update liền sau, goal/KR giữ nguyên.",
  "params": "id: string"
 },
 {
  "id": "goals#getGoalOptions",
  "module": "goals",
  "name": "getGoalOptions",
  "kind": "read",
  "doc": "{id,title,status,parentId} cho picker (goal cha, gắn epic...). Không có `goals.view` → [] (picker trống, trang khác vẫn chạy).",
  "params": ""
 },
 {
  "id": "goals#getGoalTree",
  "module": "goals",
  "name": "getGoalTree",
  "kind": "read",
  "doc": "Cây goal cho trang /goals: goal cha → goal con, KR treo dưới goal. Query nhẹ, không tính toán.",
  "params": ""
 },
 {
  "id": "goals#getGoalTitle",
  "module": "goals",
  "name": "getGoalTitle",
  "kind": "read",
  "doc": "Tên goal cho breadcrumb (\"Goals › <tên>\").",
  "params": "id: string"
 },
 {
  "id": "goals#getGoalDetail",
  "module": "goals",
  "name": "getGoalDetail",
  "kind": "read",
  "doc": "Chi tiết 1 goal (trang /goals/[id]).",
  "params": "id: string"
 },
 {
  "id": "goals#getGoalWorkspace",
  "module": "goals",
  "name": "getGoalWorkspace",
  "kind": "read",
  "doc": "Meeting + action plan + file đính kèm của goal (các phần được giữ từ bản cũ).",
  "params": "goalId: string"
 },
 {
  "id": "goals#getGoalFormOptions",
  "module": "goals",
  "name": "getGoalFormOptions",
  "kind": "read",
  "doc": "Danh sách người dùng + sản phẩm cho picker trong form/chi tiết goal (không gồm tài khoản hệ thống — admin).",
  "params": ""
 },
 {
  "id": "goals#createGoal",
  "module": "goals",
  "name": "createGoal",
  "kind": "write",
  "doc": "",
  "params": "input: { title: string; description?: undefined | null | string; ownerId?: undefined | null | string; parentId?: undefined | null | string; productId?: undefined | null | string; startDate?: unknown; endDate?: unknown; business?: unknown }"
 },
 {
  "id": "goals#updateGoal",
  "module": "goals",
  "name": "updateGoal",
  "kind": "write",
  "doc": "",
  "params": "id: string, input: { title?: undefined | string; description?: undefined | null | string; ownerId?: undefined | string; parentId?: undefined | null | string; productId?: undefined | null | string; startDate?: unknown; indicatorType?: undefined | null | 'LAGGING' | 'LEADING'; difficulty?: undefined | null | 'MEDIUM' | 'EASY' | 'HARD' | 'STRETCH' }"
 },
 {
  "id": "goals#deleteGoal",
  "module": "goals",
  "name": "deleteGoal",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "human-step#getHumanStep",
  "module": "human-step",
  "name": "getHumanStep",
  "kind": "read",
  "doc": "Khung \"Bước: <tên> — chờ <người>\" của panel việc / subtask. null = việc không ở bước người tự thêm.",
  "params": "input: { workItemId: string } | { subtaskId: string }"
 },
 {
  "id": "human-step#completeHumanStep",
  "module": "human-step",
  "name": "completeHumanStep",
  "kind": "write",
  "doc": "Xong: việc sang bước kế theo quy trình (bước tự thêm kế, hoặc Xong).",
  "params": "input: { workItemId: string; } & { step: string; note?: string | null | undefined; } | { subtaskId: string; } & { step: string; note?: string | null | undefined; }"
 },
 {
  "id": "human-step#returnHumanStep",
  "module": "human-step",
  "name": "returnHumanStep",
  "kind": "write",
  "doc": "Trả lại: Dev sửa code (ai:dang-code) hoặc PO sửa lại yêu cầu (ai:dev-cho-tra-loi) + góp ý bắt buộc.",
  "params": "input: { workItemId: string; } & { step: string; to: HumanStepReturnTo; note: string; } | { subtaskId: string; } & { step: string; to: HumanStepReturnTo; note: string; }"
 },
 {
  "id": "labels#getLabels",
  "module": "labels",
  "name": "getLabels",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "labels#createLabel",
  "module": "labels",
  "name": "createLabel",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; color?: undefined | string; spaceId: string }"
 },
 {
  "id": "labels#deleteLabel",
  "module": "labels",
  "name": "deleteLabel",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "labels#addLabelToStory",
  "module": "labels",
  "name": "addLabelToStory",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, labelId: string"
 },
 {
  "id": "labels#removeLabelFromStory",
  "module": "labels",
  "name": "removeLabelFromStory",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, labelId: string"
 },
 {
  "id": "live-shifts#listMyLiveShifts",
  "module": "live-shifts",
  "name": "listMyLiveShifts",
  "kind": "read",
  "doc": "Ca live của người đăng nhập: ca hôm nay (kể cả đã qua) + ca trong 7 ngày tới, kèm lần check-in của mình.",
  "params": ""
 },
 {
  "id": "live-shifts#checkInLiveShift",
  "module": "live-shifts",
  "name": "checkInLiveShift",
  "kind": "read",
  "doc": "Check-in 1 ca live: chỉ người làm của sự kiện; ca phải còn là ca live gắn việc; trong khung [bắt đầu − 30 phút, hết ca] theo giờ máy chủ. Đã check-in (bấm 2 lần / thử lại sau rớt mạng, kể cả khi 2 lần gửi chạy song song) → trả bản ghi cũ.",
  "params": "input: { timeBlockId: string; note?: undefined | null | string }"
 },
 {
  "id": "lookups#getProducts",
  "module": "lookups",
  "name": "getProducts",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "lookups#getUsers",
  "module": "lookups",
  "name": "getUsers",
  "kind": "read",
  "doc": "Người chọn được (PIC, người phụ trách, người nhận…) — không gồm tài khoản hệ thống (admin, src/lib/system-users.ts).",
  "params": ""
 },
 {
  "id": "menus#saveMyMenu",
  "module": "menus",
  "name": "saveMyMenu",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string; label: string; items: { id: string; kind: 'builtin'; key: string; label?: string | null | undefined; icon?: string | null | undefined; hidden?: boolean | undefined; newTab?: boolean | undefined; } | { id: string; kind: 'link'; url: string; label: string; icon?: string | null | undefined; hidden?: boolean | undefined; newTab?: boolean | undefined; }[] }[]"
 },
 {
  "id": "menus#resetMyMenu",
  "module": "menus",
  "name": "resetMyMenu",
  "kind": "write",
  "doc": "Xoá menu cá nhân → quay về profile được gán / mặc định.",
  "params": ""
 },
 {
  "id": "menus#createMenuProfile",
  "module": "menus",
  "name": "createMenuProfile",
  "kind": "write",
  "doc": "",
  "params": "input: { name: string; description?: undefined | null | string; locked?: undefined | false | true; isDefault?: undefined | false | true; copyFromId?: undefined | null | string }"
 },
 {
  "id": "menus#updateMenuProfile",
  "module": "menus",
  "name": "updateMenuProfile",
  "kind": "write",
  "doc": "",
  "params": "input: { name: string; id: string; items: unknown; description?: undefined | null | string; locked?: undefined | false | true; isDefault?: undefined | false | true }"
 },
 {
  "id": "menus#setMenuProfileMembers",
  "module": "menus",
  "name": "setMenuProfileMembers",
  "kind": "write",
  "doc": "Đặt đúng danh sách người theo profile: người trong list → chuyển sang profile này (rời profile cũ); người đang theo profile này mà không còn trong list → về profile mặc định.",
  "params": "input: { id: string; userIds: string[] }"
 },
 {
  "id": "menus#reapplyMenuProfile",
  "module": "menus",
  "name": "reapplyMenuProfile",
  "kind": "write",
  "doc": "\"Áp dụng lại cho tất cả\": xoá menu cá nhân của người theo profile này (profile mặc định: cả người chưa được gán) → họ thấy đúng bố cục của profile.",
  "params": "profileId: string"
 },
 {
  "id": "menus#deleteMenuProfile",
  "module": "menus",
  "name": "deleteMenuProfile",
  "kind": "write",
  "doc": "",
  "params": "profileId: string"
 },
 {
  "id": "milestones#getMilestone",
  "module": "milestones",
  "name": "getMilestone",
  "kind": "read",
  "doc": "Mục mốc của panel Epic: trường bàn giao / nghiệm thu, cờ sửa, trạng thái nút Finance.",
  "params": "epicId: string"
 },
 {
  "id": "milestones#updateMilestone",
  "module": "milestones",
  "name": "updateMilestone",
  "kind": "write",
  "doc": "Sửa trường bàn giao / nghiệm thu của mốc (chỉ key gửi lên). Người sửa được dự án.",
  "params": "epicId: string, patch: Record<string, unknown>"
 },
 {
  "id": "milestones#createFinanceTaskForMilestone",
  "module": "milestones",
  "name": "createFinanceTaskForMilestone",
  "kind": "write",
  "doc": "Nút \"Tạo việc cho Finance\" của mốc: đã có việc → trả việc đó (mở việc cũ); chưa có → kiểm quyền sửa dự án + đủ 3 trường nghiệm thu + admin đã chọn space Finance, rồi tạo việc ở space Finance và gắn vào mốc trong 1 giao dịch (khoá dòng Epic → 2 lượt bấm cùng lúc chỉ tạo 1 việc, lượt sau nhận việc vừa tạo).",
  "params": "epicId: string"
 },
 {
  "id": "my-tasks#getMyTasks",
  "module": "my-tasks",
  "name": "getMyTasks",
  "kind": "read",
  "doc": "",
  "params": "input: { scope: string }"
 },
 {
  "id": "notifications#getNotifications",
  "module": "notifications",
  "name": "getNotifications",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "notifications#markAsRead",
  "module": "notifications",
  "name": "markAsRead",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "notifications#markAllAsRead",
  "module": "notifications",
  "name": "markAllAsRead",
  "kind": "write",
  "doc": "",
  "params": ""
 },
 {
  "id": "notifications#deleteNotification",
  "module": "notifications",
  "name": "deleteNotification",
  "kind": "write",
  "doc": "Xoá 1 thông báo của chính mình (id không thuộc mình → không làm gì).",
  "params": "id: string"
 },
 {
  "id": "notifications#deleteReadNotifications",
  "module": "notifications",
  "name": "deleteReadNotifications",
  "kind": "write",
  "doc": "Xoá mọi thông báo ĐÃ ĐỌC của mình.",
  "params": ""
 },
 {
  "id": "notifications#sendNotification",
  "module": "notifications",
  "name": "sendNotification",
  "kind": "write",
  "doc": "",
  "params": "data: { title: string; message: string; target: 'all' | 'selected'; link?: undefined | string; userIds?: undefined | string[] }"
 },
 {
  "id": "notifications#getSentNotifications",
  "module": "notifications",
  "name": "getSentNotifications",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "process-templates#listProcessTemplates",
  "module": "process-templates",
  "name": "listProcessTemplates",
  "kind": "read",
  "doc": "Bước 1: mẫu đang bật (phiên bản mới nhất) + giá trị lọc Service Category.",
  "params": ""
 },
 {
  "id": "process-templates#listTemplateCustomers",
  "module": "process-templates",
  "name": "listTemplateCustomers",
  "kind": "read",
  "doc": "Bước 2: mọi khách trong các space CRM người xem đọc được — kể cả khách chưa gắn dự án (OGS-114: trước đây chỉ khách đã có dự án nên khách mới bị ẩn). Chọn khách chưa có dự án → hộp gợi ý mở hồ sơ khách; áp mẫu vẫn bị chặn ở applyTemplate (customerNotLinked).",
  "params": ""
 },
 {
  "id": "process-templates#listTemplateProjects",
  "module": "process-templates",
  "name": "listTemplateProjects",
  "kind": "read",
  "doc": "Bước 2: dự án KHÁCH người gọi xem được — chỉ dự án ở space CRM (Clients); có khách → dự án cùng space với khách và đã gắn khách đó (CrmCustomerProject). Dự án của space phát triển (OGS AI OS) không bao giờ hiện (OGS-131).",
  "params": "customerId: null | string"
 },
 {
  "id": "process-templates#previewTemplateApplication",
  "module": "process-templates",
  "name": "previewTemplateApplication",
  "kind": "read",
  "doc": "Bước 3: phiên bản mẫu, các bước (kèm việc đã có), nhóm việc của dự án (+ tạo được nhóm mới không), PIC mặc định (OGS-131: người phụ trách khách → người đang áp mẫu), người chọn làm PIC được, lý do không tạo được.",
  "params": "versionId: string, projectId: string, customerId?: undefined | null | string"
 },
 {
  "id": "process-templates#applyTemplate",
  "module": "process-templates",
  "name": "applyTemplate",
  "kind": "write",
  "doc": "Tạo việc từ mẫu vào dự án. Kiểm như resolveProjectGroup (quick-create.ts): dự án đọc được, Epic thuộc dự án, quyền tạo việc ở space (planWorkItemCreate). Khách (bắt buộc) phải xem được, cùng space Clients với dự án và đã gắn dự án. Ghi hết trong 1 giao dịch (kể cả nhóm việc mới); lỗi bước nào thì không lưu gì.",
  "params": "input: { versionId: string; projectId: string; epicId: string; startDate: string; stepIds: string[]; customerId?: undefined | null | string; picId?: undefined | null | string; assignees?: undefined | Record<string, string | null>; commerceRecordId?: undefined | null | string }"
 },
 {
  "id": "product-roadmap#getRoadmapPanelData",
  "module": "product-roadmap",
  "name": "getRoadmapPanelData",
  "kind": "read",
  "doc": "",
  "params": "id: unknown"
 },
 {
  "id": "product-roadmap#moveRoadmapEpic",
  "module": "product-roadmap",
  "name": "moveRoadmapEpic",
  "kind": "write",
  "doc": "Kéo thẻ epic trên bảng Roadmap: đổi cột (roadmapStage) và / hoặc thứ tự trong ô (roadmapRank).",
  "params": "input: { epicId: string; stage?: undefined | null | 'NEXT' | 'LATER' | 'NOW' | 'UNSCHEDULED'; orderedIds?: undefined | string[] }"
 },
 {
  "id": "product-roadmap#scheduleRoadmapEpic",
  "module": "product-roadmap",
  "name": "scheduleRoadmapEpic",
  "kind": "write",
  "doc": "Dòng thời gian của Roadmap: đặt ngày bắt đầu + kết thúc của epic (kéo từ \"Chưa lên lịch\" vào tháng, kéo thanh sang tháng khác, kéo mép phải, hoặc chọn tháng trong menu); start = end = null → bỏ lịch (xoá 2 ngày, giữ hạn / sprint).",
  "params": "input: { epicId: string; start: null | string; end: null | string }"
 },
 {
  "id": "product-week#getProductWeek",
  "module": "product-week",
  "name": "getProductWeek",
  "kind": "read",
  "doc": "Tuần (chứa `weekStart`, chuẩn hoá về T2) của 1 sản phẩm — hoặc ALL_PRODUCTS (\"all\") = mọi sản phẩm.",
  "params": "input: { productId?: undefined | null | string; weekStart: string }"
 },
 {
  "id": "products#createProduct",
  "module": "products",
  "name": "createProduct",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; description?: undefined | string }"
 },
 {
  "id": "products#updateProduct",
  "module": "products",
  "name": "updateProduct",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name: string; description?: undefined | string }"
 },
 {
  "id": "products#deleteProduct",
  "module": "products",
  "name": "deleteProduct",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "products#getAllProducts",
  "module": "products",
  "name": "getAllProducts",
  "kind": "read",
  "doc": "Danh sách Product line + số bug (trang /products). Action là endpoint public → tự kiểm products.view.",
  "params": ""
 },
 {
  "id": "project-activity#getProjectActivity",
  "module": "project-activity",
  "name": "getProjectActivity",
  "kind": "read",
  "doc": "3 tab Check-in / Learnings / Discovery của trang dự án + cờ quyền (server action ghi kiểm lại).",
  "params": "input: { projectId: string }"
 },
 {
  "id": "project-activity#createProjectCheckIn",
  "module": "project-activity",
  "name": "createProjectCheckIn",
  "kind": "write",
  "doc": "Check-in dự án: ghi lịch sử + đổi số thực tế các chỉ tiêu có nhập + đặt trạng thái dự án = trạng thái vừa chọn. Ghi chú ≤ 280 ký tự (kiểm cả ở đây, không chỉ ô nhập). Không có quyền → \"Bạn không có quyền check-in dự án này\".",
  "params": "input: { projectId: string; status: 'DONE' | 'CANCELLED' | 'PENDING' | 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'PAUSED'; note?: undefined | null | string; targets?: undefined | { targetId: string; value: number; }[] }"
 },
 {
  "id": "project-activity#getProjectWeeklyCheckIn",
  "module": "project-activity",
  "name": "getProjectWeeklyCheckIn",
  "kind": "read",
  "doc": "Check-in tuần của 1 tuần (ô \"Tuần\" ở tab Check-in, EXC-1948) — ai xem được dự án đều đọc được; cờ ghi (`writable` + canCheckIn của getProjectActivity) chỉ để ẩn nút, saveProjectWeeklyCheckIn kiểm lại.",
  "params": "input: { projectId: string; weekStart: string }"
 },
 {
  "id": "project-activity#saveProjectWeeklyCheckIn",
  "module": "project-activity",
  "name": "saveProjectWeeklyCheckIn",
  "kind": "write",
  "doc": "Gửi check-in tuần + plan tuần sau (EXC-1758). Mỗi (dự án, tuần) 1 dòng: gửi lại = sửa, người gửi sau ghi đè. EXC-1948: nhận tuần đang chạy hoặc 4 tuần đã qua gần nhất (không trước tuần tạo dự án); tuần đã qua không chuyển US vào sprint, và chỉ đổi số / trạng thái chỉ tiêu + trạng thái dự án khi chưa có check-in tuần mới hơn. Ghi trong 1 transaction (khoá hàng dự án như check-in cũ): số từng chỉ t…",
  "params": "input: { projectId: string; weekStart: string; status?: undefined | null | 'DONE' | 'CANCELLED' | 'PENDING' | 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'PAUSED'; targets: { targetId: string; planned: number | null; actualAfter: number | null; nextIncrease: number; status?: GoalStatus | null | undefined; }[]; learning?: undefined | null | string; direction: string; planItemIds: string[] }"
 },
 {
  "id": "project-activity#createProjectNote",
  "module": "project-activity",
  "name": "createProjectNote",
  "kind": "write",
  "doc": "Thêm Learning: PIC, người tạo, admin space (người sửa được dự án).",
  "params": "input: { projectId: string; title: string; body?: undefined | null | string }"
 },
 {
  "id": "project-activity#updateProjectNote",
  "module": "project-activity",
  "name": "updateProjectNote",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string; title?: undefined | string; body?: undefined | null | string }"
 },
 {
  "id": "project-activity#deleteProjectNote",
  "module": "project-activity",
  "name": "deleteProjectNote",
  "kind": "write",
  "doc": "",
  "params": "input: { id: string }"
 },
 {
  "id": "project-files#listProjectFiles",
  "module": "project-files",
  "name": "listProjectFiles",
  "kind": "read",
  "doc": "Danh sách file của dự án (mới tạo lên trên) + cờ sửa.",
  "params": "projectId: string"
 },
 {
  "id": "project-files#createProjectFile",
  "module": "project-files",
  "name": "createProjectFile",
  "kind": "write",
  "doc": "Thêm file: tên (1–120 ký tự) + link Google Sheet (lưu bản đã chuẩn hoá, giữ gid).",
  "params": "input: { projectId: string; name: string; url: string }"
 },
 {
  "id": "project-files#renameProjectFile",
  "module": "project-files",
  "name": "renameProjectFile",
  "kind": "write",
  "doc": "Đổi tên file (link giữ nguyên — spec G5: muốn đổi link thì xoá rồi thêm lại).",
  "params": "input: { id: string; name: string }"
 },
 {
  "id": "project-files#deleteProjectFile",
  "module": "project-files",
  "name": "deleteProjectFile",
  "kind": "write",
  "doc": "Xoá mục file khỏi dự án (xoá hẳn dòng link — G4); file trên Google giữ nguyên. Đã bị xoá trước đó → coi như xong.",
  "params": "id: string"
 },
 {
  "id": "project-import#undoProjectImport",
  "module": "project-import",
  "name": "undoProjectImport",
  "kind": "write",
  "doc": "Hoàn tác cả lô (luật OGS-70): xoá dự án + liên kết khách của lô; khách giữ nguyên; bộ đếm PRJ không lùi. Có dự án vướng → không xoá gì.",
  "params": "spaceId: string, code: string"
 },
 {
  "id": "project-import#listProjectImportBatches",
  "module": "project-import",
  "name": "listProjectImportBatches",
  "kind": "read",
  "doc": "Lịch sử lô Nhập dự án của space (mới nhất trước).",
  "params": "spaceId: string"
 },
 {
  "id": "project-plan-file#deleteProjectPlanFile",
  "module": "project-plan-file",
  "name": "deleteProjectPlanFile",
  "kind": "write",
  "doc": "",
  "params": "input: { projectId: string }"
 },
 {
  "id": "project-plan#reviewPlanItems",
  "module": "project-plan",
  "name": "reviewPlanItems",
  "kind": "write",
  "doc": "Duyệt / Góp ý (cần ghi chú) / Bỏ / Khôi phục các việc PO đề xuất của 1 dự án. Một transaction, khoá dòng các việc như transitionTask (bot vừa sửa / nhận việc cùng lúc thì đọc lại trạng thái mới rồi mới áp luật).",
  "params": "input: { projectId: string; action: 'approve' | 'changes' | 'drop' | 'restore'; ids: string[]; note?: undefined | string }"
 },
 {
  "id": "project-plan#requestProjectPlanChanges",
  "module": "project-plan",
  "name": "requestProjectPlanChanges",
  "kind": "write",
  "doc": "\"Nhờ PO đề xuất thêm / sửa\" cả dự án: PO đã gửi đề xuất (cho-duyet) / dự án duyệt theo cách cũ (da-duyet) → \"can-sua\" + ghi chú (bắt buộc) — /pending của bot báo `plan`, PO lên lượt đề xuất mới. Không đụng việc nào đã có.",
  "params": "input: { projectId: string; note: string }"
 },
 {
  "id": "project-plan#getPlanEditHint",
  "module": "project-plan",
  "name": "getPlanEditHint",
  "kind": "read",
  "doc": "Panel việc: người xem sửa / giao việc này thì việc được duyệt (gợi ý 1 dòng). Không xem được việc → false (không lộ gì).",
  "params": "workItemId: string"
 },
 {
  "id": "project-progress#getProjectProgress",
  "module": "project-progress",
  "name": "getProjectProgress",
  "kind": "read",
  "doc": "",
  "params": "projectId: string"
 },
 {
  "id": "projects#listProjects",
  "module": "projects",
  "name": "listProjects",
  "kind": "read",
  "doc": "Tab Projects của space: mọi dự án (chưa kết thúc trước — compareProjects) kèm trạng thái check-in + lựa chọn cho hộp \"Tạo dự án\". Lọc Người phụ trách / Khách hàng / Dịch vụ + cách nhóm làm ở giao diện (src/lib/projects/list-view.ts) — 1 space ít dự án.",
  "params": "input: { spaceId: string }"
 },
 {
  "id": "projects#getProjectDetail",
  "module": "projects",
  "name": "getProjectDetail",
  "kind": "read",
  "doc": "Trang 1 dự án: mục tiêu, các nhóm (Epic) kèm việc, lựa chọn cho các ô sửa.",
  "params": "input: { spaceId: string; id: string }"
 },
 {
  "id": "projects#getProjectGroups",
  "module": "projects",
  "name": "getProjectGroups",
  "kind": "read",
  "doc": "Epic + mọi US / Task (+ việc con) của 1 dự án — mở xem ngay trên danh sách Projects, không cần vào trang dự án (owner 2026-11-05: \"chỗ nào mở ra xem hết task\"). Quyền như getProjectDetail (xem được space).",
  "params": "input: { projectId: string }"
 },
 {
  "id": "projects#createProject",
  "module": "projects",
  "name": "createProject",
  "kind": "write",
  "doc": "Tạo dự án TRỐNG (không mẫu, không tạo sẵn nhóm việc) — thêm nhóm việc sau bằng addProjectGroup / linkProjectEpic. Kèm 1 nhóm chat riêng của dự án (EXC-1561, actions/project-chat.ts).",
  "params": "input: { spaceId: string; name: string; startDate?: undefined | null | string; endDate?: undefined | null | string; ownerId?: undefined | null | string; productId?: undefined | null | string; goalNote?: undefined | string; visibility?: undefined | 'PUBLIC' | 'PRIVATE'; memberIds?: undefined | string[]; isInternal?: undefined | false | true; serviceCategoryId?: undefined | null | string; channel?: undefined | null | 'DIRECT' | 'PMAX'; goalKpi?: undefined | null | string; nmvTarget?: undefined | null | number; approvedBudget?: undefined | null | number; budgetCurrency?: undefined | null | string; measureFrom?: undefined | null | string; measureTo?: undefined | null | string }"
 },
 {
  "id": "projects#updateProject",
  "module": "projects",
  "name": "updateProject",
  "kind": "write",
  "doc": "Sửa dự án. Đổi tên → epic nhóm còn đuôi tên cũ đổi theo; đổi sản phẩm → epic nhóm + việc đang theo sản phẩm cũ của dự án đổi sang sản phẩm mới. Chỉ đổi epic / việc người sửa SỬA được (quyền \"của người khác\", hoặc \"của mình\" + là chủ) — cùng 1 transaction với dự án.",
  "params": "input: { id: string; name?: undefined | string; startDate?: undefined | null | string; endDate?: undefined | null | string; ownerId?: undefined | null | string; plannerId?: undefined | null | string; productId?: undefined | null | string; goalNote?: undefined | string; whatWeDo?: undefined | null | string; whyWeDo?: undefined | null | string; visibility?: undefined | 'PUBLIC' | 'PRIVATE'; memberIds?: undefined | string[]; isInternal?: undefined | false | true; serviceCategoryId?: undefined | null | string; channel?: undefined | null | 'DIRECT' | 'PMAX'; goalKpi?: undefined | null | string; nmvTarget?: undefined | null | number; approvedBudget?: undefined | null | number; budgetCurrency?: undefined | null | string; measureFrom?: undefined | null | string; measureTo?: undefined | null | string }"
 },
 {
  "id": "projects#removeProjectMember",
  "module": "projects",
  "name": "removeProjectMember",
  "kind": "write",
  "doc": "Gỡ nhanh 1 người khỏi \"Người tham gia\" ở đầu trang dự án (EXC-1829). Quyền = sửa được dự án; PIC và người tạo không gỡ được (projectMemberRemovalError). Không đụng nhóm chat của dự án (G3). Người đã không còn trong danh sách → coi như xong.",
  "params": "input: { projectId: string; userId: string }"
 },
 {
  "id": "projects#startProjectPlan",
  "module": "projects",
  "name": "startProjectPlan",
  "kind": "write",
  "doc": "Nút \"Lên plan\" trên trang dự án: giao dự án cho Agent PO lên plan (không phải chọn — space thường chỉ có 1 Agent PO; nhiều bot thì lấy bot đầu theo tên). Quyền sửa dự án; cần File plan hoặc chỉ tiêu (assertProjectPlanner). Ghi có điều kiện plannerId đang trống → bấm 2 lần / 2 người cùng bấm không giao 2 lần.",
  "params": "input: { projectId: string }"
 },
 {
  "id": "projects#deleteProject",
  "module": "projects",
  "name": "deleteProject",
  "kind": "write",
  "doc": "Xoá dự án (chỉ tiêu + liên kết nhóm mất theo). Epic + việc giữ nguyên ở Backlog; việc PO đề xuất rời dự án theo luật chung (releaseFromProject — không còn trang nào để duyệt / khôi phục, và không bot nào tự chạy việc chưa duyệt). Cùng 1 transaction.",
  "params": "input: { id: string }"
 },
 {
  "id": "projects#changeProjectCode",
  "module": "projects",
  "name": "changeProjectCode",
  "kind": "write",
  "doc": "Đổi mã dự án (OGS-115) — CHỈ Admin hệ thống (kiểm ở dòng đầu; người khác gọi thẳng bị từ chối). Mã mới PRJ + 3 chữ số (cho phép PRJ000), không trùng dự án khác trong space; đổi mã + nâng bộ đếm PRJ (GREATEST, không lùi) + ghi nhật ký trong 1 transaction. Liên kết (việc, nhóm việc, mục tiêu, lịch, chat) nối theo id dự án nên không đổi. Câu lỗi theo ngôn ngữ người dùng.",
  "params": "input: { projectId: string; newCode: string }"
 },
 {
  "id": "projects#addProjectGroup",
  "module": "projects",
  "name": "addProjectGroup",
  "kind": "write",
  "doc": "Thêm nhóm = tạo Epic thường (tiêu đề đúng như người dùng gõ; sản phẩm mặc định = sản phẩm của dự án) qua createEpic — kiểm quyền tạo / người được giao / ngày ở đó — rồi gắn cuối danh sách nhóm. Dùng cả ở danh sách lẫn Timeline của dự án.",
  "params": "input: { projectId: string; title: string; productId?: undefined | null | string; assigneeId?: undefined | null | string; startDate?: undefined | null | string; endDate?: undefined | null | string }"
 },
 {
  "id": "projects#linkProjectEpic",
  "module": "projects",
  "name": "linkProjectEpic",
  "kind": "write",
  "doc": "Gắn 1 Epic có sẵn (cùng space, chưa thuộc dự án nào) vào cuối danh sách nhóm. Người gắn phải SỬA được epic đó (gắn = đổi cách nhóm epic của người khác).",
  "params": "input: { projectId: string; epicId: string }"
 },
 {
  "id": "projects#unlinkProjectEpic",
  "module": "projects",
  "name": "unlinkProjectEpic",
  "kind": "write",
  "doc": "Bỏ nhóm khỏi dự án — Epic + việc vẫn ở Backlog. Epic + việc con PO đề xuất rời dự án theo luật chung (releaseFromProject: thôi là đề xuất; việc chưa duyệt đang giao bot mà chưa ai làm → bỏ trống người làm, không tự chạy), có lịch sử. Cùng 1 transaction.",
  "params": "input: { projectId: string; epicId: string }"
 },
 {
  "id": "projects#setEpicProject",
  "module": "projects",
  "name": "setEpicProject",
  "kind": "write",
  "doc": "Ô Dự án trong khung chi tiết Epic (EXC-1791): gắn / đổi / bỏ dự án của 1 Epic. Cùng luật với linkProjectEpic + unlinkProjectEpic: sửa được Epic VÀ sửa được cả dự án cũ lẫn dự án mới, dự án mới cùng space và còn chỗ. Kiểm hết TRƯỚC khi ghi → lỗi thì dữ liệu không đổi. Rời dự án cũ theo luật chung (releaseFromProject); chỉ tiêu của dự án cũ mất ở Epic (cascade theo liên kết) và ở Story / Task con. …",
  "params": "input: { epicId: string; projectId: null | string }"
 },
 {
  "id": "projects#moveProjectGroup",
  "module": "projects",
  "name": "moveProjectGroup",
  "kind": "write",
  "doc": "Đổi thứ tự nhóm: đổi chỗ với nhóm kề trên / dưới mà người xem THẤY (nhóm bị ẩn theo security level giữ nguyên chỗ). Đã ở đầu / cuối → không làm gì.",
  "params": "input: { projectId: string; epicId: string; direction: 'up' | 'down' }"
 },
 {
  "id": "projects#addProjectTask",
  "module": "projects",
  "name": "addProjectTask",
  "kind": "write",
  "doc": "Thêm 1 việc (con trực tiếp của Epic nhóm, sản phẩm của dự án) qua createWorkItem — kiểm quyền tạo / người được giao ở đó.",
  "params": "input: { projectId: string; epicId: string; title: string; typeId?: undefined | null | string; assigneeId?: undefined | null | string; deadline?: undefined | null | string; status?: undefined | string; priority?: undefined | string; estimate?: undefined | number; collaboratorIds?: undefined | string[]; reviewerId?: undefined | string; inputLinks?: undefined | string[]; resultLinks?: undefined | string[]; blockedReason?: undefined | string; remindUserIds?: undefined | string[]; remindAt?: undefined | string }"
 },
 {
  "id": "projects#saveProjectTargets",
  "module": "projects",
  "name": "saveProjectTargets",
  "kind": "write",
  "doc": "Thay cả bộ chỉ tiêu: có id = sửa (giữ số thực tế), không id = thêm, dòng cũ không gửi lên = xoá — chỉ xoá dòng có trong `baseIds` (các dòng hộp sửa đã nạp lúc mở), nên chỉ tiêu người khác vừa thêm trong lúc đó không mất. Phần ghi dùng chung với API agent.",
  "params": "input: { projectId: string; targets: ProjectTargetInput[]; baseIds?: undefined | string[] }"
 },
 {
  "id": "projects#setProjectTargetActual",
  "module": "projects",
  "name": "setProjectTargetActual",
  "kind": "write",
  "doc": "Nhập số thực tế của 1 chỉ tiêu (null = xoá số đã nhập).",
  "params": "input: { projectId: string; targetId: string; actual: null | number }"
 },
 {
  "id": "quality#getQualityScorecard",
  "module": "quality",
  "name": "getQualityScorecard",
  "kind": "read",
  "doc": "",
  "params": "month: number, year: number, productId?: undefined | string, spaceId?: undefined | string"
 },
 {
  "id": "quality#getQualityComparison",
  "module": "quality",
  "name": "getQualityComparison",
  "kind": "read",
  "doc": "",
  "params": "month: number, year: number, productId?: undefined | string, spaceId?: undefined | string"
 },
 {
  "id": "quick-create#listQuickCreateSpaces",
  "module": "quick-create",
  "name": "listQuickCreateSpaces",
  "kind": "write",
  "doc": "Space người gọi được tạo việc (Thành viên trở lên; Người xem không có) VÀ có loại User Story / Task — spec mục 8, 9. Nạp vai trò của mình ở mọi space trong 1 truy vấn rồi quyết định bằng hàm thuần (giống getSpaceMembership), không gọi canAccessSpace từng space (1–2 truy vấn / space mỗi lần mở hộp). ADMIN được tạo ở mọi space (decideSpaceAccess).",
  "params": ""
 },
 {
  "id": "quick-create#listQuickCreateSpaceOptions",
  "module": "quick-create",
  "name": "listQuickCreateSpaceOptions",
  "kind": "write",
  "doc": "Lựa chọn theo space đã chọn: người làm (thành viên còn hoạt động — người thật trước, bot AI ở nhóm \"Agent\" cuối danh sách) và sprint chưa kết thúc (sprint đang chạy đứng đầu). Đổi space là nạp lại.",
  "params": "spaceId: string"
 },
 {
  "id": "quick-create#quickCreateWorkItem",
  "module": "quick-create",
  "name": "quickCreateWorkItem",
  "kind": "write",
  "doc": "Tạo User Story / Task (không Epic; có Sprint thì vào sprint đó, không thì vào Backlog) rồi trả mã để báo \"Đã tạo <mã>\". OGS-131: space CRM (Clients) — bắt buộc khách; dự án (nếu chọn) phải đã gắn khách; deal (nếu chọn) là deal của khách. Task + dòng nối khách ↔ task + liên kết \"liên quan\" tới deal ghi trong CÙNG 1 giao dịch (lỗi bước nào thì không lưu gì).",
  "params": "input: { spaceId: string; typeId: string; title: string; deadline?: undefined | string; status?: undefined | string; priority?: undefined | string; estimate?: undefined | number; collaboratorIds?: undefined | string[]; reviewerId?: undefined | string; inputLinks?: undefined | string[]; resultLinks?: undefined | string[]; blockedReason?: undefined | string; remindUserIds?: undefined | string[]; remindAt?: undefined | string; description?: undefined | string; assigneeId?: undefined | string; sprintId?: undefined | string; startDate?: undefined | string; projectId?: undefined | string; epicId?: undefined | string; customerId?: undefined | string; dealId?: undefined | string }"
 },
 {
  "id": "quick-create#getQuickCreateMenu",
  "module": "quick-create",
  "name": "getQuickCreateMenu",
  "kind": "write",
  "doc": "Menu \"+ Tạo nhanh\" của người gọi (spec OGS-62 mục 7, 8, 9) — quyền tính ở server: - Khách: space CRM có \"customer.create\" (như nút Thêm khách của tab CRM). - Deal: space CRM có loại Deal + \"issue.create\" (như nút Thêm deal của tab Deal). Đang ở hồ sơ khách → theo space của khách. - Task: space tạo được User Story / Task (listQuickCreateSpaces — như hộp tạo nhanh). `input` (tuỳ chọn) = ngữ cảnh tr…",
  "params": "input?: unknown"
 },
 {
  "id": "quick-create#getQuickCreateCustomerForm",
  "module": "quick-create",
  "name": "getQuickCreateCustomerForm",
  "kind": "write",
  "doc": "Dữ liệu cho form Thêm khách (OGS-57) mở từ thanh trên: PIC chọn được (thành viên, không bot) + danh mục nguồn / ngành / trạng thái.",
  "params": "spaceId: string"
 },
 {
  "id": "quick-create#searchQuickCreateCustomers",
  "module": "quick-create",
  "name": "searchQuickCreateCustomers",
  "kind": "write",
  "doc": "Chọn khách cho deal (khi không đứng ở hồ sơ khách): tìm theo tên / mã CUS (OGS-93: bỏ tìm theo Mã cũ) trong 1 space CRM, đúng mã đứng đầu, tối đa 20.",
  "params": "spaceId: string, query: string"
 },
 {
  "id": "quick-create#getQuickCreateDealForm",
  "module": "quick-create",
  "name": "getQuickCreateDealForm",
  "kind": "write",
  "doc": "Dữ liệu cho form Thêm deal (OGS-60) của 1 khách mở từ thanh trên: stage / danh mục / loại Deal (getCustomerDealTab — kiểm thành viên space CRM + khách thuộc space), người phụ trách chọn được. Không có quyền tạo deal → báo lỗi.",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "quick-create#listQuickCreateProjectEpics",
  "module": "quick-create",
  "name": "listQuickCreateProjectEpics",
  "kind": "write",
  "doc": "Nhóm việc (Epic) của dự án người gọi xem được — chọn khi tạo Task trong dự án.",
  "params": "projectId: string"
 },
 {
  "id": "quick-create#listQuickCreateCustomers",
  "module": "quick-create",
  "name": "listQuickCreateCustomers",
  "kind": "write",
  "doc": "Ô Khách hàng của form tạo task ở space CRM: mọi khách của space (người tạo được việc ở space), xếp theo tên — ô chọn có tìm kiếm.",
  "params": "spaceId: string"
 },
 {
  "id": "quick-create#listQuickCreateCustomerTargets",
  "module": "quick-create",
  "name": "listQuickCreateCustomerTargets",
  "kind": "write",
  "doc": "Ô Dự án / Deal khi đã chọn khách (space CRM): dự án CÙNG space đã gắn khách (CrmCustomerProject) người gọi xem được, và deal của khách trong space (security level). Khách chưa có dự án / deal → danh sách rỗng (vẫn tạo task được).",
  "params": "spaceId: string, customerId: string"
 },
 {
  "id": "release-pending#listPendingReleases",
  "module": "release-pending",
  "name": "listPendingReleases",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "release-pending#markRepoReleased",
  "module": "release-pending",
  "name": "markRepoReleased",
  "kind": "write",
  "doc": "\"Đã phát hành bản này\" cho repo `repoKey`: `upTo` null = mọi việc gộp tới giờ; id việc = tới việc đó (mốc = lúc việc đó gộp — việc gộp sau vẫn chờ). `ref` tuỳ chọn (phiên bản / commit). Việc đã ai:xong + mọi repo phát hành → Done + lịch sử + thông báo người phụ trách.",
  "params": "input: { repoKey: unknown; upTo?: unknown; ref?: unknown }"
 },
 {
  "id": "releases#getReleases",
  "module": "releases",
  "name": "getReleases",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "releases#getRelease",
  "module": "releases",
  "name": "getRelease",
  "kind": "read",
  "doc": "null khi release không tồn tại hoặc người gọi không xem được space của nó (trang → notFound).",
  "params": "id: string"
 },
 {
  "id": "releases#createRelease",
  "module": "releases",
  "name": "createRelease",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; description?: undefined | string; startDate?: undefined | string; releaseDate?: undefined | string; spaceId: string }"
 },
 {
  "id": "releases#updateRelease",
  "module": "releases",
  "name": "updateRelease",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; description?: undefined | null | string; status?: undefined | string; startDate?: undefined | null | string; releaseDate?: undefined | null | string }"
 },
 {
  "id": "releases#deleteRelease",
  "module": "releases",
  "name": "deleteRelease",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "releases#releaseVersion",
  "module": "releases",
  "name": "releaseVersion",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "releases#mergeRelease",
  "module": "releases",
  "name": "mergeRelease",
  "kind": "write",
  "doc": "Gộp release nguồn vào release đích (cùng space) rồi xoá nguồn → cần quyền xoá.",
  "params": "sourceId: string, targetId: string"
 },
 {
  "id": "releases#assignToRelease",
  "module": "releases",
  "name": "assignToRelease",
  "kind": "write",
  "doc": "Gán item vào release (null = gỡ). Release phải cùng space với item.",
  "params": "workItemId: string, releaseId: null | string"
 },
 {
  "id": "sheets#parseJQL",
  "module": "sheets",
  "name": "parseJQL",
  "kind": "write",
  "doc": "",
  "params": "jql: string"
 },
 {
  "id": "sheets#ensureDefaultSheet",
  "module": "sheets",
  "name": "ensureDefaultSheet",
  "kind": "write",
  "doc": "",
  "params": "spaceId: string, createdById?: undefined | string"
 },
 {
  "id": "sheets#ensureSaleFunnelSheet",
  "module": "sheets",
  "name": "ensureSaleFunnelSheet",
  "kind": "write",
  "doc": "Space CRM: sheet \"Sale Funnel\" (deal, cột như file Jira) — tạo nếu chưa có. Trả id sheet (null khi không phải CRM). Ai đọc được space đều gọi được (giống ensureDefaultSheet).",
  "params": "spaceId: string"
 },
 {
  "id": "sheets#getSheets",
  "module": "sheets",
  "name": "getSheets",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "sheets#getSheet",
  "module": "sheets",
  "name": "getSheet",
  "kind": "read",
  "doc": "null khi sheet không tồn tại hoặc người gọi không xem được space của nó (trang → notFound).",
  "params": "id: string"
 },
 {
  "id": "sheets#createSheet",
  "module": "sheets",
  "name": "createSheet",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; spaceId: string; jql?: undefined | string; columns?: undefined | string }"
 },
 {
  "id": "sheets#updateSheet",
  "module": "sheets",
  "name": "updateSheet",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; jql?: undefined | string; columns?: undefined | string; hiddenColumns?: undefined | string }"
 },
 {
  "id": "sheets#getUserView",
  "module": "sheets",
  "name": "getUserView",
  "kind": "read",
  "doc": "",
  "params": "sheetId: string"
 },
 {
  "id": "sheets#ensureUserView",
  "module": "sheets",
  "name": "ensureUserView",
  "kind": "write",
  "doc": "",
  "params": "rawSheetId: string"
 },
 {
  "id": "sheets#updateUserView",
  "module": "sheets",
  "name": "updateUserView",
  "kind": "write",
  "doc": "",
  "params": "sheetId: string, data: { jql?: undefined | string; groupBy?: undefined | null | string; showSumUp?: undefined | false | true }"
 },
 {
  "id": "sheets#deleteSheet",
  "module": "sheets",
  "name": "deleteSheet",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "sheets#getSheetWorkItems",
  "module": "sheets",
  "name": "getSheetWorkItems",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, filterJson: string, sortJson: string, page?: number, pageSize?: number"
 },
 {
  "id": "sheets#previewJQL",
  "module": "sheets",
  "name": "previewJQL",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string, jql: string"
 },
 {
  "id": "space-menu#updateSpaceMenu",
  "module": "space-menu",
  "name": "updateSpaceMenu",
  "kind": "write",
  "doc": "Lưu cấu hình menu của space. Mã mục lạ / ẩn Settings → ActionError.",
  "params": "spaceId: string, input: { order: 'search' | 'sprints' | 'releases' | 'projects' | 'customers' | 'campaigns' | 'sheets' | 'settings' | 'backlog' | 'board' | 'discovery' | 'timeline' | 'roadmap' | 'workload' | 'feedback' | 'pipeline' | 'dashboard'[]; hidden: 'search' | 'sprints' | 'releases' | 'projects' | 'customers' | 'campaigns' | 'sheets' | 'settings' | 'backlog' | 'board' | 'discovery' | 'timeline' | 'roadmap' | 'workload' | 'feedback' | 'pipeline' | 'dashboard'[] }"
 },
 {
  "id": "spaces#getSpaces",
  "module": "spaces",
  "name": "getSpaces",
  "kind": "read",
  "doc": "",
  "params": ""
 },
 {
  "id": "spaces#getAllSpaces",
  "module": "spaces",
  "name": "getAllSpaces",
  "kind": "read",
  "doc": "Mọi space (picker của Admin). Chỉ ADMIN — người khác dùng getSpaces (space mình là thành viên).",
  "params": ""
 },
 {
  "id": "spaces#getSpace",
  "module": "spaces",
  "name": "getSpace",
  "kind": "read",
  "doc": "Space + thành viên. null khi space không tồn tại hoặc người gọi không phải thành viên (ADMIN xem mọi space).",
  "params": "id: string"
 },
 {
  "id": "spaces#createSpace",
  "module": "spaces",
  "name": "createSpace",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; key: string; description?: undefined | string; type?: undefined | string }"
 },
 {
  "id": "spaces#updateSpace",
  "module": "spaces",
  "name": "updateSpace",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; description?: undefined | null | string }"
 },
 {
  "id": "spaces#deleteSpace",
  "module": "spaces",
  "name": "deleteSpace",
  "kind": "write",
  "doc": "Xoá space (mất toàn bộ dữ liệu) — CHỈ Owner của space hoặc global ADMIN; \"space.manage\" (vd Quản lý) không đủ.",
  "params": "id: string"
 },
 {
  "id": "spaces#getWorkItemTypes",
  "module": "spaces",
  "name": "getWorkItemTypes",
  "kind": "read",
  "doc": "Các loại việc của space (lấy typeId của \"Task\", \"User Story\"…).",
  "params": "spaceId: string"
 },
 {
  "id": "spaces#createWorkItemType",
  "module": "spaces",
  "name": "createWorkItemType",
  "kind": "write",
  "doc": "",
  "params": "data: { spaceId: string; name: string; icon: string; color: string; workflowStatuses?: undefined | null | string; requireEvidence?: undefined | false | true }"
 },
 {
  "id": "spaces#updateWorkItemType",
  "module": "spaces",
  "name": "updateWorkItemType",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; icon?: undefined | string; color?: undefined | string; workflowStatuses?: undefined | null | string; requireEvidence?: undefined | false | true }"
 },
 {
  "id": "spaces#deleteWorkItemType",
  "module": "spaces",
  "name": "deleteWorkItemType",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "spaces#getSpaceMembers",
  "module": "spaces",
  "name": "getSpaceMembers",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "sprints#getSprints",
  "module": "sprints",
  "name": "getSprints",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "sprints#getSprint",
  "module": "sprints",
  "name": "getSprint",
  "kind": "read",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "sprints#getSprintDetail",
  "module": "sprints",
  "name": "getSprintDetail",
  "kind": "read",
  "doc": "Trang chi tiết sprint: thông tin sprint + MỌI việc của sprint — đang ở sprint và đã từng ở rồi chuyển đi (work_item_sprint). Quyền: thành viên space (như getSprints); item có security level chỉ thành viên level thấy. Không có quyền / không có → null.",
  "params": "sprintId: string"
 },
 {
  "id": "sprints#createSprint",
  "module": "sprints",
  "name": "createSprint",
  "kind": "write",
  "doc": "",
  "params": "data: { name: string; goal?: undefined | string; startDate?: undefined | string; endDate?: undefined | string; spaceId: string }"
 },
 {
  "id": "sprints#bulkCreateSprints",
  "module": "sprints",
  "name": "bulkCreateSprints",
  "kind": "write",
  "doc": "\"Tạo sprint hàng loạt\" (theo tháng / quý): cùng quyền với createSprint, tất cả hoặc không (1 transaction).",
  "params": "data: { spaceId: string; sprints: { name: string; startDate: string; endDate: string; }[] }"
 },
 {
  "id": "sprints#updateSprint",
  "module": "sprints",
  "name": "updateSprint",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: { name?: undefined | string; goal?: undefined | null | string; startDate?: undefined | null | string; endDate?: undefined | null | string; productGoals?: undefined | SprintProductGoalInput[] }"
 },
 {
  "id": "sprints#setSprintProductGoal",
  "module": "sprints",
  "name": "setSprintProductGoal",
  "kind": "write",
  "doc": "Sửa goal của 1 sprint cho 1 sản phẩm ngay ở Calendar → \"Theo sản phẩm\" (owner 2026-11-03: \"cho edit luôn cho tiện\"). Cùng quyền với Edit Sprint (sprint.manage). Goal trống → bỏ goal của sản phẩm khỏi sprint. Trả goal đã lưu (null = đã bỏ).",
  "params": "input: { sprintId: string; productId: string; goal: string }"
 },
 {
  "id": "sprints#startSprint",
  "module": "sprints",
  "name": "startSprint",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "sprints#completeSprint",
  "module": "sprints",
  "name": "completeSprint",
  "kind": "write",
  "doc": "",
  "params": "id: string, targetSprintId?: undefined | null | string"
 },
 {
  "id": "sprints#deleteSprint",
  "module": "sprints",
  "name": "deleteSprint",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "sprints#getSprintMetrics",
  "module": "sprints",
  "name": "getSprintMetrics",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "sprints#getSprintBurndown",
  "module": "sprints",
  "name": "getSprintBurndown",
  "kind": "read",
  "doc": "Burndown THẬT: dựng lại \"remaining points\" theo ngày từ TaskActivity (sự kiện status→DONE) thay vì nội suy tuyến tính. Trả về { totalPoints, days, series:[{day, remaining, ideal}] }.",
  "params": "sprintId: string"
 },
 {
  "id": "sprints#moveToSprint",
  "module": "sprints",
  "name": "moveToSprint",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, sprintId: null | string"
 },
 {
  "id": "team-week#getTeamWeek",
  "module": "team-week",
  "name": "getTeamWeek",
  "kind": "read",
  "doc": "",
  "params": "input: { weekStart: string }"
 },
 {
  "id": "test-cases#createTestCase",
  "module": "test-cases",
  "name": "createTestCase",
  "kind": "write",
  "doc": "",
  "params": "data: { title: string; description?: undefined | string; spaceId?: undefined | null | string; productId?: undefined | null | string; assigneeId?: undefined | null | string; status?: undefined | 'DONE' | 'PENDING' | 'ROLLBACK' }"
 },
 {
  "id": "test-cases#updateTestCase",
  "module": "test-cases",
  "name": "updateTestCase",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "test-cases#deleteTestCase",
  "module": "test-cases",
  "name": "deleteTestCase",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "test-cases#getTestCases",
  "module": "test-cases",
  "name": "getTestCases",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { spaceId?: undefined | string; status?: undefined | string; search?: undefined | string }"
 },
 {
  "id": "test-cases#getTestCase",
  "module": "test-cases",
  "name": "getTestCase",
  "kind": "read",
  "doc": "Test case người gọi xem được; không có / không xem được → null (trang notFound).",
  "params": "id: string"
 },
 {
  "id": "test-cases#createTestRound",
  "module": "test-cases",
  "name": "createTestRound",
  "kind": "write",
  "doc": "",
  "params": "data: { testCaseId: string; result: 'PASS' | 'FAIL'; notes?: undefined | string }"
 },
 {
  "id": "test-cases#attachFileToTestCase",
  "module": "test-cases",
  "name": "attachFileToTestCase",
  "kind": "write",
  "doc": "",
  "params": "id: string, fileKey: string, fileUrl: string"
 },
 {
  "id": "time-block-comments#getCalendarDiscussion",
  "module": "time-block-comments",
  "name": "getCalendarDiscussion",
  "kind": "read",
  "doc": "Mô tả + bình luận cho popup: theo khối (sự kiện) hoặc theo việc (popup chi tiết việc).",
  "params": "input: { blockId: string } | { task: { kind: 'item' | 'subtask'; id: string } }"
 },
 {
  "id": "time-block-comments#addCalendarComment",
  "module": "time-block-comments",
  "name": "addCalendarComment",
  "kind": "write",
  "doc": "Thêm bình luận: sự kiện riêng → TimeBlockComment; việc → bình luận work item / subtask (văn bản → HTML).",
  "params": "input: { target: { kind: 'item' | 'subtask' | 'block'; id: string }; body: string }"
 },
 {
  "id": "time-block-comments#updateCalendarComment",
  "module": "time-block-comments",
  "name": "updateCalendarComment",
  "kind": "write",
  "doc": "Sửa bình luận sự kiện của chính mình (bình luận việc sửa ở trang / panel việc — rich text).",
  "params": "input: { id: string; body: string }"
 },
 {
  "id": "time-block-comments#deleteCalendarComment",
  "module": "time-block-comments",
  "name": "deleteCalendarComment",
  "kind": "write",
  "doc": "Xoá bình luận: sự kiện → tác giả / chủ lịch / Admin; việc → luật của bình luận work item.",
  "params": "input: { target: { kind: 'item' | 'subtask' | 'block'; id: string }; id: string }"
 },
 {
  "id": "time-block-product#getCalendarTaskProduct",
  "module": "time-block-product",
  "name": "getCalendarTaskProduct",
  "kind": "read",
  "doc": "Sản phẩm của 1 việc (việc, không thì việc cha) — sự kiện gắn việc lấy sản phẩm theo việc (src/lib/time-block-product.ts). Việc phải dùng được trên lịch (space truy cập được + security level); không thì báo như không tồn tại.",
  "params": "input: { kind: 'item' | 'subtask'; id: string }"
 },
 {
  "id": "time-block-product#getTimeBlockForPopup",
  "module": "time-block-product",
  "name": "getTimeBlockForPopup",
  "kind": "read",
  "doc": "1 sự kiện theo id cho popup (tab \"Theo sản phẩm\"). Xem được khi: (a) mình là chủ / người tham gia, hoặc xem được lịch của chủ / 1 người tham gia (như đọc lịch người khác); hoặc (b) sự kiện gắn việc mình xem được, ở space mình vào được (như tab Theo sản phẩm). Nội dung bị ẩn (\"Bận\") → coi như không tìm thấy — tab đó không bao giờ hiện khối bị ẩn.",
  "params": "id: string"
 },
 {
  "id": "time-blocks#getCalendarContext",
  "module": "time-blocks",
  "name": "getCalendarContext",
  "kind": "read",
  "doc": "Người xem + mọi người dùng đang hoạt động (để mời tham gia sự kiện) + space lọc việc (không gồm CRM). Tài khoản hệ thống (admin) không có trong danh sách mời / chọn lịch của người khác — trừ khi chính họ là người xem.",
  "params": ""
 },
 {
  "id": "time-blocks#getCalendarRange",
  "module": "time-blocks",
  "name": "getCalendarRange",
  "kind": "read",
  "doc": "Lịch của `person` (mặc định mình) trong [from, to] (Ymd giờ VN, tính cả 2 đầu, tối đa 42 ngày): sự kiện (của người đó + được mời) và hạn chót việc người đó được giao / báo cáo. Xem người khác: cùng space hoặc Admin. Sự kiện gắn việc người xem không được thấy / ở space người xem không vào được → \"Bận\".",
  "params": "input: { from: string; to: string; person?: undefined | null | string }"
 },
 {
  "id": "time-blocks#searchCalendarTasks",
  "module": "time-blocks",
  "name": "searchCalendarTasks",
  "kind": "read",
  "doc": "Việc chưa xong để chọn khi tạo sự kiện / kéo vào lịch — SUBTASK trước (kèm việc cha), rồi work item (không gồm Epic). Mọi space người xem truy cập được, KHÔNG gồm CRM. `scope` \"mine\" (mặc định) = giao cho tôi / tôi báo cáo · \"all\" = cả backlog. `spaceId` = chỉ 1 space (space ngoài quyền / CRM → không có kết quả).",
  "params": "input: { query?: undefined | string; scope?: undefined | 'all' | 'mine'; spaceId?: undefined | null | string; person?: undefined | null | string; focus?: undefined | null | { itemIds: string[]; subtaskIds: string[] }; limit?: undefined | number }"
 },
 {
  "id": "time-blocks#createTimeBlock",
  "module": "time-blocks",
  "name": "createTimeBlock",
  "kind": "write",
  "doc": "Tạo sự kiện trên lịch của mình (hoặc lịch người khác — Admin / “Xếp lịch cho người khác”). Gắn subtask → workItemId tự thành việc cha; tiêu đề bỏ trống → tên subtask / work item. Người tham gia nhận thông báo và thấy sự kiện trên lịch của họ.",
  "params": "input: { title?: undefined | string; notes?: undefined | null | string; startAt: string; endAt: string; color?: undefined | null | 'blue' | 'emerald' | 'violet' | 'rose' | 'cyan' | 'orange' | 'fuchsia' | 'teal' | 'indigo' | 'pink' | 'lime' | 'slate'; attendeeIds?: undefined | string[]; userId?: undefined | null | string; workItemId?: undefined | null | string; subtaskId?: undefined | null | string; productId?: undefined | null | string; googleMeet?: undefined | false | true; isLiveShift?: undefined | false | true }"
 },
 {
  "id": "time-blocks#updateTimeBlock",
  "module": "time-blocks",
  "name": "updateTimeBlock",
  "kind": "write",
  "doc": "Sửa 1 phần sự kiện (kéo / đổi giờ / sửa nội dung / màu / người tham gia / đổi việc gắn). Được sửa: chủ lịch, người tạo. Khoảng giờ kiểm sau khi ghép với giá trị hiện tại.",
  "params": "id: string, patch: { title?: undefined | string; productId?: undefined | null | string; workItemId?: undefined | null | string; subtaskId?: undefined | null | string; color?: undefined | null | 'blue' | 'emerald' | 'violet' | 'rose' | 'cyan' | 'orange' | 'fuchsia' | 'teal' | 'indigo' | 'pink' | 'lime' | 'slate'; notes?: undefined | null | string; startAt?: undefined | string; endAt?: undefined | string; isLiveShift?: undefined | false | true; attendeeIds?: undefined | string[]; googleMeet?: undefined | false | true }"
 },
 {
  "id": "time-blocks#deleteTimeBlock",
  "module": "time-blocks",
  "name": "deleteTimeBlock",
  "kind": "write",
  "doc": "Xoá sự kiện. Cùng quyền với sửa. Chủ lịch / người tham gia nhận thông báo huỷ.",
  "params": "id: string"
 },
 {
  "id": "time-insight#getTimeInsight",
  "module": "time-insight",
  "name": "getTimeInsight",
  "kind": "read",
  "doc": "",
  "params": "input: { person?: undefined | null | string; month: string }"
 },
 {
  "id": "time-logs#getTimeLogs",
  "module": "time-logs",
  "name": "getTimeLogs",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "time-logs#logTime",
  "module": "time-logs",
  "name": "logTime",
  "kind": "write",
  "doc": "",
  "params": "data: { workItemId: string; hours: number; description?: undefined | string; loggedAt?: undefined | string }"
 },
 {
  "id": "time-logs#deleteTimeLog",
  "module": "time-logs",
  "name": "deleteTimeLog",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "time-logs#getTotalTimeLogged",
  "module": "time-logs",
  "name": "getTotalTimeLogged",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "user-card#getUserCard",
  "module": "user-card",
  "name": "getUserCard",
  "kind": "read",
  "doc": "",
  "params": "userId: string"
 },
 {
  "id": "weekly-goal#getPersonWeeklyGoal",
  "module": "weekly-goal",
  "name": "getPersonWeeklyGoal",
  "kind": "read",
  "doc": "",
  "params": "input: { person: string; weekStart: string; projectId?: undefined | string }"
 },
 {
  "id": "work-evidence#addWorkEvidence",
  "module": "work-evidence",
  "name": "addWorkEvidence",
  "kind": "write",
  "doc": "",
  "params": "input: { task: { kind: 'item' | 'subtask'; id: string }; note?: undefined | null | string; link?: undefined | null | string }"
 },
 {
  "id": "work-item-agent-guide#getWorkItemAgentGuide",
  "module": "work-item-agent-guide",
  "name": "getWorkItemAgentGuide",
  "kind": "read",
  "doc": "Hướng dẫn hiện tại của việc (HTML, null = chưa có).",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-agent-start#getWorkItemAgentStartAt",
  "module": "work-item-agent-start",
  "name": "getWorkItemAgentStartAt",
  "kind": "read",
  "doc": "Giờ hẹn hiện tại (ISO; null = agent làm ngay).",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-attachments#getWorkItemAttachments",
  "module": "work-item-attachments",
  "name": "getWorkItemAttachments",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-attachments#addWorkItemAttachment",
  "module": "work-item-attachments",
  "name": "addWorkItemAttachment",
  "kind": "write",
  "doc": "",
  "params": "data: { workItemId: string; fileName: string; fileUrl: string; fileSize: number; mimeType: string }"
 },
 {
  "id": "work-item-attachments#deleteWorkItemAttachment",
  "module": "work-item-attachments",
  "name": "deleteWorkItemAttachment",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "work-item-bug#getWorkItemBugFields",
  "module": "work-item-bug",
  "name": "getWorkItemBugFields",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-delete#getWorkItemDeleteInfo",
  "module": "work-item-delete",
  "name": "getWorkItemDeleteInfo",
  "kind": "write",
  "doc": "Thông tin cho menu \"Xoá\" + hộp xác nhận: quyền, số subtask bị xoá theo, số item con bị gỡ liên kết.",
  "params": "id: string"
 },
 {
  "id": "work-item-delete#deleteWorkItemWithRelations",
  "module": "work-item-delete",
  "name": "deleteWorkItemWithRelations",
  "kind": "write",
  "doc": "Xoá 1 work item (mọi loại). `expectedType: \"epic\"` → chỉ nhận Epic (dùng cho deleteEpic). Trả mã để client báo \"Đã xoá {KEY}\".",
  "params": "id: string, expectedType?: undefined | 'epic'"
 },
 {
  "id": "work-item-delete#deleteWorkItemsBulk",
  "module": "work-item-delete",
  "name": "deleteWorkItemsBulk",
  "kind": "write",
  "doc": "Xoá nhiều US / Task / Bug một lần. Mỗi việc theo ĐÚNG luật xoá lẻ (removeWorkItem); việc không xoá được thì bỏ qua kèm lý do (spec G1): Epic (chỉ xoá lẻ — G2), thiếu quyền (\"Xoá việc của người khác\", hoặc \"Xoá việc của mình\" khi mình tạo / được giao / phụ trách), đang chạy dây chuyền AI (chính nó hoặc việc con — kể cả người duyệt code, spec mục 8), đã bị xoá trước đó, lỗi giữa chừng. Không xem đư…",
  "params": "ids: unknown"
 },
 {
  "id": "work-item-demo-video#getWorkItemDemoVideo",
  "module": "work-item-demo-video",
  "name": "getWorkItemDemoVideo",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-intake#proposeWorkItem",
  "module": "work-item-intake",
  "name": "proposeWorkItem",
  "kind": "write",
  "doc": "Tạo User Story ở Discovery (intake PROPOSED, status TODO, ưu tiên mặc định, reporter = người gọi, không sprint / version). Quyền \"create\" của space; chỉ space SCRUM và loại qua canBeProposed. Không chạy automation / SLA / thông báo — các việc đó chạy khi Làm ngay (decideIntake ACCEPT). Thứ tự: ĐẦU danh sách \"Cần quyết định\". Mô tả = mỗi dòng 1 đoạn <p> (escape). Epic có sản phẩm → sản phẩm theo E…",
  "params": "input: { spaceId: string; title: string; typeId: string; parentId?: undefined | null | string; productId?: undefined | null | string; description?: undefined | null | string; discoveryProjectId?: undefined | null | string }"
 },
 {
  "id": "work-item-intake#decideIntake",
  "module": "work-item-intake",
  "name": "decideIntake",
  "kind": "write",
  "doc": "Quyết định cho 1..100 item cùng space (bảng INTAKE_TRANSITIONS): - ACCEPT (Cần quyết định / Tiếp theo / Để sau → Làm ngay): xuống cuối Backlog; ghi chú tuỳ chọn. - PLAN_NEXT / PLAN_LATER (đổi giữa Cần quyết định / Tiếp theo / Để sau): xuống cuối mục đích, ghi ai + lúc nào. - UNPLAN (Tiếp theo / Để sau → Cần quyết định): lên đầu \"Cần quyết định\". - DECLINE (→ Không làm): lý do bắt buộc (3–500 ký t…",
  "params": "input: { decision: 'ACCEPT'; ids: string[]; note?: undefined | null | string; projectId?: undefined | null | string } | { decision: 'PLAN_NEXT'; ids: string[]; note?: undefined | null | string } | { decision: 'PLAN_LATER'; ids: string[]; note?: undefined | null | string } | { decision: 'UNPLAN'; ids: string[]; note?: undefined | null | string } | { decision: 'DECLINE'; ids: string[]; note: string } | { decision: 'REOPEN'; ids: string[]; note?: undefined | null | string } | { decision: 'SEND_BACK'; ids: string[]; note?: undefined | null | string }"
 },
 {
  "id": "work-item-intake#getDiscoveryItems",
  "module": "work-item-intake",
  "name": "getDiscoveryItems",
  "kind": "read",
  "doc": "Dữ liệu tab Discovery của space SCRUM (thành viên space; security level áp cho từng item): - proposed / next / later: \"Cần quyết định\" · \"Tiếp theo\" · \"Để sau\", theo backlogOrder (kéo thả xếp hạng bằng reorderBacklog); - acceptedRecent: \"Đã vào Backlog\" trong ACCEPTED_RECENT_DAYS ngày, mới nhất trước, kèm sprint; - declined: \"Không làm\", mới nhất trước, kèm lý do. Mỗi mục tối đa DISCOVERY_LIST_MA…",
  "params": "spaceId: string, filters?: undefined | { query?: undefined | string; epicId?: undefined | string; typeId?: undefined | string; assigneeId?: undefined | string }"
 },
 {
  "id": "work-item-intake#getIntakeCounts",
  "module": "work-item-intake",
  "name": "getIntakeCounts",
  "kind": "read",
  "doc": "Đếm 5 mục (badge tab Discovery ở layout). Thành viên space; space không phải SCRUM → 0 hết. Lọc security level.",
  "params": "spaceId: string"
 },
 {
  "id": "work-item-intake#getIntakeDecisionInfo",
  "module": "work-item-intake",
  "name": "getIntakeDecisionInfo",
  "kind": "read",
  "doc": "Trạng thái Discovery của 1 item + các nút người xem bấm được (thanh intake trên panel, menu \"Đưa về Discovery\"). Server quyết định (cùng kiểu getWorkItemDeleteInfo): đếm lịch Calendar, Bug liên kết, quyền \"issue.decide\". Không có / không xem được → WORK_ITEM_NOT_FOUND.",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-intake#setDiscoveryProject",
  "module": "work-item-intake",
  "name": "setDiscoveryProject",
  "kind": "write",
  "doc": "Ô \"Dự án\" của mục Discovery (spec 2026-11-10 mục 4.4): dự án mục chấm điểm cho — Agent lên plan của dự án chấm và (khi Làm ngay) đưa vào dự án. Quyền sửa mục; mục đã Làm ngay: chỉ người có quyền quyết + mục đi qua Discovery (changeDiscoveryProject). Đổi dự án xoá điểm PO. `projectId` null = chưa rõ.",
  "params": "input: { workItemId: string; projectId: null | string }"
 },
 {
  "id": "work-item-links#createWorkItemLink",
  "module": "work-item-links",
  "name": "createWorkItemLink",
  "kind": "write",
  "doc": "",
  "params": "data: { sourceId: string; linkType: string; targetWorkItemId?: undefined | string; targetBugId?: undefined | string; targetTestCaseId?: undefined | string }"
 },
 {
  "id": "work-item-links#deleteWorkItemLink",
  "module": "work-item-links",
  "name": "deleteWorkItemLink",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "work-item-links#searchLinkableItems",
  "module": "work-item-links",
  "name": "searchLinkableItems",
  "kind": "read",
  "doc": "",
  "params": "query: string, excludeStoryId?: undefined | string"
 },
 {
  "id": "work-item-panel#getWorkItemPanelData",
  "module": "work-item-panel",
  "name": "getWorkItemPanelData",
  "kind": "read",
  "doc": "Gom 1 work item + toàn bộ metadata của SPACE chứa nó (members, epics, types, sprints, releases, stages, customers) để mở <WorkItemDetailPanel/> từ ngữ cảnh KHÔNG đứng trong một space cố định (item có thể thuộc space bất kỳ mà người xem là thành viên). Kiểm quyền trước khi nạp gì: xem được item (thành viên space + security level, docs/AUTHZ.md), nên mọi metadata bên dưới đều thuộc 1 space người gọ…",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-repos#getWorkItemRepoField",
  "module": "work-item-repos",
  "name": "getWorkItemRepoField",
  "kind": "read",
  "doc": "Dữ liệu ô Repo của 1 việc. Không có repo đang dùng → options rỗng (panel ẩn ô).",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-repos#updateWorkItemRepos",
  "module": "work-item-repos",
  "name": "updateWorkItemRepos",
  "kind": "write",
  "doc": "Thay cả bộ repo của việc. `keys`: key repo đang dùng, tối đa REPO_LIMITS.perTask; [] = bỏ hết (chưa chọn repo — Agent Dev hỏi PO). Ghi lịch sử việc khi có đổi. Trả danh sách đã lưu (đã chuẩn hoá).",
  "params": "workItemId: string, keys: unknown"
 },
 {
  "id": "work-item-sprints#getWorkItemSprints",
  "module": "work-item-sprints",
  "name": "getWorkItemSprints",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-sprints#removeWorkItemFromSprint",
  "module": "work-item-sprints",
  "name": "removeWorkItemFromSprint",
  "kind": "write",
  "doc": "Gỡ việc khỏi 1 sprint trong danh sách. Trả danh sách mới.",
  "params": "workItemId: string, sprintId: string"
 },
 {
  "id": "work-item-sprints#getWorkItemSprintChoices",
  "module": "work-item-sprints",
  "name": "getWorkItemSprintChoices",
  "kind": "read",
  "doc": "Sprint của space chọn được cho việc (đang chạy / sắp tới) — ô chọn trong mục Sprint, chỉ người sửa được việc.",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-sprints#changeWorkItemSprint",
  "module": "work-item-sprints",
  "name": "changeWorkItemSprint",
  "kind": "write",
  "doc": "Đưa việc vào sprint / đổi sprint / về Backlog (sprintId = null). Trả danh sách sprint mới. Sprint cũ chưa xong bị bỏ khỏi danh sách (coi là chọn nhầm), đã xong thì giữ — EXC-1789 G3.",
  "params": "workItemId: string, sprintId: null | string"
 },
 {
  "id": "work-item-targets#getWorkItemProjectFields",
  "module": "work-item-targets",
  "name": "getWorkItemProjectFields",
  "kind": "read",
  "doc": "Dữ liệu cho 2 ô của khung chi tiết: dự án cùng space (kèm chỉ tiêu + Epic của từng dự án), dự án + chỉ tiêu đang gắn, cờ sửa. Space không có mục Dự án (không phải Scrum) / loại việc không dùng (Bug, Deal…) → enabled = false, giao diện ẩn ô. Danh sách dự án = dự án cùng space người xem thấy được (luật Riêng tư EXC-1788). Việc đang thuộc dự án Riêng tư người xem không thấy → hiện \"Dự án riêng tư\", …",
  "params": "workItemId: string"
 },
 {
  "id": "work-item-targets#setWorkItemTargets",
  "module": "work-item-targets",
  "name": "setWorkItemTargets",
  "kind": "write",
  "doc": "Lưu cả bộ chỉ tiêu phục vụ của 1 Epic / Story / Task (thay toàn bộ). Quyền = sửa được việc đó. Chỉ tiêu phải thuộc dự án hiện tại của việc — gọi thẳng với chỉ tiêu dự án khác bị chặn. Epic ghi space_project_epic_target (cùng chỗ Agent PO ghi), Story / Task ghi work_item_target.",
  "params": "input: { workItemId: string; targetIds: string[] }"
 },
 {
  "id": "work-items#getWorkItems",
  "module": "work-items",
  "name": "getWorkItems",
  "kind": "read",
  "doc": "",
  "params": "filters?: undefined | { status?: undefined | string; parentId?: undefined | string; spaceId?: undefined | string; sprintId?: undefined | null | string; excludeEpics?: undefined | false | true; includeProposals?: undefined | false | true; staffAgentFilter?: undefined | false | true }"
 },
 {
  "id": "work-items#getWorkItem",
  "module": "work-items",
  "name": "getWorkItem",
  "kind": "read",
  "doc": "Work item đầy đủ cho panel / trang chi tiết. Không có hoặc không xem được → null (cùng 1 kết quả).",
  "params": "id: string"
 },
 {
  "id": "work-items#createWorkItem",
  "module": "work-items",
  "name": "createWorkItem",
  "kind": "write",
  "doc": "Tạo việc: data = { title, spaceId, typeId (id loại việc — spaces#getWorkItemTypes), assigneeId, deadline, description… }.",
  "params": "data: CreateWorkItemData"
 },
 {
  "id": "work-items#updateWorkItem",
  "module": "work-items",
  "name": "updateWorkItem",
  "kind": "write",
  "doc": "Sửa việc: id + data chỉ gồm các trường cần đổi (title, description, status, priority, assigneeId, deadline…).",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "work-items#deleteWorkItem",
  "module": "work-items",
  "name": "deleteWorkItem",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "work-items#updateWorkItemSpec",
  "module": "work-items",
  "name": "updateWorkItemSpec",
  "kind": "write",
  "doc": "",
  "params": "id: string, specHtml: null | string"
 },
 {
  "id": "work-items#getWorkItemSpec",
  "module": "work-items",
  "name": "getWorkItemSpec",
  "kind": "read",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "work-items#reorderBacklog",
  "module": "work-items",
  "name": "reorderBacklog",
  "kind": "write",
  "doc": "",
  "params": "orderedIds: string[]"
 },
 {
  "id": "work-items#moveWorkItemToStage",
  "module": "work-items",
  "name": "moveWorkItemToStage",
  "kind": "write",
  "doc": "Kéo deal sang stage khác (Pipeline, kanban tab Deal của khách). Deal vào stage nhóm Lost (Cancel) phải có lý do mất — gửi kèm `lossReason` (hộp thoại lý do) hoặc deal đã có sẵn; thiếu → từ chối, deal giữ stage cũ (OGS-60). Đổi stage ghi stageChangedAt.",
  "params": "id: string, stageId: null | string, lossReason?: undefined | null | string, wonProject?: undefined | { ownerId?: undefined | null | string; startDate?: undefined | null | string }"
 },
 {
  "id": "work-items#validateRequiredFields",
  "module": "work-items",
  "name": "validateRequiredFields",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-items#reorderSubtasks",
  "module": "work-items",
  "name": "reorderSubtasks",
  "kind": "write",
  "doc": "Sắp xếp subtask của MỘT item cha (cần quyền sửa item cha).",
  "params": "orderedIds: string[]"
 },
 {
  "id": "work-items#moveAndReorderBacklog",
  "module": "work-items",
  "name": "moveAndReorderBacklog",
  "kind": "write",
  "doc": "Atomic: move a set of work items to a sprint AND reorder the destination list.",
  "params": "moveIds: string[], destSprintId: null | string, orderedIds: string[]"
 },
 {
  "id": "work-items#linkTestCase",
  "module": "work-items",
  "name": "linkTestCase",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, testCaseId: string"
 },
 {
  "id": "work-items#unlinkTestCase",
  "module": "work-items",
  "name": "unlinkTestCase",
  "kind": "write",
  "doc": "",
  "params": "workItemId: string, testCaseId: string"
 },
 {
  "id": "work-items#createSubItem",
  "module": "work-items",
  "name": "createSubItem",
  "kind": "write",
  "doc": "",
  "params": "data: { title: string; workItemId: string; assigneeId?: undefined | string; managerId?: undefined | null | string }"
 },
 {
  "id": "work-items#updateSubItem",
  "module": "work-items",
  "name": "updateSubItem",
  "kind": "write",
  "doc": "",
  "params": "id: string, data: Record<string, unknown>"
 },
 {
  "id": "work-items#deleteSubItem",
  "module": "work-items",
  "name": "deleteSubItem",
  "kind": "write",
  "doc": "",
  "params": "id: string"
 },
 {
  "id": "work-items#getBugStories",
  "module": "work-items",
  "name": "getBugStories",
  "kind": "read",
  "doc": "",
  "params": "spaceId: string"
 },
 {
  "id": "work-items#bulkMoveToSprintAction",
  "module": "work-items",
  "name": "bulkMoveToSprintAction",
  "kind": "write",
  "doc": "",
  "params": "ids: string[], sprintId: null | string"
 },
 {
  "id": "work-items#bulkUpdateStatusAction",
  "module": "work-items",
  "name": "bulkUpdateStatusAction",
  "kind": "write",
  "doc": "",
  "params": "ids: string[], status: string"
 },
 {
  "id": "work-reminders#getWorkReminders",
  "module": "work-reminders",
  "name": "getWorkReminders",
  "kind": "read",
  "doc": "",
  "params": "workItemId: string"
 },
 {
  "id": "work-week#searchWeekTasks",
  "module": "work-week",
  "name": "searchWeekTasks",
  "kind": "read",
  "doc": "Ô \"Công việc liên quan\" của form sự kiện: việc chưa xong của TUẦN chứa `day` (kể cả việc ngoài sprint), lọc từ khoá.",
  "params": "input: { person?: undefined | null | string; day: string; query?: undefined | string }"
 },
 {
  "id": "work-week#getCalendarWeekPlan",
  "module": "work-week",
  "name": "getCalendarWeekPlan",
  "kind": "read",
  "doc": "Kế hoạch tuần cho cảnh báo \"Chưa xếp lịch\" trên Lịch (src/lib/calendar-unscheduled.ts): việc CHƯA XONG có hạn chót trong tuần / thuộc sprint đang chạy (loadWeekTasks chế độ \"all\" — kể cả việc ngoài sprint). \"Đã xếp\" do client tự suy ra từ các khối đang có trên lưới → kéo / xoá khối là cảnh báo đổi ngay, không cần tải lại.",
  "params": "input: { person?: undefined | null | string; weekStart: string }"
 },
 {
  "id": "work-week#getWorkWeek",
  "module": "work-week",
  "name": "getWorkWeek",
  "kind": "read",
  "doc": "Tuần của 1 người: công việc tuần (+ chụp tiến độ hôm nay cho đường tiến độ). person bỏ trống = tôi.",
  "params": "input: { person?: undefined | string; weekStart: string }"
 },
 {
  "id": "work-week#setTaskProgress",
  "module": "work-week",
  "name": "setTaskProgress",
  "kind": "write",
  "doc": "% hoàn thành nhập tay (0..100) cho việc / subtask KHÔNG có checklist. Ghi luôn điểm hôm nay của đường tiến độ. Trả `status` sau khi lưu (% lên 100 → có thể đã tự Xong) để side panel cập nhật ô Status không cần tải lại.",
  "params": "input: { kind: 'item' | 'subtask'; id: string; percent: number }"
 },
 {
  "id": "work-week#getDailyReport",
  "module": "work-week",
  "name": "getDailyReport",
  "kind": "read",
  "doc": "Báo cáo ngày của 1 người (chưa nộp → bản nháp tự tổng hợp). person bỏ trống = tôi.",
  "params": "input: { person?: undefined | string; date: string }"
 },
 {
  "id": "work-week#saveDailyReport",
  "module": "work-week",
  "name": "saveDailyReport",
  "kind": "write",
  "doc": "Nộp / sửa báo cáo ngày của CHÍNH MÌNH (chụp lại phần tự tổng hợp lúc lưu). 1 ô báo cáo → cột \"results\"; \"tomorrow\" / \"blockers\" (báo cáo cũ 3 ô) ghi rỗng — editor đã gộp chữ cũ vào ô báo cáo. Cần chữ HOẶC ít nhất 1 tệp. File bị bỏ khỏi danh sách → xoá object R2 (best-effort).",
  "params": "input: { date: string; report: string; attachments: DailyAttachment[] }"
 },
 {
  "id": "work-week#listDailyReports",
  "module": "work-week",
  "name": "listDailyReports",
  "kind": "read",
  "doc": "Báo cáo ngày của mọi người (đã nộp / chưa nộp) — mọi người xem được của nhau.",
  "params": "input: { date: string }"
 },
 {
  "id": "workload#getWorkloadFilterOptions",
  "module": "workload",
  "name": "getWorkloadFilterOptions",
  "kind": "read",
  "doc": "Ô lọc của tab: dự án người xem xem được trong space, team = phòng ban đang hoạt động trên Sơ đồ tổ chức (HR).",
  "params": "spaceId: string"
 },
 {
  "id": "workload#getWorkload",
  "module": "workload",
  "name": "getWorkload",
  "kind": "read",
  "doc": "Bảng Workload của space theo tuần / dự án / team.",
  "params": "input: { spaceId: string; weekStart?: undefined | null | string; projectId?: undefined | null | string; teamId?: undefined | null | string }"
 },
 {
  "id": "workload#setWeeklyCapacity",
  "module": "workload",
  "name": "setWeeklyCapacity",
  "kind": "write",
  "doc": "Lưu năng lực tuần (giờ) của 1 người; null = xoá (về \"—\"). Trả số đã lưu.",
  "params": "input: { spaceId: string; userId: string; hours: null | number }"
 }
];
