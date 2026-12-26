import { fitWithinPixels, jpegNameFor } from "@/lib/editor-upload-model";

// Đổi ảnh HEIC / HEIF sang JPEG ngay trên trình duyệt (OGS-296) — chỉ dùng thứ trình duyệt có sẵn (createImageBitmap / <img> + canvas),
// không thêm thư viện. Safari (iPhone, Mac) đọc được HEIC nên đổi được; trình duyệt không đọc được (Chrome máy tính…) → null, nơi gọi
// giữ file gốc (chip 📎) và báo người dùng. Không nén thêm: JPEG chất lượng cao; chỉ thu nhỏ khi ảnh vượt giới hạn canvas của Safari.

const JPEG_QUALITY = 0.92;

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decodeWithImageElement(file: File): Promise<DecodedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Một số bản Safari đọc HEIC qua <img> nhưng không qua createImageBitmap → thử tiếp bằng <img>.
    }
  }
  return decodeWithImageElement(file);
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}

/** Ảnh HEIC → File JPEG cùng tên (đuôi .jpg); không đọc / không đổi được → null (không ném lỗi). */
export async function heicToJpeg(file: File): Promise<File | null> {
  if (typeof document === "undefined") return null;
  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImage(file);
    if (!decoded.width || !decoded.height) return null;
    const { width, height } = fitWithinPixels(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(decoded.source, 0, 0, width, height);
    const blob = await canvasToJpeg(canvas);
    if (!blob || blob.size === 0 || blob.type !== "image/jpeg") return null;
    return new File([blob], jpegNameFor(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } catch {
    return null;
  } finally {
    decoded?.release();
  }
}
