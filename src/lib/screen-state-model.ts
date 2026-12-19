// 5 trạng thái màn hình dùng chung (OGS-63 mục 5) — luật THUẦN, có test (screen-state-model.test.ts). Giao diện:
// src/components/screen-state.tsx. Thứ tự ưu tiên: Không có quyền → Đang tải lần đầu → Lỗi (có số cũ = "stale", chưa có = "error")
// → Rỗng (đang lọc = "no-results", không lọc = "empty") → "ready".
// "Lần làm mới thành công cuối" chỉ sống trong phiên đang mở (bộ nhớ của trang) — KHÔNG lưu xuống máy (spec mục 12).

export type ScreenStateKind = "loading" | "empty" | "no-results" | "error" | "stale" | "forbidden" | "ready";

export interface ScreenStateInput {
  /** Đang tải (lần đầu hoặc tải lại). */
  loading: boolean;
  /** Lần tải gần nhất lỗi (mạng / máy chủ) — không tính lỗi từ chối quyền. */
  failed: boolean;
  /** Máy chủ từ chối (không có quyền) — không hiện nội dung hay tên bản ghi. */
  forbidden?: boolean;
  /** Đã có dữ liệu tải thành công trong phiên (dù lần tải sau lỗi). */
  hasData: boolean;
  /** Số dòng đang hiện sau lọc (chỉ có nghĩa khi hasData). */
  count: number;
  /** Đang lọc (kỳ / trạng thái / người…) — rỗng thì là "Không có kết quả", không phải "Chưa có dữ liệu". */
  filtered: boolean;
}

export function resolveScreenState(input: ScreenStateInput): ScreenStateKind {
  if (input.forbidden) return "forbidden";
  if (!input.hasData) {
    if (input.failed && !input.loading) return "error";
    return "loading";
  }
  if (input.failed && !input.loading) return "stale";
  if (input.count > 0) return "ready";
  return input.filtered ? "no-results" : "empty";
}

/**
 * Danh sách đã tải xong (dữ liệu dựng sẵn ở máy chủ / đã có trong trang) — rỗng thì là trạng thái nào (OGS-167):
 *  - chưa có bản ghi nào (`total` = 0) → "empty" (Chưa có dữ liệu + gợi ý bước tiếp), kể cả khi đang bật bộ lọc;
 *  - có bản ghi nhưng lọc / tìm ra rỗng → "no-results" (Không có kết quả + Xoá bộ lọc);
 *  - còn lại → "ready".
 * `shown` = số dòng còn lại sau bộ lọc; `filtered` = đang bật bộ lọc / ô tìm.
 */
export function resolveListState(total: number, shown: number, filtered: boolean): "empty" | "no-results" | "ready" {
  if (total <= 0) return "empty";
  const kind = resolveScreenState({ loading: false, failed: false, hasData: true, count: shown, filtered });
  // Có bản ghi mà không lọc vẫn rỗng (vd tất cả nằm ở mục không vẽ) → coi như chưa có dữ liệu để xem.
  return kind === "no-results" || kind === "empty" ? kind : "ready";
}

/** Có được hiện số (đếm, tổng…) không: chỉ khi đã có dữ liệu thật — Đang tải / Lỗi lần đầu / Không quyền thì không hiện số 0. */
export const showsNumbers = (kind: ScreenStateKind): boolean =>
  kind === "ready" || kind === "stale" || kind === "empty" || kind === "no-results";

const HM = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hour12: false });

