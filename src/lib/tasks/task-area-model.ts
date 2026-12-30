import { v63GroupRoleKeys, v63RoleKeysWith } from "@/lib/rbac/v63-model";
import { CLIENTS_SPACE_KEY, FINANCE_SPACE_KEY, GENERAL_SPACE_KEY } from "@/lib/spaces/space-frame-model";

// OGS-171 — Không gian (area) của việc: luật THUẦN dùng chung server (hàm tạo lõi, API /api/v1, các đường tạo cũ) + form + test.
// Không gian là TRƯỜNG của việc (không phải space): Khách hàng (CLIENTS) / Tài chính (FINANCE) / Nhân sự (PEOPLE) / OS (INTERNAL — trước
// gọi "Nội bộ"; mã giữ nguyên, chỉ đổi chữ — OGS-243). Space thật theo Không gian:
//   Clients → space CRM · Finance → space HR_FIN · People → space People (mã PEP) — vẫn nhận space HR_FIN cho đường tạo cũ / API ·
//   OS → space SCRUM mà người tạo là thành viên; tự chọn space OGS OS (mã OGS) khi không gửi space.
// OGS-243: hộp Tạo việc chỉ đưa ĐÚNG 1 space cho mỗi Không gian — 1 nút = 1 nơi lưu (Anna 24/12): Khách hàng = Clients (CRM) · Tài chính =
// Finance (FIN) · Nhân sự = People (PEP) · OS = OGS OS (OGS) — formAreaSpaces; space dự án khác tạo từ trang dự án. Tìm space theo MÃ space
// (AREA_SPACE_KEY), không viết cứng id, không theo loại space (space Finance đang có loại CRM nên trước đây lọt vào nút Khách hàng). Việc cũ ghi OS mà nằm ở space People hiện là Nhân sự (displayAreaOf — chỉ đổi chữ,
// không đổi dữ liệu).
// workspace tự suy ra (workspaceFor). Dữ liệu cũ gán bằng prisma/sql/2026-12-19-ogs171-task-area.sql — CÙNG luật với areaOfSpace.
// OGS-355: Không gian thứ 5 General (GENERAL) — việc chung chưa thuộc 4 Không gian trên, lưu ở space General (mã GEN, loại SIMPLE — mẫu
// "Đơn giản"). Mọi vai tạo được; xem theo thành viên space như OS. workspace = general.
// Test: task-area-model.test.ts.

export const WORK_AREAS = ["CLIENTS", "FINANCE", "PEOPLE", "INTERNAL", "GENERAL"] as const;
export type WorkAreaValue = (typeof WORK_AREAS)[number];

export const WORK_WORKSPACES = ["business", "ai_os", "client", "finance_legal", "people", "general"] as const;
export type WorkWorkspaceValue = (typeof WORK_WORKSPACES)[number];

export const isWorkArea = (v: unknown): v is WorkAreaValue => typeof v === "string" && (WORK_AREAS as readonly string[]).includes(v);

// ---------- Vai trò → Không gian được chọn khi tạo (spec mục 8) ----------

/** Vai trò toàn app (Role.key) xét theo nhóm: CEO / Tài chính / Nhân sự / Quản lý; còn lại = Staff. */
// OGS-226 (bỏ vai cũ — P4, phương án A): CHỈ đọc vai V6.3, qua v63RoleKeysWith (vai gộp Tài chính & Nhân sự v63_finppl tính là cả
// Finance lẫn People). Vai cũ (CEO cũ "ceo", Kế toán "accountant", HR Admin "hr_admin") không còn được nhận ở đây — quyền của chúng vẫn
// tính ở bảng quyền. Người đang giữ vai cũ được quy đổi sang vai V6.3 bằng prisma/sql/manual/2026-12-23-ogs226-3-quy-doi-vai-cu.sql.
export const CEO_ROLE_KEYS: readonly string[] = v63RoleKeysWith("ceo");
export const FINANCE_ROLE_KEYS: readonly string[] = v63RoleKeysWith("fin");
export const PEOPLE_ROLE_KEYS: readonly string[] = v63RoleKeysWith("ppl");
/** Manager = vai Commercial Manager V6.3 (v63_mgr của OGS-166, Anna chốt 19/12 — không tạo vai riêng). Tạo / chọn việc như Staff. */
export const MANAGER_ROLE_KEYS: readonly string[] = v63RoleKeysWith("mgr");

