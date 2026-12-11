// Lỗi nghiệp vụ của server action — giữ nguyên câu báo lỗi (tiếng Việt) cả trên PRODUCTION.
//
// Next.js production thay message của lỗi ném từ server action bằng câu chung
// ("An error occurred in the Server Components render. The specific message is omitted in production builds…")
// nhưng GIỮ `digest` nếu lỗi đã có sẵn digest (next/dist/server/app-render/create-error-handler.js:
// "If the error already has a digest, respect the original digest"). ActionError gói câu báo lỗi vào digest;
// phía client đọc lại bằng actionErrorMessage(). Lỗi khác (Prisma, lỗi lạ) vẫn bị che → câu dự phòng.
//
// Server: `throw new ActionError("Không đủ tồn kho")` (thay cho `throw new Error(...)`).
// Client: `toast.error(actionErrorMessage(err, "Không lưu được"))`.

const PREFIX = "UE:";
const MAX_LENGTH = 500;
const MASKED_HINT = "omitted in production";
const DEFAULT_FALLBACK = "Có lỗi xảy ra, vui lòng thử lại";

function encode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decode(value: string): string {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** Lỗi có câu báo cho người dùng — an toàn để hiện (không chứa dữ liệu nhạy cảm). */
export class ActionError extends Error {
  readonly digest: string;

  constructor(message: string) {
    super(message);
    this.name = "ActionError";
    this.digest = PREFIX + encode(message.slice(0, MAX_LENGTH));
  }
}

/**
 * Lỗi bắt được ở client là ActionError server ném (câu nghiệp vụ / quyền — "Unauthorized", không phải thành viên, việc không còn…),
 * khác lỗi mạng / lỗi lạ bị Next che. Dùng khi cần phân biệt "server từ chối" với "tải hỏng, thử lại sau".
 */
export function isActionError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const digest = (err as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith(PREFIX);
}

// ── Câu lỗi theo ngôn ngữ người dùng (OGS-130) ─────────────────────────────────────────────────────────────────────────
// Câu gốc server ném là tiếng Việt (vài câu cũ tiếng Anh). Phía client, ServerErrorLocalizer (gắn ở layout gốc) đăng ký hàm dịch
// theo bảng serverErrors (src/i18n/server-errors.ts) → mọi chỗ gọi actionErrorMessage hiện câu đúng ngôn ngữ, không phải sửa
// từng màn. Chưa đăng ký (server, test) → giữ nguyên câu.
type Localizer = (text: string) => string;
let localizer: Localizer | null = null;

/** Đăng ký / gỡ hàm dịch câu lỗi (chỉ ServerErrorLocalizer gọi). */
export function setActionErrorLocalizer(fn: Localizer | null): void {
  localizer = fn;
}

/** Câu lỗi server (ném hoặc trả về dạng dữ liệu) theo ngôn ngữ giao diện; câu không có trong bảng giữ nguyên. */
export function localizeActionText(text: string): string {
  return localizer && text ? localizer(text) : text;
}

/** Câu báo mất mạng chung (OGS-74 / UX-05) — form giữ nguyên chữ đã nhập, bấm gửi lại là gửi 1 lần. */
export const NETWORK_ERROR_MESSAGE = "Không có kết nối, thử lại";

// Câu trình duyệt báo khi không gọi được server (mất mạng, server sập giữa chừng): Chrome / Edge, Firefox, Safari.
const NETWORK_ERROR_HINTS = ["failed to fetch", "networkerror", "load failed", "network request failed", "fetch failed"];

/**
 * Lỗi do không gọi được server (mất mạng / đứt kết nối) — câu gốc là tiếng Anh của trình duyệt, không được hiện cho người dùng.
 * Dùng để báo "kiểm tra mạng rồi thử lại" thay vì câu chung.
 */
export function isNetworkError(err: unknown): boolean {
  if (!err || typeof err !== "object" || isActionError(err)) return false;
  const message = (err as { message?: unknown }).message;
  if (typeof message !== "string") return false;
  const lower = message.toLowerCase();
  return NETWORK_ERROR_HINTS.some((hint) => lower.includes(hint));
}

/** Câu báo lỗi để hiện cho người dùng từ lỗi bắt được khi gọi server action (dev lẫn production). */
export function actionErrorMessage(err: unknown, fallback: string = DEFAULT_FALLBACK): string {
  return localizeActionText(rawActionErrorMessage(err, fallback));
}

/**
 * Câu gốc server ném (chưa dịch) — chỉ để code so với hằng câu lỗi (vd HR_MSG.codeTaken); hiện cho người dùng thì dùng
 * actionErrorMessage (đã theo ngôn ngữ giao diện).
 */
export function actionErrorSource(err: unknown, fallback: string = ""): string {
  return rawActionErrorMessage(err, fallback);
}

function rawActionErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === "string") return err || fallback;
  if (!err || typeof err !== "object") return fallback;
  // Lỗi mạng: câu tiếng Anh của trình duyệt ("Failed to fetch") không lọt ra màn hình — câu chung "Không có kết nối, thử lại"
  // (OGS-74 / UX-05) để mọi màn báo mất mạng giống nhau.
  if (isNetworkError(err)) return NETWORK_ERROR_MESSAGE;
  const digest = (err as { digest?: unknown }).digest;
  if (typeof digest === "string" && digest.startsWith(PREFIX)) {
    try {
      // Next có thể nối "@E<code>" vào digest — base64url không chứa "@".
      return decode(digest.slice(PREFIX.length).split("@")[0]) || fallback;
    } catch {
      // digest hỏng → dùng message / câu dự phòng
    }
  }
  const message = (err as { message?: unknown }).message;
  if (typeof message === "string" && message && !message.includes(MASKED_HINT)) return message;
  return fallback;
}
