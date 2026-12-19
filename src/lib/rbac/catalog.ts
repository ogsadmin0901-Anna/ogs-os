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
  { key: "chat.manage", module: "chat", label: "Quản lý Chat: xoá kênh / tin nhắn của người khác, thêm / gỡ thành viên mọi kênh" },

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

  // Nhân sự (OGS-13). OGS-146 (Anna chốt 11/12): vào khu 06 Nhân sự & Phân quyền (danh sách NV, sơ đồ tổ chức, hồ sơ người khác) cần
  // "hr.view" hoặc "hr.manage"; không có → ẩn mục 06, máy chủ chặn. Hồ sơ của chính mình (/profile) ai cũng xem. Bot không bị chặn.
  {
    key: "hr.view",
    module: "hr",
    label: "Xem Nhân sự & Phân quyền: thấy mục Nhân sự & Phân quyền, xem danh sách nhân viên, sơ đồ tổ chức, hồ sơ người khác",
  },
  {
    key: "hr.manage",
    module: "hr",
    label: "Quản lý nhân sự: thêm / sửa hồ sơ NV, xem thông tin cá nhân & hợp đồng, NV nghỉ việc, xuất Excel, danh mục",
  },
  // Lương (OGS-68) — KHÔNG đi theo luật "Admin có mọi quyền": chỉ ai được gán role có quyền này (mặc định "HR", "CEO").
  {
    key: "hr.salary",
    module: "hr",
    label: "Xem / sửa lương, phụ cấp, thuế & bảo hiểm của NV, xuất Excel kèm lương (Admin không tự có — phải gán role)",
  },

  // Tổng quan CEO (OGS-36) — admin hệ thống luôn có (bypass); người khác gán qua Vai trò. Số chỉ đếm dữ liệu người xem được xem.
  { key: "ceo.view", module: "ceo", label: "Xem Tổng quan CEO (thấy menu, mở trang, danh sách chung, Xuất CSV)" },

  // Finance (OGS-69) — hợp đồng, hóa đơn, khoản chi, giao dịch NH, nhà cung cấp, công nợ. Admin hệ thống có qua bypass.
  // Không mở cho API / MCP của agent, không vào tìm kiếm toàn cục.
  { key: "finance.view", module: "finance", label: "Xem Finance: thấy mục 05, mở /finance, xem số tiền, công nợ, chi tiết" },
  {
    key: "finance.manage",
    module: "finance",
    label: "Quản lý Finance: tạo / sửa / xoá hợp đồng, hóa đơn, chặng thu, khoản chi, giao dịch NH, nhà cung cấp; chốt / mở kỳ (có luôn quyền Xem)",
  },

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
  // Company Hub (OGS-34) — tài liệu nội bộ (chỉ lưu link). Lọc theo mức chia sẻ ở máy chủ (src/lib/sharing-level.ts).
  // Mặc định: Xem = mọi vai trò nội bộ; Quản lý + Nội bộ cốt lõi = CEO (Admin có qua bypass). Tài khoản hệ thống (bot / duyệt app) không vào.
  { key: "companyHub.view", module: "companyHub", label: "Xem Company Hub: thấy mục 08, xem tài liệu Nội bộ và Có thể chia sẻ" },
  {
    key: "companyHub.manage",
    module: "companyHub",
    label: "Quản lý Company Hub: thêm / sửa / xoá tài liệu, mẫu, bài đào tạo, bản tin; duyệt Market Update (có luôn quyền Xem)",
  },
  {
    key: "companyHub.core.view",
    module: "companyHub",
    label: "Xem tài liệu Nội bộ cốt lõi của Company Hub: thấy, tạo và sửa bản ghi Nội bộ cốt lõi",
  },
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];

/**
 * Quyền CHỈ có khi role được gán thật sự mang quyền đó — Admin (enum ADMIN / role isAdmin) KHÔNG tự có, tài khoản hệ thống (bot)
 * không bao giờ có (OGS-68: lương chỉ HR / CEO, không mở cho API / MCP). Kiểm ở can() (src/lib/rbac/can.ts).
 */
export const EXPLICIT_ONLY_PERMISSIONS: ReadonlySet<PermissionKey> = new Set<PermissionKey>(["hr.salary"]);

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
  { key: "hr", label: "Nhân sự" },
  { key: "ceo", label: "Tổng quan CEO" },
  { key: "finance", label: "Tài chính" },
  { key: "commerce", label: "Commerce Operations" },
  { key: "datahub", label: "Data Hub" },
  { key: "companyHub", label: "Company Hub" },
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
  // OGS-174: Manager của bảng quyền V6.3 — thấy việc / khách của team mình (phòng ban chính + phòng con). Không tự gán cho ai (gán tay
  // ở Tài khoản & quyền). DB đang chạy: prisma/sql/2026-12-19-ogs174-customer-team.sql.
  { key: "commercial_manager", name: "Commercial Manager", description: "Quản lý thương mại: xem việc và khách của team mình", isAdmin: false, sortOrder: 9 },
];

/** Map enum UserRole hiện tại → key system role (backfill UserRoleAssignment). */
export const ENUM_ROLE_TO_KEY: Record<"ADMIN" | "QA" | "DEV" | "SALE" | "OPERATION", string> = {
  ADMIN: "admin",
  QA: "qa",
  DEV: "dev",
  SALE: "sale",
  OPERATION: "operation",
};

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
  // OGS-87: HR xem được 05 Finance (chỉ xem — không finance.manage) + xem tab Phân quyền ở 06 (roles.view, không users.view).
  hr: ["hr.manage", "hr.salary", "companyHub.view", "finance.view", "roles.view"],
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
  ],
  accountant: ["finance.view", "finance.manage", "companyHub.view"],
  // OGS-174: như Business Development (sale). DB đang chạy: prisma/sql/2026-12-19-ogs174-customer-team.sql.
  commercial_manager: ["spaces.create", "goals.edit_own", "goals.view", "activity.view", "products.view", "companyHub.view"],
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
};