export interface AreaActor {
  /** Admin hệ thống (enum ADMIN hoặc role isAdmin). */
  isAdmin: boolean;
  /** Key các role được gán. */
  roleKeys: readonly string[];
}

const ALL_AREAS: readonly WorkAreaValue[] = WORK_AREAS;
// OGS-355: General — mọi vai (kể cả Staff, Quản lý kinh doanh) đều chọn được.
const STAFF_AREAS: readonly WorkAreaValue[] = ["CLIENTS", "INTERNAL", "GENERAL"];
const FINANCE_AREAS: readonly WorkAreaValue[] = ["FINANCE", "CLIENTS", "INTERNAL", "GENERAL"];
const PEOPLE_AREAS: readonly WorkAreaValue[] = ["PEOPLE", "INTERNAL", "GENERAL"];

const isCeoOrAdmin = (a: AreaActor) => a.isAdmin || a.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k));
const hasFinanceRole = (a: AreaActor) => a.roleKeys.some((k) => FINANCE_ROLE_KEYS.includes(k));
const hasPeopleRole = (a: AreaActor) => a.roleKeys.some((k) => PEOPLE_ROLE_KEYS.includes(k));

/**
 * OGS-201 (bảng quyền mục 8, Anna 21/12): CEO (vai cũ / V6.3) KHÔNG kèm vai Finance / Kế toán và không phải Admin → chỉ XEM và DUYỆT việc
 * Không gian Finance; không tạo / sửa / xoá. Duyệt đi đường riêng (decideTaskReview — chỉ cần xem được việc) nên không bị chặn.
 */
export function isFinanceTaskReadOnly(actor: AreaActor): boolean {
  return !actor.isAdmin && actor.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k)) && !hasFinanceRole(actor);
}

/**
 * Không gian người gọi được chọn khi tạo việc, theo thứ tự Clients → Finance → People → Nội bộ → General.
 * Admin: cả 5. CEO: cả 5 trừ Finance (OGS-201 — CEO chỉ xem / duyệt việc FIN; có thêm vai Finance thì được). Kế toán: Finance, Clients,
 * Nội bộ. HR Admin: People, Nội bộ. Vai trò khác (Manager / Staff) hoặc chưa có vai trò: Clients, Nội bộ. Có nhiều vai trò → gộp.
 * OGS-355: mọi vai đều có thêm General.
 */
export function allowedAreas(actor: AreaActor): WorkAreaValue[] {
  if (isCeoOrAdmin(actor)) return isFinanceTaskReadOnly(actor) ? ALL_AREAS.filter((a) => a !== "FINANCE") : [...ALL_AREAS];
  const picked = new Set<WorkAreaValue>();
  const special = new Set([...FINANCE_ROLE_KEYS, ...PEOPLE_ROLE_KEYS]);
  if (hasFinanceRole(actor)) FINANCE_AREAS.forEach((a) => picked.add(a));
  if (hasPeopleRole(actor)) PEOPLE_AREAS.forEach((a) => picked.add(a));
  // OGS-226: có vai V6.3 → chỉ xét role v63_* (role cũ không còn kéo thêm Không gian của Staff).
  const groupKeys = v63GroupRoleKeys(actor.roleKeys);
  const hasOtherRole = groupKeys.some((k) => !special.has(k));
  if (hasOtherRole || groupKeys.length === 0) STAFF_AREAS.forEach((a) => picked.add(a));
  return ALL_AREAS.filter((a) => picked.has(a));
}

/** Vai trò Finance (kế toán, không phải CEO / Admin) tạo việc ở Clients → workspace finance_legal. */
export function isFinanceCreator(actor: AreaActor): boolean {
  return hasFinanceRole(actor) && !isCeoOrAdmin(actor);
}

/**
 * OGS-330: Không gian vai CEO (V6.3) tạo việc được ở space riêng của Không gian (Khách hàng = CRM, Tài chính = FIN, Nhân sự = PEP) mà KHÔNG cần
 * là thành viên space — như Admin hệ thống. OS giữ luật thành viên (Admin cũng vậy). Vai khác không đổi.
 */
