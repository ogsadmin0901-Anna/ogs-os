// OGS-372 — nội dung event Google mà KHÁCH NGOÀI nhìn thấy (THUẦN, dùng chung form xem trước + máy chủ dựng event — 1 hàm nên "xem trước"
// đúng bằng "gửi đi"). Test: meeting-guest-preview.test.ts.
//  - Mô tả event = Agenda. Cuộc họp CÓ khách ngoài → che số tiền trong Agenda (•••), không kèm link Ogs OS (đường nội bộ). Không bao giờ
//    gửi Working link, Không gian / Khách / Nhãn / Dự án (ghi chú nội bộ) lên Google.
//  - Cuộc họp chỉ có người OGS → Agenda nguyên văn + dòng "Mở trên Ogs OS: <link>".

/** Dấu thay số tiền trong mô tả gửi khách ngoài. */
export const MONEY_MASK = "•••";
/** Dòng cuối mô tả (cuộc họp không có khách ngoài) — đọc ngược từ Google thì bỏ dòng này. */
export const OS_LINK_PREFIX = "Mở trên Ogs OS: "; // i18n-ignore — chữ trong mô tả event Google (dữ liệu gửi đi)

const NUM = String.raw`\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?`;
const UNIT = String.raw`(?:vnđ|vnd|đồng|đ|₫|usd|us\$|eur|€|£|¥|triệu|trieu|tr|tỷ|tỉ|ty|nghìn|ngàn|ngan|nghin|k|m|b|%)`;
// Số + đơn vị tiền ("50tr", "1.200.000 đ", "3 tỷ", "15%") · ký hiệu / mã tiền + số ("$1,200", "VND 500.000") · số có ≥ 2 nhóm nghìn ("1.000.000").
const MONEY_PATTERNS = [
  new RegExp(String.raw`(?<![\p{L}\d])${NUM}\s?${UNIT}(?![\p{L}\d])`, "giu"),
  new RegExp(String.raw`(?:[$€£¥₫]|\b(?:usd|vnd|vnđ|eur)\b)\s?${NUM}`, "giu"),
  new RegExp(String.raw`(?<![\p{L}\d])\d{1,3}(?:[.,]\d{3}){2,}(?:[.,]\d+)?(?![\p{L}\d])`, "gu"),
];

/** Che số tiền / tỉ lệ trong chữ (giữ nguyên phần còn lại). */
export function maskFinancial(text: string): string {
  let out = text;
  for (const re of MONEY_PATTERNS) out = out.replace(re, MONEY_MASK);
  return out;
}

/** Chữ có số tiền / tỉ lệ (sẽ bị che nếu đi qua maskFinancial). */
export const hasMoney = (text: string): boolean => maskFinancial(text) !== text;

/** Mô tả event Google của cuộc họp. */
export function eventDescription(input: { agenda: string | null; qmsUrl: string | null; hasGuests: boolean }): string {
  const agenda = input.agenda?.trim() ?? "";
  if (input.hasGuests) return maskFinancial(agenda);
  return [agenda, input.qmsUrl ? `${OS_LINK_PREFIX}${input.qmsUrl}` : ""].filter(Boolean).join("\n\n");
}

/** Mô tả gửi Google bị che số (cuộc họp có khách ngoài và Agenda có số tiền) → mô tả trên Google KHÔNG phải Agenda thật. */
export function agendaMasked(input: { agenda: string | null; hasGuests: boolean }): boolean {
  const agenda = input.agenda?.trim() ?? "";
  return input.hasGuests && hasMoney(agenda);
}

/** Mô tả đọc từ Google → Agenda của Ogs OS: bỏ HTML đơn giản (Google Calendar web hay lưu <br>) và dòng "Mở trên Ogs OS" cuối. */
export function agendaFromDescription(description: string): string {
  const text = description
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  const lines = text.split("\n");
  while (lines.length > 0 && (lines[lines.length - 1].trim() === "" || lines[lines.length - 1].startsWith(OS_LINK_PREFIX))) lines.pop();
  return lines.join("\n").trim();
}

export interface GuestPreviewInput {
  title: string;
  agenda: string | null;
  mode: "ONLINE" | "OFFLINE";
  /** Link họp (Online) / địa điểm (Offline) người dùng nhập. */
  location: string | null;
  /** Link Google Meet đã có (sửa cuộc họp); null = Google tạo khi lưu. */
  meetUrl: string | null;
}

export interface GuestPreview {
  title: string;
  /** Mô tả công khai (đã che số tiền). */
  description: string;
  /** Link họp gửi khách (link nhập tay, không thì Meet đã có); null + `meetPending` = Google tạo link Meet khi lưu. */
  link: string | null;
  meetPending: boolean;
  /** Địa điểm (Offline). */
  place: string | null;
  /** Tiêu đề / địa điểm có số tiền — 2 trường này gửi nguyên văn (không che) → khung xem trước cảnh báo trước khi lưu. */
  moneyExposed: boolean;
}

const isHttp = (value: string) => /^https?:\/\/\S+$/i.test(value);

/** Khung "Khách ngoài sẽ thấy" — đúng các trường đẩy lên Google khi cuộc họp có khách ngoài. */
export function guestPreview(input: GuestPreviewInput): GuestPreview {
  const location = input.location?.trim() || null;
  const typedLink = location && isHttp(location) ? location : null;
  const link = input.mode === "ONLINE" ? (typedLink ?? input.meetUrl) : null;
  const title = input.title.trim();
  const place = input.mode === "OFFLINE" ? location : null;
  return {
    title,
    description: eventDescription({ agenda: input.agenda, qmsUrl: null, hasGuests: true }),
    link,
    meetPending: input.mode === "ONLINE" && !link,
    place,
    moneyExposed: hasMoney(title) || (place !== null && hasMoney(place)),
  };
}
