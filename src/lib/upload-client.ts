// Tải file lên /api/upload* từ client. Mỗi upload phải kèm id thực thể đích (route trả 400 nếu thiếu, 403 nếu không có
// quyền sửa thực thể đó). Lỗi → ném Error mang câu báo của server (`{ error }`), để caller hiện bằng
// `toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE))`.

const UPLOAD_ROUTES = {
  workItem: { url: "/api/upload-work-item", field: "workItemId" },
  bug: { url: "/api/upload", field: "bugId" },
  testCase: { url: "/api/upload-testcase", field: "testCaseId" },
  goal: { url: "/api/upload-goal", field: "goalId" },
  // Ảnh / tệp trong mô tả phản hồi (bảng Feedback) — tải được khi phản hồi chưa tạo: entityId = "draft", file thuộc người đăng nhập.
  feedback: { url: "/api/upload-feedback", field: "draft" },
  // Ảnh đại diện: entityId = id của CHÍNH người đăng nhập; route lưu luôn User.avatarUrl.
  avatar: { url: "/api/upload-avatar", field: "userId" },
  // Báo cáo ngày: entityId = ngày (yyyy-mm-dd) — file luôn thuộc báo cáo của CHÍNH người đăng nhập.
  dailyReport: { url: "/api/upload-daily", field: "date" },
  // Ảnh / video chèn trong "Mô tả chi tiết" của hàng hoá (không vào bộ ảnh sản phẩm).
  sku: { url: "/api/upload-sku-content", field: "skuId" },
  // Logo club đối tác: route lưu luôn RetailClub.logoUrl (xoá logo cũ).
  retailClubLogo: { url: "/api/upload-retail-club-logo", field: "clubId" },
  // Ảnh / clip của 1 bài Facebook (trang Marketing của dự án): route ghi luôn vào bài (thay media cũ).
  marketingPost: { url: "/api/upload-marketing-media", field: "postId" },
  // Ảnh / clip vào thư viện marketing dùng chung (/marketing): entityId = "new" — route tạo id + ghi dòng thư viện.
  marketingLibrary: { url: "/api/upload-marketing-library", field: "libraryId" },
  // File đính kèm hợp đồng NV (Nhân sự — OGS-13, chỉ hr.manage): route lưu luôn vào hợp đồng.
  hrContract: { url: "/api/upload-hr-contract", field: "contractId" },
  // File đính kèm Company Hub (OGS-99, chỉ companyHub.manage): entityId = "draft" — tải được khi dòng chưa tạo, lưu form mới gắn.
  companyHub: { url: "/api/upload-company-hub", field: "draft" },
} as const;

export type UploadTargetKind = keyof typeof UPLOAD_ROUTES;

/** Metadata route trả về khi upload thành công (xem UploadResult trong lib/upload-route). */
export interface UploadedFile {
  fileUrl: string;
  key: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export const UPLOAD_FAILED_MESSAGE = "Không tải lên được tệp";
const SESSION_EXPIRED_MESSAGE = "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại";
const FILE_TOO_LARGE_MESSAGE = "File quá lớn";
const NETWORK_ERROR_MESSAGE = "Không kết nối được máy chủ, vui lòng thử lại";

/** Câu báo lỗi từ response lỗi: ưu tiên `{ error }` của route; 401 / 413 (vd proxy trả HTML) có câu riêng. */
function errorMessageFor(status: number, body: unknown): string {
  if (status === 401) return SESSION_EXPIRED_MESSAGE;
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (typeof error === "string" && error.trim()) return error;
  return status === 413 ? FILE_TOO_LARGE_MESSAGE : UPLOAD_FAILED_MESSAGE;
}

async function uploadErrorMessage(res: Response): Promise<string> {
  return errorMessageFor(res.status, await res.json().catch(() => null));
}

function isUploadedFile(value: unknown): value is UploadedFile {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.fileUrl === "string" &&
    typeof v.key === "string" &&
    typeof v.fileName === "string" &&
    typeof v.fileSize === "number" &&
    typeof v.mimeType === "string"
  );
}

/**
 * Upload 1 file cho thực thể `entityId` (work item / bug / test case / goal) → metadata để action gắn file lưu DB.
 * `fileName` chỉ cần khi `file` là Blob (vd file Excel sinh ra trên trình duyệt).
 */
export async function uploadEntityFile(
  kind: UploadTargetKind,
  entityId: string,
  file: Blob,
  fileName?: string,
): Promise<UploadedFile> {
  if (!entityId) throw new Error(UPLOAD_FAILED_MESSAGE);
  const { url, field } = UPLOAD_ROUTES[kind];
  const formData = new FormData();
  formData.append(field, entityId);
  if (fileName === undefined) formData.append("file", file);
  else formData.append("file", file, fileName);

  let res: Response;
  try {
    res = await fetch(url, { method: "POST", body: formData });
  } catch {
    throw new Error(NETWORK_ERROR_MESSAGE);
  }
  if (!res.ok) throw new Error(await uploadErrorMessage(res));

  const data: unknown = await res.json().catch(() => null);
  if (!isUploadedFile(data)) throw new Error(UPLOAD_FAILED_MESSAGE);
  return data;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Như uploadEntityFile nhưng báo tiến độ gửi (`onProgress(0..1)`) — dùng XMLHttpRequest vì fetch không có upload
 * progress. Cùng route, cùng kiểm quyền / giới hạn phía server; lỗi ném Error mang câu báo của server.
 */
export function uploadEntityFileWithProgress(
  kind: UploadTargetKind,
  entityId: string,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    if (!entityId) {
      reject(new Error(UPLOAD_FAILED_MESSAGE));
      return;
    }
    const { url, field } = UPLOAD_ROUTES[kind];
    const formData = new FormData();
    formData.append(field, entityId);
    formData.append("file", file);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      const body = parseJson(xhr.responseText);
      if (xhr.status < 200 || xhr.status >= 300) reject(new Error(errorMessageFor(xhr.status, body)));
      else if (!isUploadedFile(body)) reject(new Error(UPLOAD_FAILED_MESSAGE));
      else resolve(body);
    };
    xhr.onerror = () => reject(new Error(NETWORK_ERROR_MESSAGE));
    xhr.onabort = () => reject(new Error(UPLOAD_FAILED_MESSAGE));
    xhr.send(formData);
  });
}