export const CEO_OPEN_AREAS: readonly WorkAreaValue[] = ["CLIENTS", "FINANCE", "PEOPLE"];

/** Có vai CEO V6.3 (OGS-226: vai CEO cũ "ceo" không tính). */
export const hasCeoRole = (actor: AreaActor): boolean => actor.roleKeys.some((k) => CEO_ROLE_KEYS.includes(k));

/**
 * OGS-330: người có vai CEO tạo việc ở space riêng của Không gian `area` không cần là thành viên. Chỉ trong Không gian vai trò được chọn
 * (allowedAreas — OGS-201: CEO không kèm vai Finance vẫn không tạo việc Tài chính). Nơi gọi (máy chủ) loại thêm Admin hệ thống (đã có
 * quyền) và agent / MCP.
 */
export function ceoOpensArea(actor: AreaActor, area: WorkAreaValue): boolean {
  return hasCeoRole(actor) && CEO_OPEN_AREAS.includes(area) && allowedAreas(actor).includes(area);
}

// ---------- Suy ra workspace / Không gian / loại space ----------

/** Mã space nội bộ xây OS — việc Nội bộ ở đây là ai_os (cùng mã với AGENT_SPACE_KEY). */
export const AI_OS_SPACE_KEY = "OGS";
/** Mã space People — nơi lưu việc Nhân sự từ hộp Tạo việc (OGS-243). */
export const PEOPLE_SPACE_KEY = "PEP";
/** Mã space Clients / Finance — nơi lưu việc Khách hàng / Tài chính từ hộp Tạo việc (OGS-243). Khai 1 chỗ ở space-frame-model.ts (OGS-381). */
export { CLIENTS_SPACE_KEY, FINANCE_SPACE_KEY };
/** Mã space General — nơi lưu việc General (OGS-355; space Anna tạo, migration đổi sang loại SIMPLE). Khai ở space-frame-model.ts (OGS-384). */
export { GENERAL_SPACE_KEY };

/** Không gian ứng đúng 1 space (theo mã space) ở hộp Tạo việc — OGS-243: Khách hàng = Clients, Tài chính = Finance, Nhân sự = People, OS = OGS OS. */
export const AREA_SPACE_KEY: Readonly<Record<WorkAreaValue, string>> = {
  CLIENTS: CLIENTS_SPACE_KEY,
  FINANCE: FINANCE_SPACE_KEY,
  PEOPLE: PEOPLE_SPACE_KEY,
  INTERNAL: AI_OS_SPACE_KEY,
  GENERAL: GENERAL_SPACE_KEY,
};

const normKey = (key: string | null | undefined) => (key ?? "").trim().toUpperCase();

/** Space có đúng mã space dành cho Không gian này không (Không gian không có mã riêng → false). */
export function isAreaHomeSpace(area: WorkAreaValue, spaceKey: string | null | undefined): boolean {
  const key = AREA_SPACE_KEY[area];
  return !!key && normKey(spaceKey) === key;
}

/**
 * Space đưa vào hộp Tạo việc cho 1 Không gian (OGS-243): chỉ space có mã riêng của Không gian (CRM / FIN / PEP / OGS) → không còn bước
 * "Nơi lưu". Người tạo không tạo được việc ở space đó → rỗng, hộp báo "chưa có nơi lưu".
 */
export function formAreaSpaces<S extends { key: string }>(area: WorkAreaValue, spaces: readonly S[]): S[] {
  return spaces.filter((s) => isAreaHomeSpace(area, s.key));
}

/** Space tự chọn khi không gửi space (máy chủ): space có mã riêng của Không gian nếu nằm trong danh sách được phép. */
export function homeSpaceIdOf(area: WorkAreaValue, spaces: readonly { id: string; key: string }[]): string | null {
  return spaces.find((s) => isAreaHomeSpace(area, s.key))?.id ?? null;
}

/**
 * Không gian HIỂN THỊ của 1 việc (OGS-243): việc cũ ghi OS (hoặc chưa có Không gian) mà nằm ở space People → Nhân sự. Chỉ đổi chữ, dữ
 * liệu giữ nguyên.
 */
