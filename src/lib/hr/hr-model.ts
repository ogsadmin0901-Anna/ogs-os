// Nhân sự (OGS-13) — logic thuần dùng chung server + client (không import db). Test: hr-model.test.ts.
// Quy tắc nghiệp vụ: spec OGS-13 mục 5–9 (trạng thái, vòng lặp quản lý / phòng ban, owner kênh × ngành, lọc dữ liệu nhạy cảm).

export const EMPLOYEE_STATUSES = ["PROBATION", "ACTIVE", "RESIGNED"] as const;
export type EmployeeStatusValue = (typeof EMPLOYEE_STATUSES)[number];
export const EMPLOYEE_STATUS_LABEL: Record<EmployeeStatusValue, string> = {
  PROBATION: "Thử việc",
  ACTIVE: "Đang làm",
  RESIGNED: "Nghỉ việc",
};

export const CONTRACT_TYPES = ["PROBATION", "OFFICIAL", "SEASONAL", "INTERN", "COLLABORATOR"] as const;
export type ContractTypeValue = (typeof CONTRACT_TYPES)[number];
export const CONTRACT_TYPE_LABEL: Record<ContractTypeValue, string> = {
  PROBATION: "Thử việc",
  OFFICIAL: "Chính thức",
  SEASONAL: "Thời vụ",
  INTERN: "Thực tập",
  COLLABORATOR: "Cộng tác viên",
};

export const GENDERS = ["MALE", "FEMALE", "OTHER"] as const;
export type GenderValue = (typeof GENDERS)[number];
export const GENDER_LABEL: Record<GenderValue, string> = { MALE: "Nam", FEMALE: "Nữ", OTHER: "Khác" };

export const ASSIGNMENT_ROLES = ["OWNER", "SUPPORT"] as const;
export type AssignmentRoleValue = (typeof ASSIGNMENT_ROLES)[number];
export const ASSIGNMENT_ROLE_LABEL: Record<AssignmentRoleValue, string> = { OWNER: "Owner", SUPPORT: "Support" };

export const CATALOG_KINDS = ["department", "jobTitle", "level", "employeeType", "industry", "channel", "scope"] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const CATALOG_LABEL: Record<CatalogKind, string> = {
  department: "Phòng ban",
  jobTitle: "Chức danh",
  level: "Cấp bậc",
  employeeType: "Loại nhân sự",
  industry: "Ngành hàng",
  channel: "Kênh",
  scope: "Scope",
};
/** Danh mục hiện ở trang Danh mục Nhân sự — Scope ẩn (OGS-94), dữ liệu vẫn giữ. */
export const VISIBLE_CATALOG_KINDS: readonly CatalogKind[] = CATALOG_KINDS.filter((k) => k !== "scope");
export const isCatalogKind = (value: unknown): value is CatalogKind =>
  typeof value === "string" && (CATALOG_KINDS as readonly string[]).includes(value);

/** Nạp sẵn (spec mục 6). */
export const SEED_INDUSTRIES = ["FMCG", "Beauty", "Remaining"] as const;
export const SEED_CHANNELS = ["Shopee", "Tiktok", "FB", "Website", "Zalo"] as const;

// Danh mục chuẩn OGS-89 (CEO chốt 10/12) — tên giữ tiếng Anh ở cả VI / EN. Nạp 1 lần, chỉ thêm giá trị còn thiếu (src/lib/hr/seed.ts).
export const SEED_DEPARTMENTS = [
  "BOD",
  "FIN",
  "HR & Admin",
  "Business Development",
  "Commercial Operation",
  "Growth Solution",
  "Global Commerce",
] as const;
/** Cấp bậc theo thứ tự (thứ hạng 1 = C-level đứng đầu). */
export const SEED_LEVELS = ["C-level", "Head", "Manager", "Lead", "Senior", "Executive", "Junior", "Intern"] as const;
/** Chức danh theo phòng (khoá = tên phòng trong SEED_DEPARTMENTS). */
export const SEED_JOB_TITLES: Record<(typeof SEED_DEPARTMENTS)[number], readonly string[]> = {
  BOD: ["CEO", "Founder"],
  FIN: ["Finance Manager", "Accountant"],
  "HR & Admin": ["HR Manager", "HR & Admin Executive"],
  "Business Development": ["Business Development Manager", "Business Development Executive"],
  "Commercial Operation": [
    "Head of Commercial",
    "Senior Commercial Manager",
    "Commercial Manager",
    "Account Manager",
    "E-commerce Executive",
    "Livestream Executive",
    "Affiliate/KOL Executive",
  ],
  "Growth Solution": ["Performance Media Executive", "Content/Creative Executive", "Data Analyst"],
  "Global Commerce": ["Cross-border Manager", "Cross-border Executive"],
};
export const SEED_EMPLOYEE_TYPES = ["Full time", "Founder", "Freelancer", "Internship"] as const;

