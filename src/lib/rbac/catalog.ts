/**
 * Catalog quyền (single source of truth) — phân quyền theo TỪNG MỤC MENU.
 *
 * Mô hình:
 * - Menu MẶC ĐỊNH (Dashboard, My Tasks, Workflow): luôn thấy, KHÔNG nằm trong phân quyền.
 * - Mỗi menu cấu hình được: quyền `view` (thấy menu/vào trang) + các quyền CRUD của tính năng.
 * - ADMIN (role.isAdmin hoặc enum ADMIN) bỏ qua mọi check → full quyền.
 * - SPACE KHÔNG nằm ở đây: quyền trong space cấu hình riêng từng space (vai trò + ma trận quyền của space —
 *   src/lib/space-permissions.ts, docs/SPACE-ROLES.md). Vì vậy không có space / work item /
 *   Discovery / Test case ở catalog này.
 *
 * Bảng Permission trong DB được sync từ đây (seedRbac) — key không còn trong catalog sẽ bị prune.
 */

export const PERMISSIONS = [
  // Goals
  { key: "goals.view", module: "goals", label: "Xem Goals (thấy menu)" },
  { key: "goals.create", module: "goals", label: "Tạo goal" },
  // Cặp "của mình" / "của người khác" (2026-10-23): của mình = mình là PIC (owner) hoặc người tạo goal.
  { key: "goals.edit_own", module: "goals", label: "Sửa goal của mình (mình là PIC hoặc người tạo)" },
  { key: "goals.edit", module: "goals", label: "Sửa goal của người khác" },
  { key: "goals.delete_own", module: "goals", label: "Xoá goal của mình (mình là PIC hoặc người tạo)" },
  { key: "goals.delete", module: "goals", label: "Xoá goal của người khác" },

  // Quality (trước đây là "Performance" — chất lượng dev)
  { key: "quality.view", module: "quality", label: "Xem Quality (thấy menu)" },

  // Activity
  { key: "activity.view", module: "activity", label: "Xem Activity (thấy menu)" },

  // Users
  { key: "users.view", module: "users", label: "Xem Users (thấy menu)" },
  { key: "users.create", module: "users", label: "Tạo user" },
  { key: "users.edit", module: "users", label: "Sửa / khoá user, đặt lại mật khẩu" },
  { key: "users.delete", module: "users", label: "Xoá user" },
  // OGS-168: đổi vai trò (loại tài khoản) không cần roles.manage nữa — People (vai trò V6.3 v63_ppl) có quyền này. Không cấp được Admin.
  { key: "users.role", module: "users", label: "Đổi vai trò (loại tài khoản) của user, tạo user với vai trò bất kỳ trừ Admin" },
  // OGS-168: hàng chờ phân công lại — việc của người bị khóa chờ quản lý chọn người nhận. CEO, People (v63_ppl), Admin (bypass).
  { key: "users.reassign", module: "users", label: "Hàng chờ phân công lại: xem và chọn người nhận việc của người bị khóa" },
  // OGS-168: bật / tắt quyền xem lương riêng cho từng người — CHỈ CEO (quyền "chỉ gán": Admin không tự có, bot không bao giờ có).
  {
    key: "users.salary_grant",
    module: "users",
    label: "Cấp / thu quyền xem lương cho từng người (chỉ CEO — Admin không tự có)",
  },
  { key: "menus.manage", module: "users", label: "Cấu hình Left Menu: tạo profile menu, gán người dùng" },

  // Roles
  { key: "roles.view", module: "roles", label: "Xem Roles & phân quyền (thấy menu)" },
  { key: "roles.manage", module: "roles", label: "Tạo / sửa role, chỉnh phân quyền, gán role cho user" },

  // Products
  { key: "products.view", module: "products", label: "Xem Products (thấy menu)" },
  { key: "products.create", module: "products", label: "Tạo product" },
  { key: "products.edit", module: "products", label: "Sửa product" },
  { key: "products.delete", module: "products", label: "Xoá product" },

  // Notifications
  { key: "notifications.view", module: "notifications", label: "Vào trang Gửi thông báo + xem lịch sử đã gửi (thấy menu)" },
  { key: "notifications.send", module: "notifications", label: "Gửi thông báo hệ thống" },

  // Chat — ai cũng chat / tạo kênh; quyền này để kiểm duyệt
  { key: "chat.manage", module: "chat", label: "Quản lý Chat: xoá nhóm / tin nhắn của người khác, thêm / gỡ thành viên mọi nhóm" },

  // Spaces
  { key: "spaces.create", module: "spaces", label: "Tạo space mới (Scrum / CRM)" },

  // Dự án & Công việc (OGS-146) — thấy mục "Dự án & Công việc" và vào được space loại Dự án (Scrum). Không có quyền → ẩn ở menu, thanh
  // dưới điện thoại, Tạo nhanh, tìm kiếm và máy chủ chặn như người ngoài space (src/lib/rbac/project-gate-model.ts, src/lib/authz.ts).
  // Space Khách hàng (CRM) không bị ảnh hưởng. Admin hệ thống có qua bypass; tài khoản hệ thống (bot) không bị chặn.
  {
    key: "projects.view",
    module: "projects",
    label: "Xem Dự án & Công việc: thấy mục Dự án & Công việc, vào các space loại Dự án (Scrum) mình là thành viên",
  },

  // Tất cả việc (OGS-141) — CHỈ XEM: màn "Tất cả việc" + chi tiết việc chỉ đọc ở mọi space (kể cả space chưa là thành viên, việc có
  // Mức bảo mật), phạm vi "Toàn công ty" ở Việc của tôi. Không mở trang space, không thêm quyền sửa / xoá. Admin hệ thống có qua bypass.
  // Kiểm ở src/lib/all-work/all-work-access.ts (canViewAllWorkItems) — KHÔNG đi qua hàm kiểm "xem được việc" dùng chung.
  {
    key: "work_items.view_all",
    module: "workItems",
    label: "Xem tất cả việc: thấy mục Tất cả việc, xem chỉ đọc mọi việc ở mọi space (kể cả space chưa là thành viên, việc có Mức bảo mật)",
  },

  // Nhân sự (OGS-13) — OGS-186: nhóm "Nhân sự" gộp vào nhóm People (module "people"); khoá giữ nguyên. OGS-146 (Anna chốt 11/12): vào khu 06 Nhân sự & Phân quyền (danh sách NV, sơ đồ tổ chức, hồ sơ người khác) cần
  // "hr.view" hoặc "hr.manage"; không có → ẩn mục 06, máy chủ chặn. Hồ sơ của chính mình (/profile) ai cũng xem. Bot không bị chặn.
  {
    key: "hr.view",
    module: "people",
    label: "Xem Nhân sự & Phân quyền: thấy mục Nhân sự & Phân quyền, xem danh sách nhân viên, sơ đồ tổ chức, hồ sơ người khác",
  },
  {
    key: "hr.manage",
    module: "people",
    label: "Quản lý nhân sự: thêm / sửa hồ sơ NV, xem thông tin cá nhân & hợp đồng, NV nghỉ việc, xuất Excel, danh mục",
  },
  // Lương (OGS-68) — KHÔNG đi theo luật "Admin có mọi quyền": chỉ ai được gán role có quyền này (mặc định "HR", "CEO").
  {
    key: "hr.salary",
    module: "people",
    label: "Xem / sửa lương, phụ cấp, thuế & bảo hiểm của NV, xuất Excel kèm lương (Admin không tự có — phải gán role)",
  },

  // Tổng quan CEO (OGS-36) — admin hệ thống luôn có (bypass); người khác gán qua Vai trò. Số chỉ đếm dữ liệu người xem được xem.
  { key: "ceo.view", module: "ceo", label: "Xem Tổng quan CEO (thấy menu, mở trang, danh sách chung, Xuất CSV)" },
  // OGS-303: CEO Radar (tab Mục tiêu kinh doanh) — doanh thu, khách theo hạng, dòng tiền, kịch bản, cài đặt. Quyền "chỉ gán"
  // (EXPLICIT_ONLY_PERMISSIONS): chỉ vai CEO V6.3, Admin không tự có; máy chủ kiểm thêm "là CEO V6.3". DB: prisma/sql/2026-12-27-ogs303-ceo-radar.sql.
  {
    key: "ceo.radar",
    module: "ceo",
    label: "Xem / sửa CEO Radar: doanh thu, khách theo hạng, dòng tiền, kịch bản và cài đặt (chỉ CEO V6.3, Admin không tự có)",
  },

  // Finance (OGS-69) — hợp đồng, hóa đơn, khoản chi, giao dịch NH, nhà cung cấp, công nợ. Admin hệ thống có qua bypass.
  // Không mở cho API / MCP của agent, không vào tìm kiếm toàn cục.
  { key: "finance.view", module: "finance", label: "Xem Finance: thấy mục 05, mở /finance, xem số tiền, công nợ, chi tiết" },
  {
    key: "finance.manage",
    module: "finance",
    label: "Quản lý Finance: tạo / sửa / xoá hợp đồng, hóa đơn, chặng thu, khoản chi, giao dịch NH, nhà cung cấp; chốt / mở kỳ (có luôn quyền Xem)",
  },
  // OGS-202: quyền RIÊNG cho 2 tab Bank Reconciliation + AR & AP Tracker (không đi theo finance.view — HR cũ từng có finance.view).
  // Chỉ cấp cho ceo, v63_ceo, v63_fin, accountant (FINANCE_RECON_GRANTS); Admin hệ thống có qua bypass như mọi quyền Finance.
  { key: "finance.recon.view", module: "finance", label: "Xem Bank Reconciliation và AR & AP Tracker: thấy 2 tab ở /finance, gọi API của 2 tab" },
  // OGS-395: quyền RIÊNG cho 2 nút "Nhập từ Sheet" + "Xuất Excel (FO)" ở tab Giao dịch NH và tab Đối soát (file FO sheet 05 + 06).
  // Chỉ cấp cho ceo, v63_ceo, v63_fin (FINANCE_BANK_SHEET_GRANTS) — Kế toán không có; Admin hệ thống có qua bypass như mọi quyền Finance.
  { key: "finance.bank.sheet", module: "finance", label: "Nhập từ Sheet / Xuất Excel file FO (sheet 05, 06) ở tab Giao dịch NH và tab Đối soát" },

  // Commerce Operations (OGS-80 / OGS-81) — hồ sơ vận hành E-commerce, Social / DTC, Cross-border, Media Ads, Livestream… Admin hệ thống có qua bypass.
  // Không mở cho API / MCP của agent, không vào tìm kiếm toàn cục.
  { key: "commerce.view", module: "commerce", label: "Xem Commerce Operations: thấy mục 04, mở /commerce, xem hồ sơ vận hành, chiến dịch Ads, số liệu, log thay đổi" },
  {
    key: "commerce.manage",
    module: "commerce",
    label: "Quản lý Commerce Operations: tạo / sửa / lưu trữ hồ sơ vận hành và chiến dịch Ads, nhập số liệu tay / CSV, chuyển trạng thái (có luôn quyền Xem)",
  },
  // Data Hub (OGS-83) — 3 quyền sửa / công thức cấp cho CEO (+ Admin qua bypass), không mở cho API / MCP của agent (bot không tự gỡ cờ
  // Dừng / Chỉ đọc của mình). OGS-146: xem Data Hub cũng cần quyền "datahub.view" (trước đó ai đăng nhập cũng xem).
  { key: "datahub.view", module: "datahub", label: "Xem Data Hub: thấy mục Data Hub, mở trang Data Hub" },
  { key: "datahub.agent.manage", module: "datahub", label: "Sửa Agent Control: hồ sơ vận hành bot, Dừng / Chạy lại, bật / tắt Chỉ đọc" },
  { key: "datahub.kpi.manage", module: "datahub", label: "Từ điển KPI: tạo / sửa KPI, tạo phiên bản, chốt số theo kỳ, thêm / gỡ nơi dùng" },
  { key: "datahub.formula.view", module: "datahub", label: "Xem công thức nội bộ (công thức KPI, công thức các trường tự tính)" },
  // OGS-206: CEO quản lý Hệ thống — trần chi phí agent + tỷ giá USD→₫, xác nhận nhập / hoàn tác lô Nhập dữ liệu lần đầu. Quyền "chỉ gán"
  // (EXPLICIT_ONLY_PERMISSIONS): Admin không tự có. DB: prisma/sql/2026-12-23-ogs206-agent-cost-first-import.sql.
  {
    key: "datahub.ceo.manage",
    module: "datahub",
    label: "CEO quản lý Hệ thống: sửa trần chi phí agent và tỷ giá, xác nhận nhập / hoàn tác lô Nhập dữ liệu lần đầu",
  },
  // Company Hub (OGS-34) — tài liệu nội bộ (chỉ lưu link). Lọc theo mức chia sẻ ở máy chủ (src/lib/sharing-level.ts).
  // Mặc định: Xem = mọi vai trò nội bộ; Quản lý + Nội bộ cốt lõi = CEO (Admin có qua bypass). Tài khoản hệ thống (bot / duyệt app) không vào.
  { key: "companyHub.view", module: "companyHub", label: "Xem Company Hub: thấy mục 08, xem tài liệu Nội bộ và Có thể chia sẻ" },
  {
    key: "companyHub.manage",
    module: "companyHub",
    label: "Quản lý Company Hub: thêm / sửa tài liệu, mẫu, bài đào tạo, bản tin; duyệt Market Update (có luôn quyền Xem)",
  },
  // OGS-252 (Anna 24/12): chỉ CEO và People được Xoá. Quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS): Admin không tự có.
  // DB đang chạy: prisma/sql/2026-12-24-ogs252-hub-delete-perm.sql (= HUB_DELETE_GRANTS).
  {
    key: "companyHub.delete",
    module: "companyHub",
    label: "Xoá tài liệu Company Hub: xoá tài liệu, mẫu, bài đào tạo, bản tin (chỉ CEO và Nhân sự)",
  },
  {
    key: "companyHub.core.view",
    module: "companyHub",
    label: "Xem tài liệu Nội bộ cốt lõi của Company Hub: thấy, tạo và sửa bản ghi Nội bộ cốt lõi",
  },

  // ── V6.3 (OGS-166) — khoá của bảng quyền V6.3 (spec mục 8). Chỉ cấp cho 5 vai trò v63_* (V63_ROLE_GRANTS); vai trò cũ không đổi.
  // Việc này chỉ nạp khoá: lọc "khách team mình" / "trong phạm vi" và luồng duyệt làm ở các việc sau (OGS-170, 172, 174…).
  { key: "ceo.overview", module: "ceo", label: "Xem CEO Overview (trang tổng quan của CEO)" },
  { key: "modulemap.view", module: "roles", label: "Xem Bản đồ module & quyền" },
  { key: "people.view", module: "people", label: "Xem People: thấy mục People và Trang chủ People" },
  { key: "clients.view", module: "clients", label: "Xem Clients: thấy mục Clients (Manager / Staff: khách team mình)" },
  { key: "clients.view_all", module: "clients", label: "Xem toàn bộ khách của mọi team" },
  { key: "clients.edit", module: "clients", label: "Sửa hồ sơ khách (CUS)" },
  { key: "client.create", module: "clients", label: "Tạo Client" },
  { key: "brand.create", module: "clients", label: "Tạo Brand" },
  // OGS-322 (Anna 27/12 "Chỉ CEO có quyền này"): xoá Khách hàng / Nhãn hàng — quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS): chỉ vai CEO V6.3,
  // Admin không tự có; máy chủ kiểm thêm "là CEO V6.3" (người thật, không bot / MCP). DB: prisma/sql/2026-12-27-ogs322-client-delete.sql.
  {
    key: "client.delete",
    module: "clients",
    label: "Xoá Khách hàng / Nhãn hàng không có dữ liệu liên quan (chỉ CEO V6.3, Admin không tự có)",
  },
  // OGS-186: "Cấp mã PRJ" và "Xem Giá trị HĐ" chuyển sang nhóm Clients (trước ở Commercial Operations / Tài chính).
  { key: "prj.issue", module: "clients", label: "Cấp mã PRJ" },
  { key: "contract.value.view", module: "clients", label: "Xem Giá trị hợp đồng (Manager / Staff: trong phạm vi)" },
  // OGS-186: phân hệ Commercial Operations đã bỏ (không còn ở menu, bảng Quyền theo vai trò, trang). Khoá GIỮ trong catalog vì khoá
  // không còn ở đây bị xoá khi khởi động (sync.ts) — kéo theo vai trò cũ và quyền cấp riêng. Vai trò v63_* không còn khoá này.
  { key: "commercial_ops.view", module: "commercialOps", label: "Xem Commercial Operations" },
  { key: "money.collected.view", module: "finance", label: "Xem Đã thu, Còn phải thu, Ngân sách" },
  { key: "task.approve_submit", module: "approvals", label: "Duyệt việc để trình lên CEO (Manager)" },
  { key: "task.approve_final", module: "approvals", label: "Duyệt cuối (CEO)" },

  // ── V6.3 Chấm công & OT (OGS-195) — chỉ cấp cho vai v63_* (V63_OT_GRANTS). Máy chủ kiểm thêm vai V6.3 (gửi: Commercial Staff; duyệt:
  // Manager cùng team / People / CEO theo cấp của phiếu; báo cáo: People, CEO; khoá kỳ: People) — src/lib/attendance/ot-server.ts.
  { key: "ot.submit", module: "attendance", label: "Gửi phiếu OT, sửa và gửi lại phiếu bị trả sửa (Commercial Staff)" },
  { key: "ot.approve", module: "attendance", label: "Duyệt / trả sửa phiếu OT ở cấp của mình (Manager, People, CEO)" },
  { key: "ot.report", module: "attendance", label: "Xem báo cáo Chấm công & OT, xuất Excel" },
  { key: "ot.period.lock", module: "attendance", label: "Khoá kỳ chấm công & OT" },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

/**
 * Quyền CHỈ có khi role được gán thật sự mang quyền đó — Admin (enum ADMIN / role isAdmin) KHÔNG tự có, tài khoản hệ thống (bot)
 * không bao giờ có (OGS-68: lương chỉ HR / CEO, không mở cho API / MCP; OGS-168: cấp quyền lương riêng chỉ CEO). Kiểm ở can()
 * (src/lib/rbac/can.ts). hr.salary còn có thể đến từ cờ riêng User.salaryAccess (CEO bật — permission-model.ts).
 * OGS-206: datahub.ceo.manage (trần chi phí agent, tỷ giá, xác nhận / hoàn tác Nhập dữ liệu lần đầu) — chỉ vai CEO, Admin không tự có.
 */
export const EXPLICIT_ONLY_PERMISSIONS: ReadonlySet<PermissionKey> = new Set<PermissionKey>([
  "hr.salary",
  "users.salary_grant",
  "datahub.ceo.manage",
  // OGS-252: Xoá tài liệu Company Hub — chỉ CEO và People, Admin không tự có.
  "companyHub.delete",
  // OGS-303: CEO Radar — chỉ CEO V6.3, Admin không tự có.
  "ceo.radar",
  // OGS-322: Xoá Khách hàng / Nhãn hàng — chỉ CEO V6.3, Admin không tự có.
  "client.delete",
]);

/** Thứ tự + nhãn module (= tên menu) để nhóm trong UI ma trận. */
export const PERMISSION_MODULES: { key: string; label: string }[] = [
  { key: "goals", label: "Goals" },
  { key: "quality", label: "Quality" },
  { key: "activity", label: "Activity" },
  { key: "users", label: "Users" },
  { key: "roles", label: "Roles" },
  { key: "products", label: "Products" },
  { key: "notifications", label: "Notifications" },
  { key: "chat", label: "Chat" },
  { key: "spaces", label: "Spaces" },
  { key: "projects", label: "Dự án & Công việc" },
  { key: "workItems", label: "Tất cả việc" },
  { key: "ceo", label: "Tổng quan CEO" },
  { key: "finance", label: "Tài chính" },
  { key: "commerce", label: "Commerce Operations" },
  { key: "datahub", label: "Data Hub" },
  { key: "companyHub", label: "Company Hub" },
  { key: "clients", label: "Clients" },
  { key: "commercialOps", label: "Commercial Operations" },
  { key: "people", label: "People" },
  { key: "approvals", label: "Duyệt việc" },
  { key: "attendance", label: "Chấm công & OT" },
];

/**
 * Role hệ thống (seed). admin.isAdmin = full bypass. Tên / mô tả chỉ dùng khi TẠO role — sau đó Admin đổi ở tab Phân quyền (OGS-127).
 * Admin + 4 role gắn loại tài khoản (qa / dev / sale / operation) không xoá được; các role còn lại xoá được khi 0 người và seed
 * không tạo lại (src/lib/rbac/system-role-seed.ts).
 */
export const SYSTEM_ROLES: { key: string; name: string; description: string; isAdmin: boolean; sortOrder: number }[] = [
  { key: "admin", name: "Admin", description: "Toàn quyền hệ thống (full access)", isAdmin: true, sortOrder: 0 },
  { key: "qa", name: "QA", description: "Kiểm thử & chất lượng", isAdmin: false, sortOrder: 1 },
  { key: "dev", name: "Developer", description: "Lập trình viên", isAdmin: false, sortOrder: 2 },
  // OGS-127: tên hiển thị "Business Development" (trước là "Sale"); key 'sale' / enum SALE giữ nguyên. DB đang chạy đổi bằng
  // prisma/sql/2026-12-11-ogs127-role-admin.sql (seed chỉ đặt tên khi TẠO role, không đè tên Admin đã đổi).
  { key: "sale", name: "Business Development", description: "Kinh doanh / CRM", isAdmin: false, sortOrder: 3 },
  { key: "operation", name: "Operation", description: "Vận hành", isAdmin: false, sortOrder: 4 },
  // Không map từ enum User.role — gán tay ở /roles (OGS-13).
  { key: "hr_admin", name: "HR Admin", description: "Quản lý hồ sơ nhân sự và danh mục", isAdmin: false, sortOrder: 5 },
  // OGS-68: 2 role mang quyền lương (hr.salary). Không tự gán cho ai — gán tay ở /roles. Phòng ban độc lập với role.
  { key: "hr", name: "HR", description: "Nhân sự: quản lý hồ sơ NV + xem / sửa lương, thuế & bảo hiểm", isAdmin: false, sortOrder: 6 },
  { key: "ceo", name: "CEO", description: "Giám đốc: quản lý hồ sơ NV + xem / sửa lương, thuế & bảo hiểm", isAdmin: false, sortOrder: 7 },
  // OGS-69: Kế toán — xem + quản lý Finance. Không tự gán cho ai (gán tay ở /roles).
  { key: "accountant", name: "Kế toán", description: "Finance: hợp đồng, hóa đơn, khoản chi, giao dịch NH, công nợ, chốt kỳ", isAdmin: false, sortOrder: 8 },
  // OGS-166: 5 vai trò V6.3 (tiền tố v63_ để không trùng ceo / finance / hr có sẵn). KHÔNG gán tay ở /roles: luôn đi theo cột
  // User.v63_role (setV63Role — src/lib/rbac/v63-admin.ts). DB đang chạy: prisma/sql/2026-12-19-ogs166-v63-roles.sql.
  { key: "v63_ceo", name: "CEO (V6.3)", description: "V6.3: CEO — xem toàn bộ, duyệt cuối", isAdmin: false, sortOrder: 20 },
  { key: "v63_mgr", name: "Commercial Manager (V6.3)", description: "V6.3: quản lý khách của team, tạo Client / Brand, duyệt để trình", isAdmin: false, sortOrder: 21 },
  { key: "v63_staff", name: "Commercial Staff (V6.3)", description: "V6.3: làm việc với khách của team mình", isAdmin: false, sortOrder: 22 },
  { key: "v63_fin", name: "Finance (V6.3)", description: "V6.3: Finance, Commercial Operations, xem toàn bộ khách (chỉ đọc), cấp PRJ", isAdmin: false, sortOrder: 23 },
  { key: "v63_ppl", name: "People (V6.3)", description: "V6.3: People (nhân sự)", isAdmin: false, sortOrder: 24 },
  // OGS-226: vai gộp Tài chính & Nhân sự (cột v63_role = finppl) — quyền = Finance + People. DB: prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql.
  { key: "v63_finppl", name: "Tài chính & Nhân sự (V6.3)", description: "V6.3: vai gộp Finance + People — quyền của cả 2 vai", isAdmin: false, sortOrder: 25 },
  // OGS-226 v2 có thêm role v63_salesops (Kinh doanh & Vận hành) — OGS-272 (Anna 26/12) bỏ vai này, gộp vào Quản lý kinh doanh: seed
  // không tạo nữa; role vẫn để trong DB (không ai giữ) để quay lui. Mã cũ tính như v63_mgr (V63_RETIRED_ROLES — v63-model.ts).
];

/** Map enum UserRole hiện tại → key system role (backfill UserRoleAssignment). */
export const ENUM_ROLE_TO_KEY: Record<"ADMIN" | "QA" | "DEV" | "SALE" | "OPERATION", string> = {
  ADMIN: "admin",
  QA: "qa",
  DEV: "dev",
  SALE: "sale",
  OPERATION: "operation",
};

/**
 * Khoá quyền thêm cho bảng quyền V6.3 (OGS-166). Vai trò cũ (ceo, hr, accountant…) KHÔNG được cấp các khoá này (AC7: người chưa có
 * v63_role giữ quyền như trước); Admin hệ thống vẫn có qua bypass.
 */
export const V63_PERMISSION_KEYS: readonly PermissionKey[] = [
  "ceo.overview",
  "modulemap.view",
  "people.view",
  "clients.view",
  "clients.view_all",
  "clients.edit",
  "client.create",
  "brand.create",
  "commercial_ops.view",
  "prj.issue",
  "money.collected.view",
  "contract.value.view",
  "task.approve_submit",
  "task.approve_final",
];

/**
 * Quyền của 5 vai trò V6.3 theo bảng quyền spec OGS-166 mục 8 (Anna 19/12). Cùng bảng với file SQL
 * prisma/sql/2026-12-19-ogs166-v63-roles.sql (test v63-grants.test.ts so khớp 2 nơi).
 *  - Mục chung (Công việc, Lịch, Chấm công & OT, Chat, Notification, Gửi góp ý) không cần quyền; Company Hub cần companyHub.view.
 *  - People dùng khu Nhân sự có sẵn (/hr) nên CEO / People có thêm hr.view + hr.manage (không có lương — hr.salary thuộc OGS-168).
 *  - Finance (module) dùng trang /finance có sẵn: Finance có finance.manage, CEO chỉ xem.
 *  - CEO giữ các quyền xem của vai trò CEO cũ cần cho menu V6.3 (Dự án ở thanh dưới, Kho dữ liệu = Data Hub).
 * OGS-186 (Anna 20/12): bỏ Commercial Operations — CEO / Finance không còn commercial_ops.view; Manager / Staff không có finance.*.
 * DB đang chạy: prisma/sql/2026-12-20-ogs186-v63-perm-table.sql (test v63-grants.test.ts so khớp bảng sau cùng).
 */
const V63_BASE_ROLE_GRANTS: Record<"v63_ceo" | "v63_mgr" | "v63_staff" | "v63_fin" | "v63_ppl", PermissionKey[]> = {
  v63_ceo: [
    "ceo.overview",
    "ceo.view",
    "datahub.view",
    "modulemap.view",
    "finance.view",
    "people.view",
    "hr.view",
    "hr.manage",
    "clients.view",
    "clients.view_all",
    "clients.edit",
    "client.create",
    "brand.create",
    "prj.issue",
    "money.collected.view",
    "contract.value.view",
    "task.approve_final",
    "projects.view",
    "work_items.view_all",
    "users.view",
    "roles.view",
    "companyHub.view",
  ],
  v63_mgr: ["clients.view", "clients.edit", "client.create", "brand.create", "contract.value.view", "task.approve_submit", "companyHub.view"],
  v63_staff: ["clients.view", "clients.edit", "contract.value.view", "companyHub.view"],
  v63_fin: [
    "finance.view",
    "finance.manage",
    "clients.view",
    "clients.view_all",
    "prj.issue",
    "money.collected.view",
    "contract.value.view",
    "companyHub.view",
  ],
  v63_ppl: ["people.view", "hr.view", "hr.manage", "companyHub.view"],
};

/** Gộp danh sách khoá, bỏ trùng, giữ thứ tự xuất hiện. */
const unionKeys = (...lists: readonly (readonly PermissionKey[])[]): PermissionKey[] => [...new Set(lists.flat())];

/**
 * OGS-226: + vai gộp Tài chính & Nhân sự = quyền Finance + People (bảng quyền mục 8 của 2 vai đơn cộng lại).
 * OGS-272: bỏ vai Sales & Operation (v63_salesops) — gộp vào Quản lý kinh doanh (V63_MGR_EXTRA_GRANTS).
 */
export const V63_ROLE_GRANTS: Record<"v63_ceo" | "v63_mgr" | "v63_staff" | "v63_fin" | "v63_ppl" | "v63_finppl", PermissionKey[]> = {
  ...V63_BASE_ROLE_GRANTS,
  v63_finppl: unionKeys(V63_BASE_ROLE_GRANTS.v63_fin, V63_BASE_ROLE_GRANTS.v63_ppl),
};

/**
 * OGS-272 (Anna 26/12): bỏ vai Kinh doanh & Vận hành, người giữ chuyển sang Quản lý kinh doanh — vai Quản lý kinh doanh được thêm đúng các
 * quyền Vận hành thương mại (xem + sửa, có mục menu trái). Áp cho MỌI Quản lý kinh doanh.
 * KHÔNG có Gửi OT (ot.submit): Thiên An 26/12 "Quản lý thì không được submit OT" — Gửi OT vẫn chỉ Nhân viên kinh doanh.
 * DB đang chạy: prisma/sql/2026-12-26-ogs272-quyen-quan-ly-kinh-doanh.sql (quay lui: prisma/sql/manual/…-ogs272-1-doi-vai-rollback.sql).
 */
export const V63_MGR_EXTRA_GRANTS: readonly PermissionKey[] = ["commerce.view", "commerce.manage"];

/**
 * OGS-168 (Anna 19/12): quản lý tài khoản đi theo vai trò V6.3 — People = v63_ppl (KHÔNG dùng HR Admin cũ), CEO = v63_ceo.
 *  - People: xem / thêm / sửa / đổi vai trò / khóa / mở khóa tài khoản + hàng chờ phân công lại; KHÔNG có lương.
 *  - CEO ("CEO toàn bộ"): như People + cấp quyền xem lương (users.salary_grant), xem lương (hr.salary) và sửa bảng phân quyền
 *    (roles.manage — để bật / tắt ô xem lương, việc chỉ CEO làm được). users.view, roles.view đã có ở V63_ROLE_GRANTS.
 * Vai trò CEO cũ (key "ceo") cũng giữ các quyền này (DEFAULT_ROLE_GRANTS.ceo). DB đang chạy: prisma/sql/2026-12-19-ogs168-account-status.sql.
 */
export const V63_ACCOUNT_GRANTS: Record<"v63_ceo" | "v63_ppl", PermissionKey[]> = {
  v63_ceo: ["users.create", "users.edit", "users.role", "users.reassign", "users.salary_grant", "hr.salary", "roles.manage"],
  v63_ppl: ["users.view", "users.create", "users.edit", "users.role", "users.reassign"],
};

/**
 * OGS-195: quyền Chấm công & OT của 4 vai V6.3 (Finance không có). DB đang chạy: prisma/sql/2026-12-23-ogs195-ot.sql.
 * Vai trò cũ không được cấp; Admin hệ thống có khoá qua bypass nhưng máy chủ còn kiểm vai V6.3 nên vẫn không gửi / duyệt được.
 */
export const OT_PERMISSION_KEYS: readonly PermissionKey[] = ["ot.submit", "ot.approve", "ot.report", "ot.period.lock"];

export const V63_OT_GRANTS: Record<"v63_ceo" | "v63_mgr" | "v63_staff" | "v63_ppl", PermissionKey[]> = {
  v63_ceo: ["ot.approve", "ot.report"],
  v63_mgr: ["ot.approve"],
  v63_staff: ["ot.submit"],
  v63_ppl: ["ot.approve", "ot.report", "ot.period.lock"],
};

/**
 * OGS-206: CEO quản lý Hệ thống (trần chi phí agent, tỷ giá, xác nhận / hoàn tác Nhập dữ liệu lần đầu) — chỉ vai CEO V6.3.
 * DB đang chạy: prisma/sql/2026-12-23-ogs206-agent-cost-first-import.sql.
 */
export const V63_DATAHUB_CEO_GRANTS: Record<"v63_ceo", PermissionKey[]> = { v63_ceo: ["datahub.ceo.manage"] };

/**
 * OGS-303: CEO Radar (tab Mục tiêu kinh doanh của Tổng quan CEO) — chỉ vai CEO V6.3 (Anna 27/12: Admin cũng không xem).
 * DB đang chạy: prisma/sql/2026-12-27-ogs303-ceo-radar.sql.
 */
export const V63_CEO_RADAR_GRANTS: Record<"v63_ceo", PermissionKey[]> = { v63_ceo: ["ceo.radar"] };

/**
 * OGS-322: Xoá Khách hàng / Nhãn hàng — chỉ vai CEO V6.3 (Anna 27/12: Admin, người phụ trách cũng không). DB đang chạy:
 * prisma/sql/2026-12-27-ogs322-client-delete.sql.
 */
export const V63_CLIENT_DELETE_GRANTS: Record<"v63_ceo", PermissionKey[]> = { v63_ceo: ["client.delete"] };

/**
 * OGS-202: xem Bank Reconciliation + AR & AP Tracker ở /finance — CEO (cũ + V6.3), Finance V6.3, Kế toán. HR cũ và vai khác không có.
 * DB đang chạy: prisma/sql/2026-12-23-ogs202-expense-due-date-recon-perm.sql.
 */
export const FINANCE_RECON_GRANTS: Record<"ceo" | "v63_ceo" | "v63_fin" | "accountant", PermissionKey[]> = {
  ceo: ["finance.recon.view"],
  v63_ceo: ["finance.recon.view"],
  v63_fin: ["finance.recon.view"],
  accountant: ["finance.recon.view"],
};

/**
 * OGS-252 (Anna 24/12): Xoá tài liệu Company Hub — chỉ CEO (vai cũ + V6.3) và People (V6.3; vai gộp Tài chính & Nhân sự có theo
 * People). Admin, HR cũ và vai khác không có. Thêm / Sửa vẫn theo companyHub.manage như cũ.
 * DB đang chạy: prisma/sql/2026-12-24-ogs252-hub-delete-perm.sql.
 */
export const HUB_DELETE_GRANTS: Record<"ceo" | "v63_ceo" | "v63_ppl", PermissionKey[]> = {
  ceo: ["companyHub.delete"],
  v63_ceo: ["companyHub.delete"],
  v63_ppl: ["companyHub.delete"],
};

/**
 * OGS-395: nút "Nhập từ Sheet" + "Xuất Excel (FO)" ở tab Giao dịch NH và tab Đối soát — chỉ CEO (cũ + V6.3) và Finance V6.3 (vai gộp
 * Tài chính & Nhân sự có theo Finance). Kế toán và vai khác không có. DB đang chạy: prisma/sql/2026-12-30-ogs395-finance-bank-sheet-perm.sql.
 */
export const FINANCE_BANK_SHEET_GRANTS: Record<"ceo" | "v63_ceo" | "v63_fin", PermissionKey[]> = {
  ceo: ["finance.bank.sheet"],
  v63_ceo: ["finance.bank.sheet"],
  v63_fin: ["finance.bank.sheet"],
};

const V63_STAFF_DEFAULT_GRANTS: PermissionKey[] = [...V63_ROLE_GRANTS.v63_staff, ...V63_OT_GRANTS.v63_staff];
const V63_FIN_DEFAULT_GRANTS: PermissionKey[] = [...V63_ROLE_GRANTS.v63_fin, ...FINANCE_RECON_GRANTS.v63_fin, ...FINANCE_BANK_SHEET_GRANTS.v63_fin];
const V63_PPL_DEFAULT_GRANTS: PermissionKey[] = [
  ...V63_ROLE_GRANTS.v63_ppl,
  ...V63_ACCOUNT_GRANTS.v63_ppl,
  ...V63_OT_GRANTS.v63_ppl,
  ...HUB_DELETE_GRANTS.v63_ppl,
];

/** Quyền mặc định khi seed cho role thường (admin = bypass, không cần grant). Idempotent, chỉ set khi role chưa có grant nào. */
export const DEFAULT_ROLE_GRANTS: Record<string, PermissionKey[]> = {
  qa: [
    "spaces.create",
    "goals.edit_own",
    "goals.delete_own",
    "goals.view",
    "goals.create",
    "quality.view",
    "activity.view",
    "companyHub.view",
  ],
  dev: [
    "spaces.create",
    "goals.edit_own",
    "goals.delete_own",
    "goals.view",
    "goals.create",
    "quality.view",
    "companyHub.view",
  ],
  sale: [
    "spaces.create",
    "goals.edit_own",
    "goals.view",
    "activity.view",
    "products.view",
    "companyHub.view",
  ],
  hr_admin: ["hr.manage", "companyHub.view"],
  // OGS-87: HR xem tab Phân quyền ở 06 (roles.view, không users.view). OGS-201 (Anna 21/12): bỏ quyền xem Finance (finance.view) — chỉ CEO,
  // Finance / Kế toán, Admin vào /finance. DB đang chạy: prisma/sql/2026-12-21-ogs201-hr-finance-view.sql.
  hr: ["hr.manage", "hr.salary", "companyHub.view", "roles.view"],
  // OGS-87: CEO xem tất cả = MỌI quyền *.view trong catalog (test ở ceo-access.test.ts) + roles.manage (sửa tab Phân quyền ở 06).
  // DB đã có grant → cấp thêm bằng prisma/sql/2026-12-10-ogs87-ceo-hr-perms.sql (seed chỉ cấp cho vai trò chưa có quyền nào).
  ceo: [
    "goals.view",
    "quality.view",
    "activity.view",
    "users.view",
    "roles.view",
    "roles.manage",
    "products.view",
    "notifications.view",
    "ceo.view",
    "finance.view",
    "hr.manage",
    "hr.salary",
    "commerce.view",
    "commerce.manage",
    "datahub.agent.manage",
    "datahub.kpi.manage",
    "datahub.formula.view",
    "companyHub.view",
    "companyHub.manage",
    "companyHub.core.view",
    // OGS-141: xem tất cả việc (chỉ xem). DB đã có grant → cấp bằng prisma/sql/2026-12-11-ogs141-view-all-work.sql.
    "work_items.view_all",
    // OGS-146: Dự án & Công việc + Data Hub + Xem Nhân sự chỉ CEO (+ Admin qua bypass; HR có hr.manage). DB đã có grant → cấp bằng
    // prisma/sql/2026-12-11-ogs146-projects-datahub-view.sql.
    "projects.view",
    "datahub.view",
    "hr.view",
    // OGS-168: quản lý tài khoản + hàng chờ phân công lại + cấp quyền xem lương (chỉ CEO). DB đã có grant → cấp bằng
    // prisma/sql/2026-12-19-ogs168-account-status.sql.
    "users.create",
    "users.edit",
    "users.role",
    "users.reassign",
    "users.salary_grant",
    // OGS-202: Bank Reconciliation + AR & AP Tracker.
    ...FINANCE_RECON_GRANTS.ceo,
    // OGS-395: Nhập từ Sheet / Xuất Excel FO (sheet 05, 06).
    ...FINANCE_BANK_SHEET_GRANTS.ceo,
    // OGS-252: Xoá tài liệu Company Hub.
    ...HUB_DELETE_GRANTS.ceo,
  ],
  accountant: ["finance.view", "finance.manage", "companyHub.view", ...FINANCE_RECON_GRANTS.accountant],
  operation: [
    "spaces.create",
    "goals.edit_own",
    "goals.view",
    "quality.view",
    "activity.view",
    "products.view",
    "commerce.view",
    "commerce.manage",
    "companyHub.view",
  ],
  // OGS-166: 5 vai trò V6.3 (+ OGS-168: quản lý tài khoản cho People / CEO V6.3).
  // OGS-195: + quyền Chấm công & OT (V63_OT_GRANTS).
  // OGS-206: + datahub.ceo.manage (V63_DATAHUB_CEO_GRANTS).
  // OGS-202: + finance.recon.view (FINANCE_RECON_GRANTS) cho CEO / Finance V6.3.
  // OGS-395: + finance.bank.sheet (FINANCE_BANK_SHEET_GRANTS) cho CEO / Finance V6.3.
  // OGS-252: + companyHub.delete (HUB_DELETE_GRANTS) cho CEO / People V6.3.
  // OGS-303: + ceo.radar (V63_CEO_RADAR_GRANTS) cho CEO V6.3.
  // OGS-322: + client.delete (V63_CLIENT_DELETE_GRANTS) cho CEO V6.3.
  v63_ceo: [
    ...V63_ROLE_GRANTS.v63_ceo,
    ...V63_ACCOUNT_GRANTS.v63_ceo,
    ...V63_OT_GRANTS.v63_ceo,
    ...V63_DATAHUB_CEO_GRANTS.v63_ceo,
    ...FINANCE_RECON_GRANTS.v63_ceo,
    ...FINANCE_BANK_SHEET_GRANTS.v63_ceo,
    ...HUB_DELETE_GRANTS.v63_ceo,
    ...V63_CEO_RADAR_GRANTS.v63_ceo,
    ...V63_CLIENT_DELETE_GRANTS.v63_ceo,
  ],
  // OGS-272: + Vận hành thương mại (V63_MGR_EXTRA_GRANTS). Không Gửi OT.
  v63_mgr: [...V63_ROLE_GRANTS.v63_mgr, ...V63_OT_GRANTS.v63_mgr, ...V63_MGR_EXTRA_GRANTS],
  v63_staff: V63_STAFF_DEFAULT_GRANTS,
  v63_fin: V63_FIN_DEFAULT_GRANTS,
  v63_ppl: V63_PPL_DEFAULT_GRANTS,
  // OGS-226: vai gộp = mọi quyền mặc định của Finance + People (gồm quản lý tài khoản, OT của People, đối soát của Finance).
  v63_finppl: unionKeys(V63_FIN_DEFAULT_GRANTS, V63_PPL_DEFAULT_GRANTS),
};