export function displayAreaOf(area: WorkAreaValue | null | undefined, spaceKey: string | null | undefined): WorkAreaValue | null {
  if ((!area || area === "INTERNAL") && isAreaHomeSpace("PEOPLE", spaceKey)) return "PEOPLE";
  return area ?? null;
}

export function workspaceFor(area: WorkAreaValue, ctx: { spaceKey?: string | null; financeCreator?: boolean }): WorkWorkspaceValue {
  switch (area) {
    case "CLIENTS":
      return ctx.financeCreator ? "finance_legal" : "client";
    case "FINANCE":
      return "finance_legal";
    case "PEOPLE":
      return "people";
    case "GENERAL":
      return "general";
    default:
      return (ctx.spaceKey ?? "").trim().toUpperCase() === AI_OS_SPACE_KEY ? "ai_os" : "business";
  }
}

/** Tên loại việc nhân sự nạp sẵn ở space HR & FIN (OGS-148) — dùng khi việc chưa có Nhóm HR / FIN. */
export const HR_WORK_TYPE_NAME = "Việc HR";
/** Tên loại việc tài chính nạp sẵn ở space HR & FIN. */
export const FIN_WORK_TYPE_NAME = "Việc FIN";

/**
 * Không gian suy từ space (đường tạo cũ: áp mẫu quy trình, mobile, API agent, nhập file…). CRM → Clients; HR_FIN → People nếu là việc
 * nhân sự (Nhóm HR, hoặc chưa có nhóm mà loại "Việc HR"), còn lại Finance; SIMPLE (mẫu Đơn giản — OGS-355) → General; space khác / không
 * có space → Nội bộ. Cùng luật với trigger ogs_work_item_area_fill (prisma/sql/2026-12-29-ogs355-2-space-general.sql).
 */
export function areaOfSpace(input: { spaceType: string | null | undefined; opsGroup?: string | null; typeName?: string | null }): WorkAreaValue {
  if (input.spaceType === "CRM") return "CLIENTS";
  if (input.spaceType === "SIMPLE") return "GENERAL";
  if (input.spaceType === "HR_FIN") {
    if (input.opsGroup === "HR") return "PEOPLE";
    if (!input.opsGroup && input.typeName === HR_WORK_TYPE_NAME) return "PEOPLE";
    return "FINANCE";
  }
  return "INTERNAL";
}

/** Không gian + workspace của 1 việc theo space (dùng chung cho mọi đường tạo). */
export function areaFieldsOf(input: {
  spaceType: string | null | undefined;
  spaceKey?: string | null;
  opsGroup?: string | null;
  typeName?: string | null;
  financeCreator?: boolean;
}): { area: WorkAreaValue; workspace: WorkWorkspaceValue } {
  const area = areaOfSpace(input);
  return { area, workspace: workspaceFor(area, input) };
}

/** Loại space thật của Không gian. */
export function spaceTypeForArea(area: WorkAreaValue): "CRM" | "HR_FIN" | "SCRUM" | "SIMPLE" {
  if (area === "CLIENTS") return "CRM";
  if (area === "FINANCE" || area === "PEOPLE") return "HR_FIN";
  if (area === "GENERAL") return "SIMPLE";
  return "SCRUM";
}

/** Nhóm HR / FIN ghi cho việc ở space HR & FIN theo Không gian (People → HR, Finance → FIN). */
export function hrFinGroupOf(area: WorkAreaValue): "HR" | "FIN" | null {
  if (area === "PEOPLE") return "HR";
  if (area === "FINANCE") return "FIN";
  return null;
}

// ---------- Câu báo lỗi (máy chủ + form dùng chung) ----------