/**
 * Giá trị nạp sẵn còn thiếu: so tên không phân biệt hoa thường / khoảng trắng thừa (catalogNameKey). Giữ thứ tự của `wanted`,
 * kèm vị trí gốc (làm thứ tự hiển thị). Trùng trong chính `wanted` chỉ lấy 1 lần.
 */
export function missingSeedNames(
  existingNames: readonly string[],
  wanted: readonly string[],
): { name: string; index: number }[] {
  const have = new Set(existingNames.map(catalogNameKey));
  const out: { name: string; index: number }[] = [];
  wanted.forEach((name, index) => {
    const key = catalogNameKey(name);
    if (have.has(key)) return;
    have.add(key);
    out.push({ name, index });
  });
  return out;
}

/** Id của mục theo tên (không phân biệt hoa thường); trùng tên thì ưu tiên mục đang dùng, rồi mục đứng trước. */
export function idByNameKey<T extends { id: string; name: string; isActive?: boolean }>(rows: readonly T[]): Map<string, string> {
  const out = new Map<string, string>();
  const active = new Set<string>();
  for (const r of rows) {
    const key = catalogNameKey(r.name);
    const isActive = r.isActive !== false;
    if (!out.has(key) || (isActive && !active.has(key))) {
      out.set(key, r.id);
      if (isActive) active.add(key);
    }
  }
  return out;
}

// ---------- Ô Chức danh ở Bước 2 (OGS-89) ----------

export interface JobTitlePickItem {
  id: string;
  isActive: boolean;
  departmentId: string | null;
}

/**
 * Chức danh hiện trong ô chọn. Mục đã ngừng chỉ hiện khi hồ sơ đang giữ (`keepId`). Đã chọn phòng (và chưa bấm "Xem tất cả")
 * → chỉ chức danh của phòng đó + chức danh đang chọn (để ô vẫn hiện đúng giá trị). Chưa chọn phòng / "Xem tất cả" → mọi chức danh
 * (chức danh chưa gắn phòng chỉ hiện ở đây). `hiddenCount` = số chức danh bị ẩn do lọc theo phòng.
 */
export function jobTitleChoices<T extends JobTitlePickItem>(
  titles: readonly T[],
  options: { departmentId: string | null; showAll: boolean; keepId: string | null; selectedId: string | null },
): { items: T[]; filtered: boolean; hiddenCount: number } {
  const visible = titles.filter((t) => t.isActive || (!!options.keepId && t.id === options.keepId));
  if (!options.departmentId || options.showAll) return { items: visible, filtered: false, hiddenCount: 0 };
  const items = visible.filter((t) => t.departmentId === options.departmentId || (!!options.selectedId && t.id === options.selectedId));
  return { items, filtered: true, hiddenCount: visible.length - items.length };
}

// ---------- Câu báo lỗi (dùng chung server + giao diện) ----------

