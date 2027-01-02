// Luật THUẦN của menu "+ Tạo nhanh" trên thanh trên (OGS-62): các loại tạo được (Khách / Deal / Task; OGS-413: + Cuộc họp), cách hiện nút (ẩn / mở thẳng
// form / menu), ngữ cảnh đọc từ đường dẫn trang (hồ sơ khách, dự án) để điền sẵn, space chọn sẵn. Quyền tạo do server tính
// (getQuickCreateMenu — src/actions/quick-create.ts); ở đây chỉ quyết định hiển thị. Dùng được ở client, server và test.

export type QuickCreateMenuKind = "customer" | "deal" | "task" | "meeting";

/** Thứ tự trong menu: Khách · Deal · Task · Cuộc họp (OGS-413 — sau Việc). */
export const QUICK_CREATE_MENU_ORDER: readonly QuickCreateMenuKind[] = ["customer", "deal", "task", "meeting"];

export const QUICK_CREATE_MENU_LABEL: Record<QuickCreateMenuKind, string> = {
  customer: "Khách",
  deal: "Deal",
  task: "Task",
  meeting: "Cuộc họp",
};

export interface QuickCreateSpaceRef {
  id: string;
  name: string;
}

/**
 * Ngữ cảnh trang đang mở: hồ sơ khách `/spaces/<s>/customers/<c>`, màn Khách hàng đang chọn 1 khách `/spaces/<s>/customers?customer=<c>`
 * (Client 360 và các tab khác — OGS-447) hoặc dự án `/spaces/<s>/projects/<p>`.
 */
export interface QuickCreatePageContext {
  spaceId: string | null;
  customerId: string | null;
  projectId: string | null;
}

/** Quyền + dữ liệu điền sẵn do server tính cho người xem (và trang đang mở). */
export interface QuickCreateMenu {
  /** Loại người xem tạo được (đã theo thứ tự menu). */
  kinds: QuickCreateMenuKind[];
  /**
   * Space CRM người xem được tạo khách ("customer.create"). OGS-367: cờ createStudio.client bật → chỉ CEO / Manager (canCreateClient — như
   * nút Tạo khách hàng của màn Khách hàng), mở drawer Create Studio. OGS-383: chỉ còn space Clients (0 hoặc 1 phần tử) — không chọn space.
   */
  customerSpaces: QuickCreateSpaceRef[];
  /** OGS-367: cờ createStudio.client — "Khách" mở drawer Tạo khách hàng (ClientCreateStudio) thay form cũ CreateCustomerModal. */
  customerStudio: boolean;
  /** Space CRM người xem được tạo deal ("issue.create" + space có loại Deal). */
  dealSpaces: QuickCreateSpaceRef[];
  /** Đang ở hồ sơ khách (xem được) → điền sẵn khách cho Deal / Task. */
  customer: {
    id: string;
    name: string;
    /** Mã CUS (OGS-447 — ô Khách hàng của Thêm thương vụ điền sẵn). */
    code?: string | null;
    spaceId: string;
    /** Tạo được deal cho khách này (quyền tạo deal ở space của khách). */
    canDeal: boolean;
    /** Tạo được task gắn khách này (sửa được khách — như nút "Tạo task" ở tab Dự án & Việc). */
    canTask: boolean;
  } | null;
  /** Đang ở trang dự án (xem được + tạo được việc ở space của dự án) → điền sẵn dự án cho Task. */
  project: { id: string; name: string; spaceId: string } | null;
}

export const EMPTY_QUICK_CREATE_MENU: QuickCreateMenu = { kinds: [], customerSpaces: [], customerStudio: false, dealSpaces: [], customer: null, project: null };

