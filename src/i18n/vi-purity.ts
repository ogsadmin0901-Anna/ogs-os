// Kiểm bản VI không lẫn chữ tiếng Anh (OGS-73 AC2, OGS-234). THUẦN — test: vi-purity.test.ts chạy trên mọi bộ chữ (dictionaries.ts:
// messages/vi.json + các bộ từ điển riêng).
//
// Cách nhận diện 1 từ là tiếng Anh: từ toàn chữ cái ASCII, không phải mã / viết tắt (toàn chữ HOA, có số), không thuộc danh sách
// giữ nguyên (thương hiệu, thuật ngữ bảng thuật ngữ giữ tiếng Anh, giá trị danh mục chuẩn), và KHÔNG ghép được thành một âm tiết
// tiếng Việt viết không dấu (vd "cho", "theo", "nhanh" là tiếng Việt; "Backlog", "Description", "High" thì không).
// Chữ có dấu tiếng Việt luôn coi là tiếng Việt.

import { VI_CHARS } from "./hardcoded-scan";

/**
 * Từ / cụm giữ nguyên tiếng Anh trong bản VI — OGS-234 (Anna 24/12: "VI không còn chữ tiếng Anh") chỉ còn 3 nhóm, so không phân biệt
 * hoa thường. Mọi chữ khác đều dịch, kể cả chữ các việc trước từng giữ (tab Tài chính / Nhân sự / Company Hub, Live, Board, Admin,
 * trường Brief, tên 4 Không gian, Deal / Pipeline / Brief / Check IN/OUT). Thêm vào đây phải thuộc 1 trong 3 nhóm.
 * Tên cột / tên tab của file Excel FO / HR Master mà khách nhập: VI_EXCEL_KEEP_PHRASES (dưới).
 */
export const VI_KEEP_PHRASES: readonly string[] = [
  // 1. Tên riêng / thương hiệu / sản phẩm (CEO, OT, PIC… viết hoa toàn bộ là mã — tự bỏ qua)
  "Ogs OS",
  "OGS OS",
  "Ogs",
  "Company Hub",
  "Chat",
  "Agent Hub",
  "Agent Dev",
  "Agent PO",
  "Agent Review",
  "Agent Tester",
  "Google Maps",
  "Google Sheets",
  "Google Sheet",
  "Google Slides",
  "Google Drive",
  "Google Calendar",
  "Google Meet",
  // OGS-372: tên lịch phụ Ogs OS tạo trên Google của mỗi người (Anna chốt 29/12).
  "OGS Meeting",
  "Google Docs",
  "Google",
  "Gmail",
  "YouTube",
  "GitHub",
  "Apple",
  "Claude",
  "Excel",
  "PowerPoint",
  "Word",
  "Markdown",
  "Notion",
  "Jira",
  "Cloudflare",
  "Firebase",
  "Android",
  "iPhone",
  "iPad",
  "Safari",
  "Chrome",
  "Edge",
  "Firefox",
  "Zalo",
  "Zalo Mini App",
  "Facebook",
  "Instagram",
  "TikTok Shop",
  "TikTok",
  "Shopee",
  "Lazada",
  "Telegram",
  "Slack",
  "Arena Open",
  "Arena",
  // Tên riêng space việc chung "General" (OGS-355 — Anna chốt 29/12: chip, bộ lọc, màn hình đều ghi General)
  "General",
  // Tên phương pháp (loại không gian Scrum)
  "Scrum",
  // 2. Từ mượn quen dùng trong tiếng Việt công sở (spec OGS-234 mục 2). "tab", "menu", "video", "logo", "web": chính spec / Mockup
  // dùng trong câu tiếng Việt ("các tab", "menu Tài khoản") — ghi rõ "Giữ" trong bảng chữ để Anna gạch nếu muốn dịch.
  "Agent",
  "Link",
  "File",
  "Email",
  "Sprint",
  "tab",
  "menu",
  "video",
  "logo",
  "web",
  // 3. Kỹ thuật: phím, định dạng file, ký hiệu, viết tắt tiếng Việt
  "Ctrl",
  "Cmd",
  "Shift",
  "Enter",
  "Esc",
  "xlsx",
  "xls",
  "csv",
  "pdf",
  "docx",
  "pptx",
  "md",
  "zip",
  "WebP",
  "png",
  "jpg",
  "jpeg",
  "html",
  // Ký hiệu kiểu trường chữ (Aa) / viết tắt tiếng Việt ("vd"; "tr" = triệu trên trục biểu đồ tiền gọn 1,5tr)
  "Aa",
  "vd",
  "tr",
];