export const HR_MSG = {
  managerCycle: "Không thể chọn cấp dưới làm quản lý",
  managerSelf: "Không thể chọn chính nhân viên này làm quản lý",
  managerResigned: "Nhân viên đã nghỉ việc không được chọn làm quản lý",
  secondaryIsPrimary: "Báo cáo phụ không được trùng quản lý trực tiếp",
  departmentCycle: "Không thể chọn phòng con làm phòng cha",
  codeRequired: "Nhập mã nhân viên",
  codeTaken: "Mã nhân viên đã tồn tại",
  emailRequired: "Nhập email công việc",
  emailInvalid: "Email công việc không hợp lệ",
  emailTaken: "Email công việc đã tồn tại",
  fullNameRequired: "Nhập họ tên",
  itemInUse: "Đang được dùng — chỉ ngừng sử dụng",
  nameTaken: "Tên này đã có trong danh mục",
  inactiveItem: "Mục đã ngừng sử dụng, chọn mục khác",
  resignedAssignment: "Nhân viên đã nghỉ việc không được gán owner / support mới",
  employeeNotFound: "Không tìm thấy nhân viên hoặc bạn không có quyền xem",
  forbidden: "Bạn không có quyền quản lý nhân sự",
  headResigned: "Nhân viên đã nghỉ việc không được chọn làm trưởng phòng",
  headNotFound: "Trưởng phòng không tồn tại",
} as const;

// ---------- Chuẩn hoá ----------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email so trùng / lưu: bỏ khoảng trắng 2 đầu, chữ thường. */
export function normalizeEmail(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  return value.length <= 255 && EMAIL_RE.test(value);
}

/** Mã NV: bỏ khoảng trắng 2 đầu (so trùng không phân biệt hoa thường). */
export function normalizeCode(value: string | null | undefined): string {
  return (value ?? "").trim();
}

/** Tên mục danh mục để so trùng: gộp khoảng trắng, chữ thường. */
export function catalogNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" có thật (năm 1900–2100) → Date UTC-midnight cho cột @db.Date; còn lại null. */
export function parseYmd(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = YMD_RE.exec(value);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/** Date (@db.Date) → "YYYY-MM-DD" (rỗng khi null). */
export function toYmd(date: Date | null | undefined): string {
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}

/** Date (@db.Date) → "dd/mm/yyyy" ("—" khi null). */
export function formatDay(date: Date | null | undefined): string {
  if (!date) return "—";
  const ymd = toYmd(date);
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
}

// ---------- Cây (quản lý, phòng ban) ----------

/**
 * Đặt `nodeId` dưới `newParentId` có tạo vòng lặp không (A quản lý B, B quản lý A — gián tiếp cũng tính). `parentOf` = cha hiện
 * tại của mọi nút. Tự chọn chính mình cũng là vòng lặp.
 */
export function wouldCreateCycle(
  nodeId: string,
  newParentId: string | null | undefined,
  parentOf: ReadonlyMap<string, string | null>,
): boolean {
  const seen = new Set<string>();
  let current = newParentId ?? null;
  while (current) {
    if (current === nodeId) return true;
    if (seen.has(current)) return false; // dữ liệu cũ đã có vòng (không qua nodeId) — không phải lỗi của lần chọn này
    seen.add(current);
    current = parentOf.get(current) ?? null;
  }
  return false;
}

/** Id các nút gốc + mọi nút con cháu (lọc theo phòng cha gồm cả phòng con). */
export function withDescendants(rootIds: readonly string[], parentOf: ReadonlyMap<string, string | null>): Set<string> {
  const childrenOf = new Map<string, string[]>();
  for (const [id, parent] of parentOf) {
    if (!parent) continue;
    const list = childrenOf.get(parent) ?? [];
    list.push(id);
    childrenOf.set(parent, list);
  }
  const result = new Set<string>();
  const stack = [...rootIds];
  while (stack.length) {
    const id = stack.pop()!;
    if (result.has(id)) continue;
    result.add(id);
    stack.push(...(childrenOf.get(id) ?? []));
  }
  return result;
}

export interface TreeNode {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
}

/** Sắp cây theo thứ tự hiển thị (cha trước, con thụt vào) + độ sâu — cho bảng / ô chọn phòng ban. */
export function flattenTree<T extends TreeNode>(nodes: readonly T[]): (T & { depth: number })[] {
  const ids = new Set(nodes.map((n) => n.id));
  const byParent = new Map<string | null, T[]>();
  for (const node of nodes) {
    const key = node.parentId && ids.has(node.parentId) ? node.parentId : null;
    const list = byParent.get(key) ?? [];
    list.push(node);
    byParent.set(key, list);
  }
  const order = (a: T, b: T) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi");
  const out: (T & { depth: number })[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const node of [...(byParent.get(parent) ?? [])].sort(order)) {
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push({ ...node, depth });
      walk(node.id, depth + 1);
    }
  };
  walk(null, 0);
  // Nút nằm trong vòng lặp cũ (không tới được từ gốc) — vẫn hiện, ở cấp gốc.
  for (const node of nodes) if (!seen.has(node.id)) out.push({ ...node, depth: 0 });
  return out;
}