const SEGMENT = "([^/?#]+)";
const CUSTOMER_PATH = new RegExp(`^/spaces/${SEGMENT}/customers/${SEGMENT}(?:[/?#]|$)`);
const PROJECT_PATH = new RegExp(`^/spaces/${SEGMENT}/projects/${SEGMENT}(?:[/?#]|$)`);
const SPACE_PATH = new RegExp(`^/spaces/${SEGMENT}(?:[/?#]|$)`);
/** Màn Khách hàng V6.3 (4 tab, khách đang chọn ở ?customer=) — đường dẫn gốc, chưa có id khách. */
const CLIENTS_PATH = new RegExp(`^/spaces/${SEGMENT}/customers/?$`);
/** Như parseClientParam (clients-screen-model.ts): id dạng chữ số / gạch, tối đa 40 ký tự. */
const CLIENT_PARAM = /^[A-Za-z0-9_-]{1,40}$/;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Đọc ngữ cảnh từ đường dẫn (+ `customer` trên URL — `search` = giá trị ?customer= của trang). Ngoài space → mọi trường null.
 * OGS-447: màn Khách hàng (`/spaces/<s>/customers`) đang chọn 1 khách (?customer=<id>, vd Client 360) → như đứng ở hồ sơ khách đó.
 */
export function quickCreateContextFromPath(pathname: string | null | undefined, customerParam?: string | null): QuickCreatePageContext {
  const path = pathname ?? "";
  const customer = CUSTOMER_PATH.exec(path);
  if (customer) return { spaceId: decode(customer[1]), customerId: decode(customer[2]), projectId: null };
  const clients = CLIENTS_PATH.exec(path);
  if (clients && customerParam && CLIENT_PARAM.test(customerParam)) return { spaceId: decode(clients[1]), customerId: customerParam, projectId: null };
  const project = PROJECT_PATH.exec(path);
  if (project) return { spaceId: decode(project[1]), customerId: null, projectId: decode(project[2]) };
  const space = SPACE_PATH.exec(path);
  return { spaceId: space ? decode(space[1]) : null, customerId: null, projectId: null };
}

/** Khoá ngữ cảnh cần hỏi lại server (chỉ hồ sơ khách / dự án mới đổi menu); trang khác → "". */
export function quickCreateContextKey(ctx: QuickCreatePageContext): string {
  if (ctx.customerId) return `customer:${ctx.spaceId}:${ctx.customerId}`;
  if (ctx.projectId) return `project:${ctx.spaceId}:${ctx.projectId}`;
  return "";
}

/**
 * Loại tạo được, theo thứ tự menu. Deal: đang ở hồ sơ khách → theo quyền tạo deal cho khách đó (spec mục 9 — không có quyền thì
 * menu không có Deal); trang khác → có ít nhất 1 space CRM tạo được deal.
 */
export function quickCreateKinds(input: {
  customerSpaces: number;
  dealSpaces: number;
  canTask: boolean;
  customer: { canDeal: boolean } | null;
  /** OGS-413: có ít nhất 1 Không gian tạo được cuộc họp (gồm "Khác"). Bỏ trống = không. */
  canMeeting?: boolean;
}): QuickCreateMenuKind[] {
  const allowed: Record<QuickCreateMenuKind, boolean> = {
    customer: input.customerSpaces > 0,
    deal: input.customer ? input.customer.canDeal : input.dealSpaces > 0,
    task: input.canTask,
    meeting: input.canMeeting === true,
  };
  return QUICK_CREATE_MENU_ORDER.filter((k) => allowed[k]);
}

/** Không tạo được gì → ẩn nút; 1 loại → bấm mở thẳng form; từ 2 loại → menu. */
export function quickCreateMenuMode(kinds: readonly QuickCreateMenuKind[]): "hidden" | "direct" | "menu" {
  if (kinds.length === 0) return "hidden";
  return kinds.length === 1 ? "direct" : "menu";
}

/** Space chọn sẵn: space đang mở (nếu nằm trong danh sách), chỉ có 1 space thì chọn luôn, còn lại để người dùng chọn (null). */
export function preferredSpaceId(spaces: readonly { id: string }[], currentSpaceId: string | null): string | null {
  if (currentSpaceId && spaces.some((s) => s.id === currentSpaceId)) return currentSpaceId;
  return spaces.length === 1 ? spaces[0].id : null;
}
