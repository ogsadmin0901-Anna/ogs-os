// OGS-381 — "khung" trang của 1 space: tiêu đề lớn, mục sáng ở menu trái, breadcrumb, thanh tab. THUẦN (không import gì) — dùng chung
// server (layout space, trang chi tiết việc) + client (khung app, breadcrumb) + test: space-frame-model.test.ts.
// Luật (PO chốt 29/12, không đổi dữ liệu / loại space):
//   - Space Clients (mã CLIENTS_SPACE_KEY — space Khách hàng Studio dùng) → khung "Khách hàng" + thanh tab CRM như cũ.
//   - Space mã FINANCE_SPACE_KEY → khung "Báo cáo & Tài chính", không có thanh tab; link cũ /spaces/<FIN>/… chuyển hướng (finSpaceRedirect).
//   - Space loại CRM khác (Nhân sự, OS, Others… nếu đang mang loại CRM) → khung trung tính: tiêu đề là tên space, không tab CRM, không chữ
//     "Khách hàng".
//   - Space loại khác (Scrum, HR & FIN…) → giữ nguyên.

/** Mã space Clients — mục Khách hàng / Khách hàng Studio mở space này (OGS-238). */
export const CLIENTS_SPACE_KEY = "CRM";

/**
 * Mã space Tài chính (Finance). Trên máy thật space này mang loại CRM (không được đổi dữ liệu) nên khung trang nhận ra theo MÃ, không
 * theo loại — đây là chỗ DUY NHẤT khai mã này (hộp Tạo việc — task-area-model.ts — cũng đọc từ đây). Đổi mã space Tài chính hay thêm space
 * Tài chính mới → sửa hằng này.
 */
export const FINANCE_SPACE_KEY = "FIN";

/**
 * Mã space General (OGS-355, loại SIMPLE — mẫu "Đơn giản"): nơi lưu việc chip General của hộp Tạo việc, mục "General" của menu trái mở
 * space này (OGS-384). Khai 1 chỗ ở đây — task-area-model.ts xuất lại dưới tên GENERAL_SPACE_KEY.
 */
export const GENERAL_SPACE_KEY = "GEN";

/** Tab Công việc của Báo cáo & Tài chính — nơi việc FIN được liệt kê, nút Quay lại / link cũ của space FIN về đây. */
export const FINANCE_TASKS_HREF = "/finance?tab=tasks";

export type SpaceFrame = "clients" | "finance" | "neutral" | "default";

const CRM_TYPE = "CRM";
const norm = (key: string | null | undefined) => (key ?? "").trim().toUpperCase();

export function isFinanceSpaceKey(key: string | null | undefined): boolean {
  return norm(key) === FINANCE_SPACE_KEY;
}

/**
 * Khung của 1 space. Space loại CRM chưa biết mã (dữ liệu thiếu mã — test cũ, khung chỉ đoán theo đường dẫn) vẫn coi là Clients như trước;
 * có mã khác CRM / FIN → trung tính.
 */
export function spaceFrameOf(space: { type?: string | null; key?: string | null } | null | undefined): SpaceFrame {
  if (!space) return "default";
  if (isFinanceSpaceKey(space.key)) return "finance";
  if (space.type !== CRM_TYPE) return "default";
  const key = norm(space.key);
  return key === "" || key === CLIENTS_SPACE_KEY ? "clients" : "neutral";
}

// ---------- Chuyển hướng link cũ của space FIN ----------

/** Trang của space FIN vẫn mở như cũ: chi tiết việc (và trang con), Cài đặt space (thêm vai / thành viên). */
const FIN_KEEP_SECTIONS: ReadonlySet<string> = new Set(["work-items", "settings"]);
/** Trang khách hàng cũ của space FIN → Khách hàng Studio (space Clients). */
const FIN_CUSTOMER_SECTIONS: ReadonlySet<string> = new Set(["customers", "customer-kanban", "pipeline", "campaigns"]);
const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** Trang con của /customers không phải hồ sơ 1 khách (màn tạo, Nhãn hàng, áp mẫu). */
const NOT_A_CUSTOMER: ReadonlySet<string> = new Set(["new", "brands", "apply-template"]);

/**
 * Đích chuyển hướng của 1 trang trong space FIN (null = giữ trang). Trang khách hàng (Khách hàng, hồ sơ khách, Tình trạng KH…) → Khách hàng
 * Studio (/spaces/<Clients>/customers; hồ sơ 1 khách → tab Client 360 của khách đó); chưa biết space Clients → /crm (mục Khách hàng tự
 * chọn). Mọi trang danh sách khác (Việc chưa xếp, Việc, Dự án, Bảng tính, Dòng thời gian, Bảng tổng quan, Tìm kiếm…) → FINANCE_TASKS_HREF.
 * Đường dẫn không thuộc space `spaceId` → null.
 */
export function finSpaceRedirect(pathname: string | null | undefined, spaceId: string, clientsSpaceId: string | null): string | null {
  if (!pathname) return null;
  const segs = pathname.split(/[?#]/, 1)[0].split("/").filter(Boolean);
  if (segs[0] !== "spaces" || segs[1] !== spaceId) return null;
  const section = segs[2];
  if (section && FIN_KEEP_SECTIONS.has(section)) return null;
  if (section && FIN_CUSTOMER_SECTIONS.has(section)) {
    if (!clientsSpaceId) return "/crm";
    const base = `/spaces/${clientsSpaceId}/customers`;
    const customerId = section === "customers" ? segs[3] : undefined;
    return customerId && ID.test(customerId) && !NOT_A_CUSTOMER.has(customerId) ? `${base}?tab=client&customer=${customerId}` : base;
  }
  return FINANCE_TASKS_HREF;
}