// ---------- Hợp đồng ----------

/** "Loại hợp đồng" của NV = hợp đồng có ngày bắt đầu mới nhất (cùng ngày: tạo sau thắng). */
export function latestContract<T extends { startDate: Date; createdAt: Date }>(contracts: readonly T[]): T | null {
  let best: T | null = null;
  for (const c of contracts) {
    if (
      !best ||
      c.startDate.getTime() > best.startDate.getTime() ||
      (c.startDate.getTime() === best.startDate.getTime() && c.createdAt.getTime() > best.createdAt.getTime())
    ) {
      best = c;
    }
  }
  return best;
}

// ---------- Quyền xem ----------

export interface HrViewer {
  userId: string;
  /** Có quyền hr.manage (HR Admin / admin hệ thống). */
  canManage: boolean;
}

/** Xem hồ sơ: NV nghỉ việc chỉ hr.manage (và chính chủ) xem được. */
export function canViewEmployee(viewer: HrViewer, employee: { status: string; userId: string | null }): boolean {
  return viewer.canManage || employee.status !== "RESIGNED" || employee.userId === viewer.userId;
}

/** Tab Cá nhân / Hợp đồng & tài liệu / Lịch sử: hr.manage và chính chủ. */
export function canViewSensitive(viewer: HrViewer, employee: { userId: string | null }): boolean {
  return viewer.canManage || (!!employee.userId && employee.userId === viewer.userId);
}

/**
 * Hàm DÙNG CHUNG lọc trường nhạy cảm trước khi trả về client (spec mục 8): không có quyền → bỏ hẳn personal / contracts / history
 * khỏi object (không chỉ ẩn trên giao diện). Server gọi ở mọi chỗ trả hồ sơ.
 */
export function filterSensitive<T extends { personal?: unknown; contracts?: unknown; history?: unknown }>(
  detail: T,
  allowed: boolean,
): T | Omit<T, "personal" | "contracts" | "history"> {
  if (allowed) return detail;
  const { personal: _p, contracts: _c, history: _h, ...rest } = detail;
  void _p;
  void _c;
  void _h;
  return rest;
}

// ---------- Lịch sử thay đổi ----------

export interface HistoryEntry {
  field: string;
  oldValue: string | null;
  newValue: string | null;
  isSensitive: boolean;
}

export type Snapshot = Record<string, string | null>;

/**
 * So 2 ảnh chụp (giá trị đã đổi sang chữ hiển thị) → 1 dòng lịch sử / trường đổi giá trị. `labels` = tên trường hiển thị
 * (khoá không có nhãn thì dùng khoá). `sensitive` = khoá thuộc dữ liệu nhạy cảm. Chuỗi rỗng coi như trống (null).
 */
export function diffSnapshots(
  before: Snapshot,
  after: Snapshot,
  labels: Readonly<Record<string, string>>,
  sensitive: ReadonlySet<string> = new Set(),
): HistoryEntry[] {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const clean = (v: string | null | undefined) => (v == null || v.trim() === "" ? null : v);
  const out: HistoryEntry[] = [];
  for (const key of keys) {
    const oldValue = clean(before[key]);
    const newValue = clean(after[key]);
    if (oldValue === newValue) continue;
    out.push({ field: labels[key] ?? key, oldValue, newValue, isSensitive: sensitive.has(key) });
  }
  return out;
}

