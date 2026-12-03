// I/O phía trình duyệt cho tệp chat: PUT thẳng lên R2 (presigned, có tiến độ, huỷ được) + đo kích thước ảnh / video.

/** Người dùng huỷ (gỡ tệp khỏi khay / rời kênh) — không phải lỗi để báo. */
export class UploadAbortedError extends Error {
  constructor() {
    super("Upload aborted");
    this.name = "UploadAbortedError";
  }
}

const OFFLINE_MESSAGE = "Mất kết nối mạng, vui lòng thử lại";
/**
 * XHR lỗi mạng khi vẫn online: thường là bucket R2 chưa bật CORS cho origin này (trình duyệt chặn preflight) — xem
 * docs/CHAT-ATTACHMENTS.md. Không phân biệt chắc chắn được với lỗi mạng chập chờn nên câu báo nêu cả hai.
 */
export const STORAGE_BLOCKED_MESSAGE =
  "Không tải được tệp lên kho lưu trữ. Nếu lỗi lặp lại: bucket R2 chưa cho phép tải lên trực tiếp từ địa chỉ này (thiếu cấu hình CORS) — báo quản trị viên.";

function statusMessage(status: number): string {
  if (status === 403) return "Liên kết tải lên đã hết hạn hoặc không khớp tệp, vui lòng thử lại";
  if (status === 400 || status === 413) return "Kho lưu trữ từ chối tệp này";
  return `Không tải được tệp lên (mã ${status}), vui lòng thử lại`;
}

export interface R2Upload {
  promise: Promise<void>;
  abort: () => void;
}

/** PUT `file` lên presigned URL với đúng các header đã ký. `onProgress` nhận 0..1. */
export function putFileToR2(url: string, file: Blob, headers: Record<string, string>, onProgress: (ratio: number) => void): R2Upload {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<void>((resolve, reject) => {
    xhr.open("PUT", url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(statusMessage(xhr.status))));
    xhr.onerror = () => {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (!offline) console.error("[chat-files] PUT lên R2 bị chặn / lỗi mạng (kiểm tra CORS của bucket):", new URL(url).host);
      reject(new Error(offline ? OFFLINE_MESSAGE : STORAGE_BLOCKED_MESSAGE));
    };
    xhr.onabort = () => reject(new UploadAbortedError());
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

export interface MediaInfo {
  width: number | null;
  height: number | null;
  durationSec: number | null;
}

export const NO_MEDIA_INFO: MediaInfo = { width: null, height: null, durationSec: null };
const PROBE_TIMEOUT_MS = 10_000;

const positiveInt = (n: number): number | null => (Number.isFinite(n) && n > 0 ? Math.round(n) : null);

/** Kích thước ảnh / kích thước + thời lượng video từ object URL (chỉ để hiển thị; lỗi → null). */
export function probeMedia(kind: "IMAGE" | "VIDEO", url: string): Promise<MediaInfo> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(NO_MEDIA_INFO), PROBE_TIMEOUT_MS);
    const done = (info: MediaInfo) => {
      clearTimeout(timer);
      resolve(info);
    };
    if (kind === "IMAGE") {
      const img = new Image();
      img.onload = () => done({ width: positiveInt(img.naturalWidth), height: positiveInt(img.naturalHeight), durationSec: null });
      img.onerror = () => done(NO_MEDIA_INFO);
      img.src = url;
      return;
    }
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration >= 0 ? video.duration : null;
      done({ width: positiveInt(video.videoWidth), height: positiveInt(video.videoHeight), durationSec: duration });
      video.removeAttribute("src");
      video.load();
    };
    video.onerror = () => done(NO_MEDIA_INFO);
    video.src = url;
  });
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Ảnh dán từ clipboard thường tên "image.png" → đặt tên có thời điểm để phân biệt. */
export function namePastedFile(file: File, index: number): File {
  if (file.name && file.name !== "image.png" && file.name !== "image.jpeg") return file;
  const d = new Date();
  const ext = file.type === "image/jpeg" ? "jpg" : (file.type.split("/")[1] ?? "png");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return new File([file], `anh-dan-${stamp}${index ? `-${index + 1}` : ""}.${ext}`, { type: file.type });
}