/** "hh:mm" giờ Việt Nam của mốc thời gian (ms). */
export function formatSyncTime(at: number): string {
  const parts = HM.formatToParts(new Date(at));
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  // Một số bản ICU trả "24" cho nửa đêm khi hour12=false.
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

/** Cờ số liệu cũ: "Số liệu cũ – cập nhật lúc hh:mm". */
export const staleLabel = (at: number): string => `Số liệu cũ – cập nhật lúc ${formatSyncTime(at)}`;

/** Trang an toàn khi không có quyền (spec mục 5): Việc của tôi. */
export const SAFE_PAGE = { href: "/calendar?view=tasks", label: "Về Việc của tôi" } as const;

// ── Tải dữ liệu ở client, nhớ lần thành công cuối trong phiên (useSessionSync — src/hooks/use-session-sync.ts) ──────────────

export interface SyncState<T> {
  /** Dữ liệu của lần tải thành công cuối (null = chưa có / bị từ chối). */
  data: T | null;
  /** Lúc tải thành công cuối (ms) — chỉ trong bộ nhớ trang. */
  lastSuccessAt: number | null;
  loading: boolean;
  /** Lần tải gần nhất lỗi (mạng / máy chủ / máy chủ báo bản ghi không còn…). */
  failed: boolean;
  /** Câu báo khi máy chủ từ chối VÌ QUYỀN; null = không bị từ chối. */
  forbidden: string | null;
  /** Câu báo nghiệp vụ của máy chủ (vd "Dự án không tồn tại hoặc đã bị xoá") khi lần tải lỗi vì lý do đó; null = lỗi mạng / không lỗi. */
  errorMessage: string | null;
}

/**
 * Loại lỗi khi tải: "forbidden" = máy chủ từ chối vì quyền (không hiện nội dung); "rejected" = máy chủ báo lỗi nghiệp vụ (bản ghi không
 * còn, dữ liệu sai — bỏ dữ liệu cũ, báo câu của máy chủ + Thử lại); "network" = mạng / lỗi lạ (giữ số cũ, gắn cờ).
 */
export type LoadFailureKind = "forbidden" | "rejected" | "network";

export type SyncAction<T> =
  | { type: "start" }
  | { type: "success"; data: T; at: number }
  | { type: "failure"; kind: LoadFailureKind; message: string };

// Chưa có mã lỗi riêng cho lỗi quyền → nhận theo câu báo của ActionError (src/lib/authz.ts, src/lib/sales/access.ts…).
const PERMISSION_HINTS = ["quyền", "không phải thành viên", "unauthorized", "forbidden", "đăng nhập", "riêng tư"];

/** Câu báo của máy chủ có phải lỗi quyền không (vd "Bạn không phải thành viên của space này", "Forbidden"). */
export const isPermissionMessage = (message: string): boolean => {
  const lower = message.toLowerCase();
  return PERMISSION_HINTS.some((hint) => lower.includes(hint));
};

/** Phân loại lỗi tải: `serverRefused` = lỗi là ActionError của máy chủ (isActionError). */
export function classifyLoadFailure(serverRefused: boolean, message: string): LoadFailureKind {
  if (!serverRefused) return "network";
  return isPermissionMessage(message) ? "forbidden" : "rejected";
}

export const initialSyncState = <T>(data: T | null = null, at: number | null = null): SyncState<T> => ({
  data,
  lastSuccessAt: data === null ? null : at,
  loading: data === null,
  failed: false,
  forbidden: null,
  errorMessage: null,
});

export function syncReducer<T>(state: SyncState<T>, action: SyncAction<T>): SyncState<T> {
  switch (action.type) {
    case "start":
      return { ...state, loading: true };
    case "success":
      return { data: action.data, lastSuccessAt: action.at, loading: false, failed: false, forbidden: null, errorMessage: null };
    case "failure":
      // Bị từ chối vì quyền → bỏ dữ liệu cũ (không hiện nội dung người xem không còn quyền); máy chủ báo lỗi nghiệp vụ → bỏ dữ liệu cũ
      // (bản ghi có thể không còn), báo câu đó; lỗi mạng → giữ số cũ, gắn cờ.
      if (action.kind === "forbidden") {
        return { data: null, lastSuccessAt: null, loading: false, failed: false, forbidden: action.message, errorMessage: null };
      }
      if (action.kind === "rejected") {
        return { data: null, lastSuccessAt: null, loading: false, failed: true, forbidden: null, errorMessage: action.message };
      }
      return { ...state, loading: false, failed: true, errorMessage: null };
  }
}

// ── 1 phần số liệu tải kèm (vd chỉ số deal của danh sách khách): lỗi riêng phần đó thì giữ số cũ của phần đó ────────────────

export interface PartState<T> {
  /** Giá trị của lần tải thành công cuối; null = chưa lần nào thành công. */
  value: T | null;
  /** Lúc tải thành công cuối (ms, trong phiên). */
  at: number | null;
  /** Lần tải gần nhất của phần này lỗi. */
  failed: boolean;
}

/** Nhận kết quả mới của 1 phần (`incoming` = null: phần đó tải lỗi) → giữ giá trị + mốc cũ khi lỗi. */
export function nextPartState<T>(prev: PartState<T> | null, incoming: T | null, at: number): PartState<T> {
  if (incoming !== null) return { value: incoming, at, failed: false };
  return { value: prev?.value ?? null, at: prev?.at ?? null, failed: true };
}
