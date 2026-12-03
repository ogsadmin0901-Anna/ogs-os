// Trang Training (Users → Agent AI → Training): kiểu dữ liệu trả về từ src/actions/agent-training.ts (đã tuần tự hoá, client đọc được),
// nhãn tiếng Việt và bộ lọc trên URL. THUẦN — client lẫn server dùng chung.

import { AGENT_ROLES, MEMORY_KINDS, MEMORY_STATUSES, type AgentRoleName, type MemoryKind, type MemoryStatus } from "@/lib/agent/memory-model";
import type { ImportDraft } from "@/lib/agent-training/import";

export type { AgentRoleName, MemoryKind, MemoryStatus };

export const ROLE_LABEL: Readonly<Record<AgentRoleName, string>> = {
  po: "PO",
  dev: "Dev",
  review: "Review",
  uiux: "UI-UX",
  tester: "Tester",
  research: "Research",
  marketing: "Marketing",
  meeting: "Meeting",
  cskh: "CSKH",
  ketoan: "Kế toán",
};

export const KIND_LABEL: Readonly<Record<MemoryKind, string>> = {
  DECISION: "Quyết định",
  CONVENTION: "Quy ước",
  LESSON: "Bài học",
  PREFERENCE: "Sở thích",
  GLOSSARY: "Thuật ngữ",
  NOTE: "Ghi chú",
};

/** Chú thích từng loại (hiện dưới ô Loại) — loại chỉ để xếp cho dễ tìm; agent đọc mục nào là do Luôn đưa / Vai / mức liên quan. */
export const KIND_HINT: Readonly<Record<MemoryKind, string>> = {
  DECISION: "Điều đã chốt về nghiệp vụ — agent không được tự làm khác. Vd: deal là việc loại Deal, tiền thật tính từ đơn hàng.",
  CONVENTION: "Cách làm chuẩn ai cũng theo (code, đặt tên, trình bày, quy trình). Vd: chữ trên giao diện viết tiếng Việt thường.",
  LESSON: "Rút ra từ lần làm sai trước (Tester / Review đã bắt) để không lặp lại. Vd: giờ phải hiển thị giờ Việt Nam.",
  PREFERENCE: "Ý thích của 1 người / nhóm, không phải đúng sai. Vd: mỗi màn hình chỉ 1 việc, không dùng từ kỹ thuật.",
  GLOSSARY: "Giải nghĩa từ nội bộ hoặc từ ngành bida. Vd: 3C = 3 băng, BXH = bảng xếp hạng.",
  NOTE: "Lưu ý tạm thời hoặc gắn 1 việc — nên đặt ngày hết hạn. Vd: tuần này repo X đang khoá.",
};

export const STATUS_LABEL: Readonly<Record<MemoryStatus, string>> = {
  ACTIVE: "Đang dùng",
  DRAFT: "Chờ duyệt",
  ARCHIVED: "Đã lưu trữ",
};

/** Tên vai để hiện (vai lạ — dữ liệu cũ — hiện nguyên chữ). */
export function roleLabel(role: string): string {
  return (ROLE_LABEL as Record<string, string>)[role] ?? role;
}

/** Tên bản chạy của Agent Sales Admin (bộ chạy ketoan với KETOAN_PROFILE=sales — bot sales-admin-ai). */
export const SALES_ADMIN_INSTANCE = "salesadmin";

/**
 * Nhãn vai của 1 bản chạy: Agent Sales Admin chạy chung bộ chạy (vai ketoan) với Agent Kế Toán nhưng là bot bán hàng → "Sales Admin"
 * (owner 2026-11-27: "sao lại để Kế toán dưới Sale admin"). Dùng ở Agent Control + Agent AI. THUẦN.
 */
export function instanceRoleLabel(role: string, agentName: string | null | undefined): string {
  if (role === "ketoan" && agentName === SALES_ADMIN_INSTANCE) return "Sales Admin";
  return roleLabel(role);
}

// ---------- Bộ lọc (URL: ?role=dev&kind=LESSON&scope=shared|<spaceId>&status=DRAFT&q=…) ----------

export const SCOPE_SHARED = "shared";

export interface TrainingFilters {
  role: AgentRoleName | null;
  kind: MemoryKind | null;
  /** "shared" = dùng chung mọi space; id space; null = mọi phạm vi. */
  scope: string | null;
  status: MemoryStatus;
  q: string | null;
}

const ID_RE = /^[a-z0-9]{1,30}$/;
export const SEARCH_MAX = 200;