export const EMPLOYEE_FIELD_LABEL: Record<string, string> = {
  code: "Mã NV",
  fullName: "Họ tên",
  workEmail: "Email công việc",
  status: "Trạng thái",
  startDate: "Ngày vào làm",
  department: "Phòng ban",
  secondaryDepartments: "Phòng kiêm nhiệm",
  headOf: "Trưởng phòng",
  jobTitle: "Chức danh",
  level: "Cấp bậc",
  employeeType: "Loại nhân sự",
  manager: "Quản lý trực tiếp",
  secondaryManagers: "Báo cáo phụ",
  account: "Tài khoản đăng nhập",
};

/** Dòng lịch sử KHÔNG hiện ở tab Lịch sử (OGS-95: bỏ chữ "Trưởng phòng" trên giao diện) — dữ liệu vẫn ghi / giữ trong DB. */
export const HIDDEN_HISTORY_FIELDS: readonly string[] = [EMPLOYEE_FIELD_LABEL.headOf];

export const PERSONAL_FIELDS = [
  "birthDate",
  "gender",
  "idNumber",
  "idIssuedDate",
  "idIssuedPlace",
  "address",
  "personalPhone",
  "personalEmail",
  "emergencyName",
  "emergencyRelation",
  "emergencyPhone",
  "bankName",
  "bankAccount",
  "bankHolder",
] as const;
export type PersonalField = (typeof PERSONAL_FIELDS)[number];

export const PERSONAL_FIELD_LABEL: Record<PersonalField, string> = {
  birthDate: "Ngày sinh",
  gender: "Giới tính",
  idNumber: "Số CCCD",
  idIssuedDate: "Ngày cấp CCCD",
  idIssuedPlace: "Nơi cấp CCCD",
  address: "Địa chỉ",
  personalPhone: "SĐT cá nhân",
  personalEmail: "Email cá nhân",
  emergencyName: "Liên hệ khẩn cấp — tên",
  emergencyRelation: "Liên hệ khẩn cấp — quan hệ",
  emergencyPhone: "Liên hệ khẩn cấp — SĐT",
  bankName: "Ngân hàng",
  bankAccount: "Số tài khoản",
  bankHolder: "Chủ tài khoản",
};
export const PERSONAL_DATE_FIELDS: ReadonlySet<PersonalField> = new Set(["birthDate", "idIssuedDate"]);

/** Chữ hiển thị của 1 cặp phân công (giá trị lịch sử) — chỉ vai trò, Scope không còn hiện (OGS-94). */
export function assignmentText(role: AssignmentRoleValue): string {
  return ASSIGNMENT_ROLE_LABEL[role];
}

/** Chữ hiển thị của 1 hợp đồng (giá trị lịch sử). */
export function contractText(c: {
  type: ContractTypeValue;
  number?: string | null;
  startDate: Date;
  endDate?: Date | null;
  note?: string | null;
  fileName?: string | null;
}): string {
  const parts = [CONTRACT_TYPE_LABEL[c.type]];
  if (c.number) parts.push(`số ${c.number}`);
  parts.push(`${formatDay(c.startDate)} → ${c.endDate ? formatDay(c.endDate) : "không thời hạn"}`);
  if (c.note) parts.push(`ghi chú: ${c.note}`);
  if (c.fileName) parts.push(`file: ${c.fileName}`);
  return parts.join(", ");
}

// ---------- Phân công kênh × ngành ----------

// OGS-94: form Bước 3 nhập theo DÒNG (1 kênh + nhiều ngành + 1 vai trò); DB vẫn lưu theo CẶP kênh × ngành (bảng
// HrChannelAssignment, cột scope giữ nguyên nhưng không còn hiện / kiểm). Mở hồ sơ → gộp cặp cùng kênh + vai trò thành 1 dòng;
// lưu → tách dòng thành cặp. Luật "mỗi cặp 1 owner" kiểm theo từng cặp.
// OGS-140: ngành không bắt buộc — dòng không chọn ngành = phụ trách CẢ KÊNH ("Tất cả ngành"), lưu 1 bản ghi industryId = null.
// Mỗi kênh tối đa 1 phụ trách chính cả kênh (người phụ trách theo ngành cụ thể vẫn có cùng lúc). Dòng chưa chọn kênh: bỏ qua.