export const TASK_AREA_MSG = {
  areaRequired: "Chọn Không gian cho việc",
  areaDenied: "Vai trò của bạn không được tạo việc ở Không gian này",
  financeReadOnly: "CEO chỉ xem và duyệt việc Finance — tạo, sửa, xoá việc FIN do Finance, Kế toán hoặc Quản trị làm",
  customerRequired: "Chọn khách hàng",
  brandRequired: "Chọn nhãn của khách",
  brandNotOfCustomer: "Nhãn không thuộc khách đã chọn",
  brandArchived: "Nhãn này đã ẩn — chọn nhãn khác",
  customerOnlyClients: "Chỉ gắn khách, nhãn cho việc ở Không gian Clients",
  spaceRequired: "Chọn space cho việc",
  spaceNotInArea: "Space đã chọn không thuộc Không gian này hoặc bạn không tạo được việc ở đó",
  noClientsSpace: "Chưa có space Clients nào bạn tạo được việc — nhờ Quản trị thêm bạn vào space",
  noHrFinSpace: "Chưa có space HR & FIN nào bạn tạo được việc — nhờ Quản trị thêm bạn vào space",
  noInternalSpace: "Bạn chưa là thành viên space dự án nào tạo được việc — nhờ Quản trị thêm bạn vào space",
  noGeneralSpace: "Bạn chưa là thành viên space General — nhờ Quản trị thêm bạn vào space",
  customerNotFound: "Khách hàng không tồn tại hoặc bạn không xem được",
  serviceNotFound: "Dịch vụ không tồn tại hoặc đã ngừng dùng",
  teamNotFound: "Team không tồn tại hoặc đã ngừng dùng",
  areaLocked: "Không đổi được Không gian của việc đã tạo",
  idempotencyInvalid: "Khoá chống trùng không hợp lệ (1–100 ký tự chữ, số, dấu - _ : .)",
  brandNameRequired: "Nhập tên nhãn",
  brandNameTooLong: "Tên nhãn tối đa 120 ký tự",
  brandDuplicate: "Khách đã có nhãn tên này",
  brandNotFound: "Nhãn không tồn tại hoặc đã bị xoá",
  subtaskTargetLocked: "Việc con lấy Không gian, khách, nhãn, dự án, dịch vụ của việc cha — sửa ở việc cha",
} as const;

export function noSpaceMessage(area: WorkAreaValue): string {
  if (area === "CLIENTS") return TASK_AREA_MSG.noClientsSpace;
  if (area === "INTERNAL") return TASK_AREA_MSG.noInternalSpace;
  if (area === "GENERAL") return TASK_AREA_MSG.noGeneralSpace;
  return TASK_AREA_MSG.noHrFinSpace;
}

// ---------- Chọn space theo Không gian ----------

/**
 * Space của việc: gửi kèm → phải nằm trong danh sách được phép; không gửi → tự chọn khi chỉ có 1, hoặc space riêng của Không gian
 * (`homeId` — OS → OGS OS, Nhân sự → People: OGS-243) nếu nằm trong danh sách; 0 space → lỗi "chưa có space"; còn lại → bắt chọn.
 */
export function pickAreaSpace(
  area: WorkAreaValue,
  candidateIds: readonly string[],
  requested: string | null | undefined,
  homeId: string | null = null,
): { spaceId: string } | { error: string } {
  if (candidateIds.length === 0) return { error: noSpaceMessage(area) };
  if (requested) return candidateIds.includes(requested) ? { spaceId: requested } : { error: TASK_AREA_MSG.spaceNotInArea };
  if (candidateIds.length === 1) return { spaceId: candidateIds[0] };
  if (homeId && candidateIds.includes(homeId)) return { spaceId: homeId };
  return { error: TASK_AREA_MSG.spaceRequired };
}

// ---------- Khách → Nhãn ----------

export interface TargetCheckInput {
  area: WorkAreaValue;
  customerId?: string | null;
  brandId?: string | null;
  /** Khách của nhãn đã gửi (null = không tìm thấy nhãn). Chỉ cần khi có brandId. */
  brand?: { customerId: string; archived: boolean } | null;
  /** Đang sửa việc cũ (không phải tạo): Nhãn đã ẩn chỉ bị chặn khi đổi khách. */
  editing?: { customerChanged: boolean };
  /** OGS-354: việc tạo từ mẫu (Mã mẫu) vẫn bắt Nhãn — việc tạo tay thì Nhãn không bắt buộc. */
  requireBrand?: boolean;
}

