// Bộ nhớ công ty — kiểu dữ liệu giữa server action (src/actions/corp-memory.ts) và giao diện (src/components/corp-memory/).

export interface MemoryFileListItem {
  id: string;
  folderId: string;
  name: string;
  summary: string;
  source: string;
  /** File tự nạp (Họp / Check-in / Bài học / File plan) — không sửa / đổi tên. */
  readOnly: boolean;
  updatedAt: string;
  updatedByName: string | null;
}

export interface MemoryFileDetail extends MemoryFileListItem {
  path: string;
  contentMd: string;
  createdAt: string;
}

export interface MemorySearchHit extends MemoryFileListItem {
  path: string;
  /** Đoạn quanh chữ khớp trong nội dung (null = chỉ khớp tên). */
  snippet: string | null;
}

export interface MemoryVersionItem {
  id: string;
  name: string;
  note: string | null;
  createdAt: string;
  /** null = hệ thống nạp tự động. */
  createdByName: string | null;
}

export interface MemoryVersionDetail extends MemoryVersionItem {
  contentMd: string;
}
