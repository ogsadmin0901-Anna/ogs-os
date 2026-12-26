// OGS-285 — nhãn ngắn của URL trong tab Working link (màn Khách hàng): thay chuỗi URL dài bằng icon + nhãn suy từ chính URL. THUẦN (server +
// client + test) — test: customer-working-link-kind-model.test.ts. Chỉ đổi HIỂN THỊ: URL lưu trong DB giữ nguyên, bấm nhãn mở đúng URL gốc.
//  - docs.google.com/presentation → Slides · /spreadsheets → Sheet · /document → Docs · drive.google.com → Drive · đường dẫn đuôi .pdf → PDF.
//  - Link khác → tên miền (bỏ "www."). URL lỗi (không phải http/https đầy đủ) → nguyên chuỗi rút gọn, không ném lỗi.
//  - Link Drive dạng /file/d/… của file Slides vẫn là "Drive" (PO chấp nhận — không đoán được loại file từ URL).

import { isHttpUrl } from "@/lib/crm/customer-working-link-model";

export type WorkingLinkKind = "slides" | "sheet" | "docs" | "drive" | "pdf" | "domain" | "invalid";

export interface WorkingLinkKindInfo {
  kind: WorkingLinkKind;
  /** Nhãn hiện thay URL (tên sản phẩm / tên miền / chuỗi rút gọn) — không dịch. */
  label: string;
}

/** Số ký tự tối đa của nhãn URL lỗi trước khi cắt "…". */
export const WORKING_LINK_LABEL_MAX = 32;

const KIND_LABEL: Readonly<Record<Exclude<WorkingLinkKind, "domain" | "invalid">, string>> = {
  slides: "Slides",
  sheet: "Sheet",
  docs: "Docs",
  drive: "Drive",
  pdf: "PDF",
};

const GOOGLE_DOCS_PATH: Readonly<Record<string, "slides" | "sheet" | "docs">> = {
  presentation: "slides",
  spreadsheets: "sheet",
  document: "docs",
};

/** Cắt chuỗi dài thành `max` ký tự + "…" (giữ nguyên chuỗi ngắn). */
export function shortenText(value: string, max = WORKING_LINK_LABEL_MAX): string {
  const s = value.trim();
  return s.length > max ? `${s.slice(0, Math.max(1, max - 1))}…` : s;
}

/** Đoạn đầu đường dẫn sau khi bỏ tiền tố tài khoản Google ("/u/0/…", "/a/<tên miền>/…"). */
function firstGooglePathSegment(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  let i = 0;
  while (i < parts.length - 1 && (parts[i] === "u" || parts[i] === "a")) i += 2;
  return parts[i] ?? "";
}

/** Loại link + nhãn ngắn suy từ URL. Không bao giờ ném lỗi. */
export function workingLinkKind(rawUrl: string): WorkingLinkKindInfo {
  const raw = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!raw || !isHttpUrl(raw)) return { kind: "invalid", label: shortenText(raw) };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { kind: "invalid", label: shortenText(raw) };
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  let path = u.pathname;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    // Giữ nguyên đường dẫn khi có ký tự % lỗi.
  }
  if (host === "docs.google.com") {
    const kind = GOOGLE_DOCS_PATH[firstGooglePathSegment(path).toLowerCase()];
    if (kind) return { kind, label: KIND_LABEL[kind] };
  }
  if (host === "drive.google.com") return { kind: "drive", label: KIND_LABEL.drive };
  if (/\.pdf$/i.test(path)) return { kind: "pdf", label: KIND_LABEL.pdf };
  return { kind: "domain", label: shortenText(host.replace(/^www\./, "")) };
}