/**
 * Lỗi chuỗi Khách → Nhãn (null = hợp lệ). Spec AC1 + mục 9. OGS-354: việc Clients chỉ bắt Khách hàng — Nhãn để trống được (cả khi
 * tạo lẫn khi sửa), trừ việc tạo từ mẫu (`requireBrand`). Có chọn Nhãn thì Nhãn phải thuộc khách và (khi tạo / đổi khách) chưa ẩn.
 * OGS-369 v3 (Anna 29/12): TẠO việc Không gian khác Khách hàng được gắn khách (tuỳ chọn) — Nhãn tuỳ chọn, có Nhãn thì phải có khách, Nhãn
 * thuộc khách và chưa ẩn. Khách xem được hay không: hàm tạo lõi kiểm (customerViewWhere). SỬA việc (`editing`, update-task-core) giữ luật cũ:
 * ngoài Khách hàng không đổi khách / nhãn.
 */
export function targetProblem(input: TargetCheckInput): string | null {
  if (input.area !== "CLIENTS") {
    if (input.editing) return input.customerId || input.brandId ? TASK_AREA_MSG.customerOnlyClients : null;
    if (!input.brandId) return null;
    if (!input.customerId) return TASK_AREA_MSG.customerRequired;
  } else {
    if (!input.customerId) return TASK_AREA_MSG.customerRequired;
    if (!input.brandId) return input.requireBrand ? TASK_AREA_MSG.brandRequired : null;
  }
  if (!input.brand || input.brand.customerId !== input.customerId) return TASK_AREA_MSG.brandNotOfCustomer;
  const strict = !input.editing || input.editing.customerChanged;
  if (input.brand.archived && strict) return TASK_AREA_MSG.brandArchived;
  return null;
}

/**
 * OGS-369 (AC2, sửa v3): Không gian khác Khách hàng → máy chủ BỎ phần chỉ thuộc space Clients gửi kèm (Dịch vụ, Deal) thay vì báo lỗi.
 * Khách + Nhãn GIỮ (v3 — việc tạo từ ngữ cảnh 1 khách giữ gắn khách ở mọi Không gian; targetProblem + hàm tạo lõi kiểm). Dự án của khách
 * bỏ ở hàm tạo lõi (cần đọc loại space của dự án).
 */
export function withoutClientsOnlyTargets<T extends { area: WorkAreaValue; serviceId?: string; dealId?: string }>(input: T): T {
  if (input.area === "CLIENTS") return input;
  const { serviceId: _s, dealId: _d, ...rest } = input;
  void _s;
  void _d;
  return rest as T;
}

// ---------- Form: đổi lựa chọn phía trên → xoá phía dưới (AC2) ----------

export interface TaskTargetDraft {
  area: WorkAreaValue | "";
  spaceId: string;
  customerId: string;
  brandId: string;
  projectId: string;
  serviceId: string;
}

export const EMPTY_TASK_TARGET: TaskTargetDraft = { area: "", spaceId: "", customerId: "", brandId: "", projectId: "", serviceId: "" };

/** Đổi Không gian: xoá mọi ô phía dưới. */
export function withArea(draft: TaskTargetDraft, area: WorkAreaValue | ""): TaskTargetDraft {
  if (area === draft.area) return draft;
  return { ...EMPTY_TASK_TARGET, area };
}

/** Đổi space: xoá khách và các ô theo khách. */
export function withSpace(draft: TaskTargetDraft, spaceId: string): TaskTargetDraft {
  if (spaceId === draft.spaceId) return draft;
  return { ...EMPTY_TASK_TARGET, area: draft.area, spaceId };
}

/** Đổi Khách: xoá Nhãn, Dự án, Dịch vụ. */
export function withCustomer(draft: TaskTargetDraft, customerId: string): TaskTargetDraft {
  if (customerId === draft.customerId) return draft;
  return { ...draft, customerId, brandId: "", projectId: "", serviceId: "" };
}

/** Lỗi thiếu của form trước khi gửi (null = đủ). OGS-354: việc Clients chỉ bắt Khách hàng, Nhãn để trống được. */
export function targetDraftProblem(draft: TaskTargetDraft): string | null {
  if (!draft.area) return TASK_AREA_MSG.areaRequired;
  if (!draft.spaceId) return TASK_AREA_MSG.spaceRequired;
  if (draft.area !== "CLIENTS") return null;
  if (!draft.customerId) return TASK_AREA_MSG.customerRequired;
  return null;
}

