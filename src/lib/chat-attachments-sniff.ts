// Kiểm magic bytes của tệp chat (1KB đầu) theo Content-Type đã ép từ đuôi file. Thuần (không I/O) để test được.
// Kiểu không có chữ ký ổn định (txt, csv) không kiểm — các tệp đó luôn bị buộc tải về (Content-Disposition: attachment).

const SNIFF_BYTES = 1024;

function startsWith(head: Uint8Array, bytes: readonly number[], offset = 0): boolean {
  return bytes.every((b, i) => head[offset + i] === b);
}

function ascii(head: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...head.subarray(from, Math.min(to, head.length)));
}

const ZIP = (h: Uint8Array) => startsWith(h, [0x50, 0x4b, 0x03, 0x04]) || startsWith(h, [0x50, 0x4b, 0x05, 0x06]);
const OLE = (h: Uint8Array) => startsWith(h, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
/** HEIF/HEIC: hộp `ftyp` với brand họ HEIF. */
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
/** QuickTime: tệp .mov có thể mở đầu bằng `ftyp` (qt) hoặc các atom cổ điển. */
const QUICKTIME_ATOMS = new Set(["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"]);

const SIGNATURES: Readonly<Record<string, (head: Uint8Array) => boolean>> = {
  "image/png": (h) => startsWith(h, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "image/jpeg": (h) => startsWith(h, [0xff, 0xd8, 0xff]),
  "image/gif": (h) => ascii(h, 0, 6) === "GIF87a" || ascii(h, 0, 6) === "GIF89a",
  "image/webp": (h) => ascii(h, 0, 4) === "RIFF" && ascii(h, 8, 12) === "WEBP",
  "image/heic": (h) => ascii(h, 4, 8) === "ftyp" && HEIC_BRANDS.has(ascii(h, 8, 12)),
  "video/mp4": (h) => ascii(h, 4, 8) === "ftyp",
  "video/quicktime": (h) => QUICKTIME_ATOMS.has(ascii(h, 4, 8)),
  "video/webm": (h) => startsWith(h, [0x1a, 0x45, 0xdf, 0xa3]),
  "application/pdf": (h) => ascii(h, 0, SNIFF_BYTES).includes("%PDF-"),
  "application/zip": ZIP,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ZIP,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ZIP,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ZIP,
  "application/vnd.oasis.opendocument.text": ZIP,
  "application/vnd.oasis.opendocument.spreadsheet": ZIP,
  "application/vnd.oasis.opendocument.presentation": ZIP,
  "application/msword": OLE,
  "application/vnd.ms-excel": OLE,
  "application/vnd.ms-powerpoint": OLE,
};

/** Kiểu này có chữ ký để kiểm. */
export const hasSignature = (mime: string): boolean => mime in SIGNATURES;

/** Đầu tệp khớp chữ ký của `mime` (kiểu không có chữ ký → luôn true). */
export function matchesSignature(mime: string, head: Uint8Array): boolean {
  const check = SIGNATURES[mime];
  return check ? check(head) : true;
}

/** Câu lỗi nếu nội dung không khớp kiểu, null nếu khớp / không cần kiểm. `read` chỉ được gọi khi cần. */
export async function sniffMismatch(mime: string, read: () => Promise<Uint8Array>): Promise<string | null> {
  if (!hasSignature(mime)) return null;
  return matchesSignature(mime, await read()) ? null : "Nội dung tệp không khớp với định dạng";
}