/**
 * Tên file / tên tab / tên cột / dòng của file Excel mà khách nhập (FO "03. OGS_FIN_Operations_Master", HR Master, SALES Master,
 * file mẫu mục tiêu) — phải khớp đúng chữ trong file nên giữ nguyên (spec OGS-234 mục 2).
 */
export const VI_EXCEL_KEEP_PHRASES: readonly string[] = [
  // Tên file / tab trong file
  "HR Master",
  "SALES Master",
  "SALES Sheet",
  "FIN Operations Master",
  "FIN Operations",
  "OGS_FIN_Operations_Master",
  "Customer & Deal Reference",
  "Sale Funnel",
  "tab 04 Attendance",
  "04 Attendance",
  "05 Timesheet Import",
  // OGS-249: sheet 03 của file FO (Nhập Excel hóa đơn) + cột mã hóa đơn
  "sheet 03 Revenue & Invoice",
  "Invoice_ID",
  // OGS-439: cột ngày / tiền thu của sheet 03 (cảnh báo Nhập Excel hóa đơn — chữ đúng như file FO)
  "Collected Amount",
  "Collected Date",
  "Invoice Date",
  "Due Date",
  // Cột file FO (Nhập Thu / Nhập Chi / Xuất Excel; bảng MAT của đối soát ngân hàng)
  "Account_Code",
  "Sub-category",
  "Match_ID",
  "Bank_Txn_ID",
  "Doc_ID",
  // OGS-250: sheet 05 / 06 của file FO (Nhập sao kê Excel, Đối soát ngân hàng) — tên cột giữ nguyên như sheet
  "sheet 05 Bank Transactions",
  "Transaction Date",
  "Money In",
  "Money Out",
  "Doc Type",
  "Amount matched",
  "Opening",
  // OGS-395: Nhập từ Sheet / Xuất Excel (FO) — tên sheet + cột bảng B của sheet 06 giữ nguyên như file FO
  "05 Bank Transactions",
  "06 Bank Reconciliation",
  "Closing",
  // OGS-250: dòng P&L theo Mockup / sheet 08 (Anna chốt 24/12 17:59) — chữ giữ nguyên như sheet
  "không gồm delivery",
  "kỳ đã Paid",
  // Cột file HR Master / SALES Master
  "Emp_ID",
  "Customer_ID",
  "Project_ID",
  // 2 dòng của file mẫu mục tiêu (OGS-213)
  "Target GMV",
  "Target NMV",
];

/** Từ ASCII có thể là âm tiết tiếng Việt không dấu. Âm đầu + vần (vần đã bỏ dấu, ư→u, ơ→o, â/ă→a, ê→e, ô→o). */
const ONSET = "(?:ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|b|c|d|g|h|k|l|m|n|p|r|s|t|v|x)?";
const RHYME =
  "(?:a|ac|ach|ai|am|an|ang|anh|ao|ap|at|au|ay|e|ec|em|en|eng|eo|ep|et|eu|i|ia|ich|iec|iem|ien|iep|iet|ieu|im|in|inh|ip|it|iu|" +
  "o|oa|oac|oach|oai|oam|oan|oang|oanh|oao|oap|oat|oay|oc|oe|oen|oeo|oet|oi|om|on|ong|ooc|oong|op|ot|ou|" +
  "u|ua|uan|uang|uat|uay|uc|ue|uech|uen|uenh|uet|ui|um|un|ung|uo|uoc|uoi|uom|uon|uong|uop|uot|uou|up|ut|uu|uy|uya|uych|uyen|uyet|uynh|uyt|uyu|" +
  "y|yen|yet|yeu)";
const VI_SYLLABLE = new RegExp(`^${ONSET}${RHYME}$`);