// ---------- Khoá chống trùng ----------

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9\-_:.]{1,100}$/;

/** Khoá gửi lên: trống → null (không chống trùng); sai dạng → "invalid". */
export function normalizeIdempotencyKey(raw: unknown): string | null | "invalid" {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return "invalid";
  const key = raw.trim();
  if (!key) return null;
  return IDEMPOTENCY_KEY_RE.test(key) ? key : "invalid";
}

/** Khoá còn hiệu lực (chưa quá 24 giờ). */
export function isFreshIdempotency(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() < IDEMPOTENCY_TTL_MS;
}

// ---------- Tên nhãn ----------

export const BRAND_NAME_MAX = 120;

/** Tên nhãn đã làm sạch (bỏ khoảng trắng thừa) hoặc câu lỗi. */
export function cleanBrandName(raw: unknown): { name: string } | { error: string } {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (!name) return { error: TASK_AREA_MSG.brandNameRequired };
  if (name.length > BRAND_NAME_MAX) return { error: TASK_AREA_MSG.brandNameTooLong };
  return { name };
}

/** So tên nhãn không phân biệt hoa thường / khoảng trắng thừa. */
export function sameBrandName(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
  return norm(a) === norm(b);
}

// ---------- Form: lựa chọn ban đầu ----------

export interface AreaChoice {
  area: WorkAreaValue;
  spaces: readonly { id: string }[];
}

/** OGS-291: chỉ giữ Không gian có ít nhất 1 nơi lưu người dùng tạo được việc (giữ thứ tự). */
export function creatableAreas<T extends AreaChoice>(areas: readonly T[]): T[] {
  return areas.filter((a) => a.spaces.length > 0);
}

/** Space tự chọn khi Không gian chỉ có 1 space. */
export function autoSpaceId(spaces: readonly { id: string }[]): string {
  return spaces.length === 1 ? spaces[0].id : "";
}

/**
 * Lựa chọn khi mở form: Không gian gợi ý (hồ sơ khách → Clients) / Không gian chứa space đang mở / Không gian đầu tiên tạo được việc
 * (OGS-291 — gợi ý ngoài danh sách thì bỏ phần điền sẵn); space gợi ý nếu thuộc Không gian đó, không thì tự chọn khi chỉ có 1; khách gợi
 * ý chỉ cho Clients. Không gian rỗng (không nơi lưu) không được chọn sẵn.
 */
export function initialTaskTarget(
  areas: readonly AreaChoice[],
  hint: { area?: WorkAreaValue | null; spaceId?: string | null; customerId?: string | null; brandId?: string | null; projectId?: string | null },
): TaskTargetDraft {
  let area: WorkAreaValue | "" = hint.area && areas.some((a) => a.area === hint.area) ? hint.area : "";
  if (!area && hint.spaceId) area = areas.find((a) => a.spaces.some((s) => s.id === hint.spaceId))?.area ?? "";
  // OGS-291: gợi ý không thuộc Không gian nào tạo được → bỏ hẳn phần điền sẵn (khách, nhãn, dự án), chọn Không gian đầu tiên.
  if (!area) {
    const first = areas.find((a) => a.spaces.length > 0);
    if (!first) return { ...EMPTY_TASK_TARGET };
    return { ...EMPTY_TASK_TARGET, area: first.area, spaceId: autoSpaceId(first.spaces) };
  }
  const spaces = areas.find((a) => a.area === area)?.spaces ?? [];
  const spaceId = hint.spaceId && spaces.some((s) => s.id === hint.spaceId) ? hint.spaceId : autoSpaceId(spaces);
  const customerId = area === "CLIENTS" && spaceId ? (hint.customerId ?? "") : "";
  // OGS-212: "+ Tạo việc" ở dự án khách điền sẵn Nhãn + PRJ (chỉ khi đã có khách — máy chủ vẫn kiểm Nhãn / dự án thuộc khách).
  return { ...EMPTY_TASK_TARGET, area, spaceId, customerId, brandId: customerId ? (hint.brandId ?? "") : "", projectId: customerId ? (hint.projectId ?? "") : "" };
}