/** Khoá 1 ô kênh × ngành; `industryId` null = cả kênh. */
export const cellKey = (channelId: string, industryId: string | null) => `${channelId}:${industryId ?? "*"}`;

/** 1 cặp kênh × ngành (= 1 bản ghi phân công); `industryId` null = cả kênh (Tất cả ngành). */
export interface AssignmentInput {
  channelId: string;
  industryId: string | null;
  role: AssignmentRoleValue;
}

/** 1 dòng trên form Bước 3. `industryIds` rỗng = cả kênh; `channelId` rỗng = dòng chưa chọn kênh (bỏ qua khi lưu). */
export interface AssignmentRowInput {
  channelId: string;
  industryIds: string[];
  role: AssignmentRoleValue;
}

/**
 * Gộp các cặp cùng kênh + vai trò thành 1 dòng (giữ thứ tự xuất hiện đầu tiên; ngành trùng trong 1 dòng chỉ lấy 1 lần).
 * Bản ghi cả kênh (industryId null) luôn thành dòng riêng không ngành — không gộp với dòng có ngành cùng kênh + vai trò.
 */
export function groupAssignmentRows(cells: readonly AssignmentInput[]): AssignmentRowInput[] {
  const rows: AssignmentRowInput[] = [];
  const byKey = new Map<string, AssignmentRowInput>();
  for (const c of cells) {
    const key = `${c.channelId}:${c.role}:${c.industryId === null ? "all" : "some"}`;
    let row = byKey.get(key);
    if (!row) {
      row = { channelId: c.channelId, industryIds: [], role: c.role };
      byKey.set(key, row);
      rows.push(row);
    }
    if (c.industryId !== null && !row.industryIds.includes(c.industryId)) row.industryIds.push(c.industryId);
  }
  return rows;
}

/** Dòng đã chọn kênh (dòng chưa chọn kênh bị bỏ qua khi lưu / kiểm). */
const hasChannel = (row: AssignmentRowInput) => row.channelId.trim() !== "";

/**
 * Tách dòng thành từng cặp kênh × ngành (giữ thứ tự dòng rồi thứ tự ngành). Dòng không ngành → 1 cặp cả kênh (industryId null);
 * dòng chưa chọn kênh → bỏ. Không bỏ trùng — kiểm trùng bằng assignmentRowIssues.
 */
export function splitAssignmentRows(rows: readonly AssignmentRowInput[]): AssignmentInput[] {
  return rows
    .filter(hasChannel)
    .flatMap((r): AssignmentInput[] =>
      r.industryIds.length === 0
        ? [{ channelId: r.channelId, industryId: null, role: r.role }]
        : r.industryIds.map((industryId) => ({ channelId: r.channelId, industryId, role: r.role })),
    );
}

export function ownerTakenMessage(channel: string, industry: string, ownerName: string): string {
  return `${industry} trên ${channel} đã có owner: ${ownerName}`;
}

export function duplicateCellMessage(channel: string, industry: string): string {
  return `Ngành ${industry} trên kênh ${channel} đã có ở dòng khác`;
}

/** Kênh đã có phụ trách chính CẢ KÊNH là người khác (OGS-140). */
export function channelOwnerTakenMessage(_channel: string, ownerName: string): string {
  return `Kênh này đã có phụ trách chính cả kênh: ${ownerName}`;
}

/** 2 dòng cùng kênh đều không chọn ngành (cả kênh) trong 1 hồ sơ (OGS-140). */
export function duplicateChannelWideMessage(channel: string): string {
  return `Kênh ${channel} đã có dòng tất cả ngành ở dòng khác`;
}

/** Tên hiển thị của bản ghi cả kênh ở lịch sử / câu lỗi server (OGS-140). */
export const ALL_INDUSTRIES_LABEL = "Tất cả ngành";

