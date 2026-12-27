// Danh sách đuôi file được tải lên (allow-list) theo từng route /api/upload*. THUẦN, không import thứ server-only → client
// dùng được để chặn sớm "sai loại" trước khi gửi (vd ô soạn thảo — lib/editor-upload-model). Server vẫn là nơi kiểm thật
// (lib/upload-route: đuôi + magic bytes).

export const IMAGE_TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
} as const;

export const DOCUMENT_TYPES = {
  pdf: "application/pdf",
  txt: "text/plain",
  log: "text/plain",
  csv: "text/csv",
  md: "text/markdown",
  json: "application/json",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
} as const;

export const ARCHIVE_TYPES = {
  zip: "application/zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  gz: "application/gzip",
} as const;

export const VIDEO_TYPES = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" } as const;

/** Đính kèm chung (work item, bug, goal): ảnh, tài liệu văn phòng / văn bản, file nén, video quay màn hình. */
export const ATTACHMENT_TYPES: Readonly<Record<string, string>> = { ...IMAGE_TYPES, ...DOCUMENT_TYPES, ...ARCHIVE_TYPES, ...VIDEO_TYPES };
/** Ảnh / clip của bài Facebook (trang Marketing của dự án) — 1 ảnh hoặc 1 clip / bài. */
export const MARKETING_MEDIA_TYPES: Readonly<Record<string, string>> = { ...IMAGE_TYPES, ...VIDEO_TYPES };

/** File của test case: bảng tính (import / editor) + tài liệu, ảnh minh hoạ. */
export const TEST_CASE_TYPES: Readonly<Record<string, string>> = {
  xlsx: DOCUMENT_TYPES.xlsx,
  xls: DOCUMENT_TYPES.xls,
  csv: DOCUMENT_TYPES.csv,
  pdf: DOCUMENT_TYPES.pdf,
  txt: DOCUMENT_TYPES.txt,
  doc: DOCUMENT_TYPES.doc,
  docx: DOCUMENT_TYPES.docx,
  png: IMAGE_TYPES.png,
  jpg: IMAGE_TYPES.jpg,
  jpeg: IMAGE_TYPES.jpeg,
  gif: IMAGE_TYPES.gif,
  webp: IMAGE_TYPES.webp,
};

/** Đính kèm báo cáo ngày (Calendar → Daily Report): ảnh + tài liệu văn phòng thường gặp + zip. */
export const DAILY_REPORT_TYPES: Readonly<Record<string, string>> = {
  png: IMAGE_TYPES.png,
  jpg: IMAGE_TYPES.jpg,
  jpeg: IMAGE_TYPES.jpeg,
  webp: IMAGE_TYPES.webp,
  gif: IMAGE_TYPES.gif,
  pdf: DOCUMENT_TYPES.pdf,
  doc: DOCUMENT_TYPES.doc,
  docx: DOCUMENT_TYPES.docx,
  xls: DOCUMENT_TYPES.xls,
  xlsx: DOCUMENT_TYPES.xlsx,
  ppt: DOCUMENT_TYPES.ppt,
  pptx: DOCUMENT_TYPES.pptx,
  txt: DOCUMENT_TYPES.txt,
  csv: DOCUMENT_TYPES.csv,
  zip: ARCHIVE_TYPES.zip,
};
