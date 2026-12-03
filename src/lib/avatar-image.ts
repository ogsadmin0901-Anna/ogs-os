import { AVATAR_MAX_BYTES, AVATAR_QUALITY, AVATAR_SIZE_PX } from "@/lib/user-profile";

// Cắt + nén ảnh đại diện trên trình duyệt: khung vuông (kéo để căn, thanh trượt để phóng to) → canvas 512×512 → WebP 0.85
// (JPEG nếu trình duyệt không mã hoá được WebP). Phần hình học là hàm thuần (test được), phần canvas chỉ chạy trên client.

export interface CropOffset {
  x: number;
  y: number;
}

export interface CropGeometry {
  /** Kích thước gốc của ảnh (px, đã xoay theo EXIF). */
  naturalWidth: number;
  naturalHeight: number;
  /** Cạnh khung cắt hiển thị (px CSS). */
  viewport: number;
  /** ≥ 1: 1 = ảnh vừa phủ kín khung. */
  zoom: number;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 3;

/** Tỉ lệ hiển thị (px CSS / px ảnh) với zoom hiện tại; zoom 1 = cạnh ngắn của ảnh vừa bằng khung. */
export function displayScale(g: CropGeometry): number {
  return (g.viewport / Math.min(g.naturalWidth, g.naturalHeight)) * g.zoom;
}

/** Giữ ảnh luôn phủ kín khung (không lộ nền trống). */
export function clampOffset(g: CropGeometry, offset: CropOffset): CropOffset {
  const scale = displayScale(g);
  const minX = g.viewport - g.naturalWidth * scale;
  const minY = g.viewport - g.naturalHeight * scale;
  return { x: Math.min(0, Math.max(minX, offset.x)), y: Math.min(0, Math.max(minY, offset.y)) };
}

/** Vị trí ban đầu: ảnh nằm giữa khung. */
export function centeredOffset(g: CropGeometry): CropOffset {
  const scale = displayScale(g);
  return { x: (g.viewport - g.naturalWidth * scale) / 2, y: (g.viewport - g.naturalHeight * scale) / 2 };
}

/** Đổi zoom nhưng giữ nguyên điểm ảnh đang ở tâm khung. */
export function zoomAroundCenter(g: CropGeometry, offset: CropOffset, nextZoom: number): CropOffset {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoom));
  const prevScale = displayScale(g);
  const nextGeometry = { ...g, zoom };
  const nextScale = displayScale(nextGeometry);
  const half = g.viewport / 2;
  const centerX = (half - offset.x) / prevScale;
  const centerY = (half - offset.y) / prevScale;
  return clampOffset(nextGeometry, { x: half - centerX * nextScale, y: half - centerY * nextScale });
}

/** Vùng ảnh gốc (px) nằm trong khung → nguồn cho drawImage. */
export function sourceRect(g: CropGeometry, offset: CropOffset): { sx: number; sy: number; size: number } {
  const scale = displayScale(g);
  const size = Math.min(g.viewport / scale, g.naturalWidth, g.naturalHeight);
  const sx = Math.min(Math.max(0, -offset.x / scale), g.naturalWidth - size);
  const sy = Math.min(Math.max(0, -offset.y / scale), g.naturalHeight - size);
  return { sx, sy, size };
}

// ---------- Canvas (chỉ client) ----------

export const AVATAR_DECODE_ERROR = "Không đọc được ảnh này — hãy chọn ảnh JPG, PNG hoặc WebP khác";
export const AVATAR_ENCODE_ERROR = "Không xử lý được ảnh trên trình duyệt này";
export const AVATAR_OUTPUT_SIZE_ERROR = "Ảnh sau khi nén vẫn vượt 2MB";

/** Giải mã ảnh từ File (ảnh xoay theo EXIF như <img>). Gọi `revoke()` khi không dùng nữa. */
export async function loadImageFile(file: Blob): Promise<{ image: HTMLImageElement; url: string; revoke: () => void }> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error(AVATAR_DECODE_ERROR);
  }
  if (!image.naturalWidth || !image.naturalHeight) {
    URL.revokeObjectURL(url);
    throw new Error(AVATAR_DECODE_ERROR);
  }
  return { image, url, revoke: () => URL.revokeObjectURL(url) };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, AVATAR_QUALITY));
}

export interface EncodedAvatar {
  blob: Blob;
  /** Tên file gửi lên route (đuôi quyết định Content-Type phía server). */
  fileName: string;
}

/** Vẽ vùng cắt lên canvas 512×512 (nền trắng) → WebP; trình duyệt không hỗ trợ WebP (trả PNG) → JPEG. */
export async function encodeAvatar(image: HTMLImageElement, g: CropGeometry, offset: CropOffset): Promise<EncodedAvatar> {
  const canvas = document.createElement("canvas");
  canvas.width = AVATAR_SIZE_PX;
  canvas.height = AVATAR_SIZE_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(AVATAR_ENCODE_ERROR);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const { sx, sy, size } = sourceRect(g, offset);
  ctx.drawImage(image, sx, sy, size, size, 0, 0, AVATAR_SIZE_PX, AVATAR_SIZE_PX);

  const webp = await canvasToBlob(canvas, "image/webp");
  const encoded: EncodedAvatar | null =
    webp?.type === "image/webp"
      ? { blob: webp, fileName: "avatar.webp" }
      : await canvasToBlob(canvas, "image/jpeg").then((jpeg) => (jpeg ? { blob: jpeg, fileName: "avatar.jpg" } : null));
  if (!encoded) throw new Error(AVATAR_ENCODE_ERROR);
  if (encoded.blob.size > AVATAR_MAX_BYTES) throw new Error(AVATAR_OUTPUT_SIZE_ERROR);
  return encoded;
}