export interface AssignmentIssueMessages {
  duplicateCell: (channel: string, industry: string) => string;
  ownerTaken: (channel: string, industry: string, ownerName: string) => string;
  duplicateChannelWide: (channel: string) => string;
  channelOwnerTaken: (channel: string, ownerName: string) => string;
}

const VI_ASSIGNMENT_ISSUE_MESSAGES: AssignmentIssueMessages = {
  duplicateCell: duplicateCellMessage,
  ownerTaken: ownerTakenMessage,
  duplicateChannelWide: duplicateChannelWideMessage,
  channelOwnerTaken: channelOwnerTakenMessage,
};

export interface AssignmentOwner {
  channelId: string;
  /** null = phụ trách chính cả kênh. */
  industryId: string | null;
  employeeId: string;
  fullName: string;
}

/**
 * Lỗi của từng dòng (cùng thứ tự `rows`; dòng không lỗi → []), dùng chung form + server:
 * - dòng chưa chọn kênh → bỏ qua (không lỗi); dòng không chọn ngành → hợp lệ, hiểu là cả kênh (OGS-140);
 * - cặp kênh × ngành đã có ở dòng TRƯỚC (hoặc lặp trong chính dòng) → báo ở dòng sau; 2 dòng cả kênh cùng kênh → báo ở dòng sau;
 * - dòng Owner mà ngành đã có owner là NGƯỜI KHÁC (`employeeId` = hồ sơ đang sửa, null = NV mới) → báo đủ mọi ngành bị trùng;
 * - dòng Owner cả kênh mà kênh đã có owner cả kênh là người khác → báo. Owner theo ngành cụ thể không vướng owner cả kênh.
 * `names` đổi id kênh / ngành ra tên.
 */
export function assignmentRowIssues(
  rows: readonly AssignmentRowInput[],
  owners: readonly AssignmentOwner[],
  employeeId: string | null,
  names: { channel: (id: string) => string; industry: (id: string) => string },
  /** Chữ lỗi theo ngôn ngữ người xem (form, OGS-73); bỏ trống = câu tiếng Việt (server). */
  messages: AssignmentIssueMessages = VI_ASSIGNMENT_ISSUE_MESSAGES,
): string[][] {
  const ownerByCell = new Map(owners.map((o) => [cellKey(o.channelId, o.industryId), o]));
  const seen = new Set<string>();
  return rows.map((row) => {
    const issues: string[] = [];
    if (!hasChannel(row)) return issues;
    if (row.industryIds.length === 0) {
      const key = cellKey(row.channelId, null);
      if (seen.has(key)) return [messages.duplicateChannelWide(names.channel(row.channelId))];
      seen.add(key);
      const owner = ownerByCell.get(key);
      if (row.role === "OWNER" && owner && owner.employeeId !== employeeId) {
        issues.push(messages.channelOwnerTaken(names.channel(row.channelId), owner.fullName));
      }
      return issues;
    }
    for (const industryId of row.industryIds) {
      const key = cellKey(row.channelId, industryId);
      if (seen.has(key)) {
        issues.push(messages.duplicateCell(names.channel(row.channelId), names.industry(industryId)));
        continue;
      }
      seen.add(key);
      const owner = ownerByCell.get(key);
      if (row.role === "OWNER" && owner && owner.employeeId !== employeeId) {
        issues.push(messages.ownerTaken(names.channel(row.channelId), names.industry(industryId), owner.fullName));
      }
    }
    return issues;
  });
}

/**
 * Bản ghi cần ghi khi lưu: mỗi cặp kèm scope CŨ của cặp cùng kênh + ngành (giữ cả khi đổi vai trò — OGS-94 G1), cặp mới → null.
 */
export function cellsWithKeptScope(
  cells: readonly AssignmentInput[],
  current: readonly { channelId: string; industryId: string | null; scopeId: string | null }[],
): (AssignmentInput & { scopeId: string | null })[] {
  const scopeByCell = new Map(current.map((c) => [cellKey(c.channelId, c.industryId), c.scopeId]));
  return cells.map((c) => ({ ...c, scopeId: scopeByCell.get(cellKey(c.channelId, c.industryId)) ?? null }));
}