/** Từ ASCII này ghép được thành âm tiết tiếng Việt không dấu (vd "cho", "theo", "nhanh"). */
export function isVietnameseAsciiSyllable(word: string): boolean {
  return VI_SYLLABLE.test(word.toLowerCase());
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function keepRegex(phrases: readonly string[]): RegExp {
  return new RegExp(
    `(^|[^\\p{L}])(${[...phrases].sort((a, b) => b.length - a.length).map(escapeRe).join("|")})(?:s|es)?(?=$|[^\\p{L}])`,
    "giu",
  );
}

const KEEP_RE = keepRegex([...VI_KEEP_PHRASES, ...VI_EXCEL_KEEP_PHRASES]);

/** Bỏ cú pháp ICU (tên biến, plural / select, thẻ <b>) — chỉ giữ chữ hiển thị. */
export function stripIcu(text: string): string {
  return (
    text
      // địa chỉ web / tên miền / đường dẫn ví dụ
      .replace(/https?:\/\/\S*/g, " ")
      .replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:vn|com|net|io|org|app)\b\S*/g, " ")
      // đường dẫn trang trong app (vd /goals)
      .replace(/(^|\s)\/[a-z][\w/-]*/g, "$1 ")
      // thẻ rich text <b>…</b>
      .replace(/<\/?[A-Za-z][\w-]*\s*\/?>/g, " ")
      // {count, plural, …} / {kind, select, …} → giữ phần chữ trong các nhánh
      .replace(/\{\s*\w+\s*,\s*(?:plural|select|selectordinal)\s*,/g, "{")
      .replace(/(?:=\d+|\b(?:zero|one|two|few|many|other|true|false))\s*\{/g, "{")
      // {name} / {n, number} / {d, date, short}
      .replace(/\{\s*\w+\s*(?:,\s*\w+\s*(?:,\s*[^{}]*)?)?\}/g, " ")
      .replace(/[{}#]/g, " ")
  );
}

/**
 * Từ tiếng Anh thường gặp nhưng trùng một âm tiết tiếng Việt viết không dấu ("No sprint", "to", "To do" lọt qua OGS-130 lượt 3).
 * Chỉ bắt khi cả câu VI không có chữ có dấu nào — câu có dấu thì "to" / "no" / "do" là tiếng Việt (to, no, do).
 * Không thêm từ hay đứng một mình trong câu VI không dấu (cao, mai, xong, theo, ten@…).
 */
export const EN_FALSE_FRIENDS: ReadonlySet<string> = new Set([
  "no", "to", "the", "do", "in", "on", "by", "me", "my", "up", "at", "be", "he", "it", "so", "go", "set", "get",
]);

/** Các từ tiếng Anh còn trong 1 câu của bản VI (đã bỏ cụm giữ nguyên, mã, viết tắt). */
export function englishWordsInVi(text: string): string[] {
  const s = stripIcu(text).replace(KEEP_RE, "$1 ");
  const asciiOnly = !VI_CHARS.test(s);
  const out: string[] = [];
  for (const token of s.split(/[^\p{L}\p{N}'’-]+/u)) {
    for (const word of token.split(/[-'’]/)) {
      if (word.length < 2) continue;
      if (VI_CHARS.test(word) || /[^A-Za-z]/.test(word)) continue; // có dấu / số / ký tự khác → không phải từ tiếng Anh
      if (/^[A-Z]{2,}s?$/.test(word)) continue; // mã / viết tắt: PIC, CUS, KPI, URLs
      if (/^[A-Z][a-z]?[A-Z]/.test(word)) continue; // dạng mã hỗn hợp: PDFs, iOS
      if (isVietnameseAsciiSyllable(word) && !(asciiOnly && EN_FALSE_FRIENDS.has(word.toLowerCase()))) continue;
      out.push(word);
    }
  }
  return out;
}

export type MessageTree = { [k: string]: string | MessageTree };

/** Duyệt cây message → các khoá có giá trị VI còn từ tiếng Anh. */
export function findEnglishInVi(tree: MessageTree, prefix = ""): { key: string; value: string; words: string[] }[] {
  const out: { key: string; value: string; words: string[] }[] = [];
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      const words = englishWordsInVi(v);
      if (words.length) out.push({ key, value: v, words });
    } else out.push(...findEnglishInVi(v, key));
  }
  return out;
}