type RawParams = Readonly<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Đọc bộ lọc từ search params (giá trị lạ → bỏ qua, không lỗi). */
export function parseTrainingFilters(params: RawParams): TrainingFilters {
  const role = one(params.role);
  const kind = one(params.kind)?.toUpperCase() ?? null;
  const status = one(params.status)?.toUpperCase() ?? null;
  const scope = one(params.scope);
  return {
    role: role && (AGENT_ROLES as readonly string[]).includes(role) ? (role as AgentRoleName) : null,
    kind: kind && (MEMORY_KINDS as readonly string[]).includes(kind) ? (kind as MemoryKind) : null,
    scope: scope && (scope === SCOPE_SHARED || ID_RE.test(scope)) ? scope : null,
    status: status && (MEMORY_STATUSES as readonly string[]).includes(status) ? (status as MemoryStatus) : "ACTIVE",
    q: one(params.q)?.slice(0, SEARCH_MAX) ?? null,
  };
}

/** Chuỗi query cho bộ lọc (bỏ giá trị mặc định cho URL gọn). */
export function trainingFiltersQuery(filters: TrainingFilters): string {
  const params = new URLSearchParams();
  if (filters.role) params.set("role", filters.role);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.scope) params.set("scope", filters.scope);
  if (filters.status !== "ACTIVE") params.set("status", filters.status);
  if (filters.q) params.set("q", filters.q);
  const query = params.toString();
  return query ? `?${query}` : "";
}

// ---------- Dữ liệu trả về ----------

export interface TrainingSpace {
  id: string;
  key: string;
  name: string;
}

/** Mục đã duyệt / được thay thế — chỉ tiêu đề để hiện "Thay cho: …". */
export interface TrainingRef {
  id: string;
  title: string;
  status: MemoryStatus;
}

export interface TrainingSource {
  /** Mã việc sinh ra mục này (vd EXC-905) + link. */
  taskCode: string | null;
  taskHref: string | null;
  /** Người / agent tạo. */
  createdByName: string | null;
  createdByAgent: boolean;
}

export interface TrainingListItem {
  id: string;
  title: string;
  summary: string | null;
  kind: MemoryKind;
  status: MemoryStatus;
  /** Rỗng = mọi vai. */
  roles: string[];
  pinned: boolean;
  tags: string[];
  /** null = dùng chung mọi space. */
  spaceId: string | null;
  spaceKey: string | null;
  useCount: number;
  lastUsedAt: string | null;
  createdAt: string;
  updatedAt: string;
  source: TrainingSource;
  fileCount: number;
  supersedes: TrainingRef | null;
}

export interface TrainingFileView {
  id: string;
  url: string;
  fileName: string;
  fileSize: number | null;
  isImage: boolean;
  caption: string | null;
}

export interface TrainingDetail extends TrainingListItem {
  content: string;
  repo: string | null;
  files: TrainingFileView[];
  supersededBy: TrainingRef[];
  reviewedByName: string | null;
  reviewedAt: string | null;
  expiresAt: string | null;
}

export type TrainingCounts = Record<MemoryStatus, number>;

export interface TrainingList {
  items: TrainingListItem[];
  /** Số mục theo trạng thái (cùng bộ lọc vai / loại / phạm vi / tìm). */
  counts: TrainingCounts;
}

/** Thêm / sửa 1 mục. id null = tạo mới. */
export interface TrainingSaveInput {
  id: string | null;
  title: string;
  summary: string | null;
  content: string;
  kind: MemoryKind;
  roles: string[];
  spaceId: string | null;
  tags: string[];
  pinned: boolean;
  /** Chỉ khi tạo mới: người dạy tạo thẳng "Đang dùng" hoặc để "Chờ duyệt". */
  status?: "ACTIVE" | "DRAFT";
}

// ---------- Nhập file ----------

export interface ImportDefaults {
  roles: string[];
  /** Loại cho mục không có nhãn loại. */
  kind: MemoryKind;
  /** null = dùng chung mọi space. */
  spaceId: string | null;
}

/** Mục đang có trong kho (Đang dùng / Chờ duyệt) trùng tiêu đề với mục trong file. */
export interface ExistingTitle {
  /** titleKey(title) — so trùng phía client. */
  key: string;
  spaceId: string | null;
  id: string;
  title: string;
  status: MemoryStatus;
}

export interface ImportPreview {
  items: ImportDraft[];
  existing: ExistingTitle[];
}