// ---------- Danh sách S1: lọc ----------

export interface EmployeeListFilters {
  q?: string;
  departmentId?: string;
  jobTitleId?: string;
  levelId?: string;
  channelId?: string;
  industryId?: string;
  status?: string;
  contractType?: string;
}

export interface FilterableEmployee {
  code: string | null;
  fullName: string;
  workEmail: string | null;
  status: string;
  /** Phòng chính. */
  departmentId: string | null;
  /** Phòng kiêm nhiệm (OGS-21). */
  secondaryDepartmentIds: readonly string[];
  jobTitleId: string | null;
  levelId: string | null;
  contractType: string | null;
  /** industryId null = phụ trách cả kênh (OGS-140). */
  assignments: readonly { channelId: string; industryId: string | null }[];
}

/** Bỏ dấu tiếng Việt + chữ thường (tìm "nguyen" ra "Nguyễn"). */
export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

/**
 * Lọc danh sách NV (S1). `departmentIds` = phòng được chọn + mọi phòng con (withDescendants); NV khớp khi phòng chính HOẶC 1 phòng
 * kiêm nhiệm nằm trong đó (OGS-21) — mỗi NV vẫn 1 dòng. Người không có hr.manage: không
 * thấy NV nghỉ việc và không lọc được theo loại HĐ (`viewer.canManage` = false → bỏ qua contractType, status RESIGNED).
 */
export function filterEmployees<T extends FilterableEmployee>(
  rows: readonly T[],
  filters: EmployeeListFilters,
  options: { canManage: boolean; departmentIds: ReadonlySet<string> | null },
): T[] {
  const q = foldText((filters.q ?? "").trim());
  return rows.filter((row) => {
    if (!options.canManage && row.status === "RESIGNED") return false;
    if (q) {
      const hay = foldText(`${row.fullName} ${row.code ?? ""} ${row.workEmail ?? ""}`);
      if (!hay.includes(q)) return false;
    }
    if (options.departmentIds) {
      const ids = options.departmentIds;
      const hit = (!!row.departmentId && ids.has(row.departmentId)) || row.secondaryDepartmentIds.some((id) => ids.has(id));
      if (!hit) return false;
    }
    if (filters.jobTitleId && row.jobTitleId !== filters.jobTitleId) return false;
    if (filters.levelId && row.levelId !== filters.levelId) return false;
    if (filters.status && row.status !== filters.status) return false;
    if (filters.channelId || filters.industryId) {
      const hit = row.assignments.some(
        // Phụ trách cả kênh (industryId null) khớp mọi ngành (OGS-140).
        (a) =>
          (!filters.channelId || a.channelId === filters.channelId) &&
          (!filters.industryId || a.industryId === null || a.industryId === filters.industryId),
      );
      if (!hit) return false;
    }
    if (options.canManage && filters.contractType && row.contractType !== filters.contractType) return false;
    return true;
  });
}

export const EMPLOYEE_PAGE_SIZE = 20;

/** Trang hợp lệ (1…tổng trang) — trang vượt quá (sau khi lọc bớt) về trang cuối. */
export function clampPage(page: number, total: number, pageSize: number): number {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return Math.min(Math.max(1, Math.floor(Number.isFinite(page) ? page : 1)), pages);
}

// ---------- Nạp hồ sơ từ User ----------

/**
 * Email công việc của hồ sơ tự tạo: email liên hệ của User, không có thì tên đăng nhập nếu là email. Không hợp lệ / đã có hồ sơ
 * khác dùng → null (HR nhập khi sửa).
 */
export function seedWorkEmail(
  user: { username: string; contactEmail: string | null },
  taken: ReadonlySet<string>,
): string | null {
  for (const candidate of [user.contactEmail, user.username]) {
    const email = normalizeEmail(candidate);
    if (email && isValidEmail(email) && !taken.has(email)) return email;
  }
  return null;
}
