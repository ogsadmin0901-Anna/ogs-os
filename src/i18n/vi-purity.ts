// Kiểm bản VI không lẫn chữ tiếng Anh (OGS-73 AC2). THUẦN — test: vi-purity.test.ts chạy trên messages/vi.json.
//
// Cách nhận diện 1 từ là tiếng Anh: từ toàn chữ cái ASCII, không phải mã / viết tắt (toàn chữ HOA, có số), không thuộc danh sách
// giữ nguyên (thương hiệu, thuật ngữ bảng thuật ngữ giữ tiếng Anh, giá trị danh mục chuẩn), và KHÔNG ghép được thành một âm tiết
// tiếng Việt viết không dấu (vd "cho", "theo", "nhanh" là tiếng Việt; "Backlog", "Description", "High" thì không).
// Chữ có dấu tiếng Việt luôn coi là tiếng Việt.

import { VI_CHARS } from "./hardcoded-scan";

/**
 * Từ / cụm giữ nguyên tiếng Anh trong bản VI: thương hiệu, sản phẩm, đơn vị, thuật ngữ bảng thuật ngữ giữ nguyên
 * (Data Hub, Company Hub, Commerce Operations, Chat), giá trị danh mục chuẩn 10.3, định dạng file. So không phân biệt hoa thường.
 */
export const VI_KEEP_PHRASES: readonly string[] = [
  // Thương hiệu / sản phẩm / tên riêng
  "Ogs OS",
  "OGS OS",
  "Ogs",
  "Data Hub",
  "Company Hub",
  "Commerce Operations",
  "Agent Hub",
  "Agent Dev",
  "Agent PO",
  "Agent Review",
  "Agent Tester",
  "Google Maps",
  "Meet",
  "Word",
  "Edge",
  "Arena Open",
  "Claude",
  "Google Sheet",
  "Google Slides",
  "Google Drive",
  "Google Calendar",
  "Google Meet",
  "Google",
  "GitHub",
  "Apple",
  // Tên agent + bảng điểm agent theo Đặc tả V6.3 (OGS-200 — chữ chốt trong spec: "Gửi brief này cho Proposal Agent soạn…")
  "Proposal Agent",
  "Agent Scorecard",
  // OGS-226 v2: tên vai "Sales & Operation" — Anna dặn dùng tạm khi chưa chốt tên tiếng Việt (PO đề xuất "Kinh doanh & Vận hành"). Anna
  // chốt tên VI → đổi khoá common.v63Nav.role.salesops trong vi.json và GỠ dòng này.
  "Sales & Operation",
  // Nút "Mở form đầy đủ" của form nhanh Việc mới (OGS-189 — chữ chốt trong spec)
  "Mở form đầy đủ",
  // Tên thẻ trong file Excel nhập khách / deal (dữ liệu nguồn, OGS-130)
  "Customer & Deal Reference",
  // Nguồn dữ liệu CRM cũ (OGS-130): file "Sale Funnel" xuất từ Jira — tên riêng của file nhập deal
  "Jira",
  "Sale Funnel",
  "Excel",
  "PowerPoint",
  "Markdown",
  "Cloudflare",
  "Android",
  "Safari",
  "Chrome",
  "Zalo",
  "Facebook",
  "TikTok",
  "TikTok Shop",
  "Shopee",
  "Lazada",
  "Telegram",
  "Slack",
  "Gmail",
  "YouTube",
  "Instagram",
  "Finance",
  // OGS-171: tên 4 Không gian của việc (Clients · Finance · People · Nội bộ) giữ nguyên theo spec
  "Clients",
  "People",
  // OGS-194: tên nút chấm công "Check IN" / "Check OUT" giữ nguyên theo spec (Mockup V6.3 màn W39)
  "Check IN",
  "Check OUT",
  // OGS-195: cấp duyệt OT "Chờ Manager duyệt" (trạng thái Anna chốt 21/12) và tên cột "Emp_ID" của tab 05 Timesheet Import (HR Master)
  "Manager",
  "Emp_ID",
  // OGS-193: tên file "HR Master" và tên tab trong file (04 Attendance, 05 Timesheet Import) — chữ chốt theo Mockup V6.3
  "HR Master",
  "tab 04 Attendance",
  "05 Timesheet Import",
  // Từ mượn quen dùng trong tiếng Việt công sở (bảng thuật ngữ giữ "Chat"; Agent / AI là tên tính năng)
  "Chat",
  "Agent",
  "Bot",
  "Email",
  "Website",
  "web",
  "Link",
  "File",
  "Online",
  "Offline",
  "Check-in",
  "Sprint",
  "Prompt",
  "Token",
  "Video",
  "Logo",
  "Demo",
  "Livestream",
  "Booking",
  "Emoji",
  // Loại không gian (SpaceType) — tên chế độ trên màn tạo không gian (OGS-130)
  "Scrum",
  // Tên tab "Daily" của space — người giao chốt giữ nguyên chữ (OGS-20, spec G1)
  "Daily",
  // Giá trị danh mục chuẩn 10.3 / thuật ngữ thương mại điện tử giữ nguyên
  "Seller",
  "Brand",
  "Affiliate",
  "Creator",
  "Ads",
  "Gross",
  "Net",
  "PMAX",
  // Thuật ngữ CRM anh Thiên An chốt 10/12 (OGS-113): "Deal" (bản ghi deal), "Pipeline" thay "Phễu bán hàng", "Nguồn lead".
  // OGS-142: nút tạo trong hồ sơ khách tạo Dự án (mã PRJ); bản ghi deal gọi là "Deal".
  "Deal",
  "Pipeline",
  "lead",
  // Khối "Brief khách hàng" + nút "Chuyển Notes vào Brief" (OGS-134, anh Thiên An chốt 11/12) — Notes = tên ô Notes cũ của khách
  "Brief",
  "Notes",
  // Nhãn "Freelancer" (OGS-145 — người giao chốt: avatar viền đứt + nhãn "Freelancer") — người ngoài, không có tài khoản
  "Freelancer",
  // OGS-213: chữ chốt trong spec — nút "Upload file mục tiêu", 2 dòng "Target GMV" / "Target NMV" của file mẫu, ô "NMV target" cũ của Deal
  "Upload",
  "Target GMV",
  "Target NMV",
  "NMV target",
  // Pipeline Stage / Ngành (danh mục chuẩn 10.3)
  "Pitching",
  "Dealing contract",
  "Sign off",
  "Pet Care",
  "Fashion",
  "Active",
  "Inactive",
  // Contract Status mặc định do PO chốt (OGS-69) — giá trị danh mục lưu trong DB, giữ nguyên chữ
  "Đang review HD",
  // Phím / trình duyệt / thiết bị / định dạng file
  "Ctrl",
  "Cmd",
  "Shift",
  "Enter",
  "Esc",
  "Tab",
  "Menu",
  "iPhone",
  "iPad",
  "Firefox",
  "Firebase",
  "Arena",
  "xlsx",
  "csv",
  "pdf",
  "docx",
  "md",
  "zip",
  "WebP",
  "png",
  "jpg",
  "jpeg",
  "html",
  // Ký hiệu kiểu trường chữ (Aa) / viết tắt tiếng Việt
  "Aa",
  "vd",
  // "tr" = triệu trên trục biểu đồ tiền gọn (1,5tr) — viết tắt tiếng Việt (OGS-130)
  "tr",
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

const KEEP_RE = keepRegex(VI_KEEP_PHRASES);

/**
 * OGS-226 (Anna 23/12 — một ngôn ngữ cho toàn app): khung app (menu trái, thanh dưới, menu Tài khoản, tiêu đề trang, đường dẫn trang)
 * Việt hoá hết, kể cả tên mục / tên vai. Các chữ này KHÔNG còn được giữ nguyên tiếng Anh trong các khoá đó (vẫn giữ ở phần còn lại của
 * app — vd tên 4 Không gian của việc Clients · Finance · People · Nội bộ của OGS-171).
 */
export const VI_MENU_NOT_KEPT: readonly string[] = ["Finance", "Clients", "People", "Commerce Operations", "Manager"];

/** Nhóm khoá của khung app — kiểm chặt hơn (VI_MENU_NOT_KEPT không được giữ). Test: vi-purity.test.ts. */
export const VI_MENU_PREFIXES: readonly string[] = [
  "common.v63Nav.",
  "common.nav.",
  "components.os.mobileTabBar.",
  "components.os.routeBanner.",
  "components.os.appHeader.",
  "components.accountMenu.",
  "components.sidebar.",
  "components.mobileNav.",
  "components.breadcrumb.",
];

const MENU_KEEP_RE = keepRegex(VI_KEEP_PHRASES.filter((p) => !VI_MENU_NOT_KEPT.includes(p)));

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
export function englishWordsInVi(text: string, opts: { menu?: boolean } = {}): string[] {
  const s = stripIcu(text).replace(opts.menu ? MENU_KEEP_RE : KEEP_RE, "$1 ");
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

/** Khoá thuộc khung app (menu, thanh dưới, menu Tài khoản…) — kiểm chặt (OGS-226). */
export function isViMenuKey(key: string): boolean {
  return VI_MENU_PREFIXES.some((p) => key.startsWith(p));
}

/** Duyệt cây message → các khoá có giá trị VI còn từ tiếng Anh. */
export function findEnglishInVi(tree: MessageTree, prefix = ""): { key: string; value: string; words: string[] }[] {
  const out: { key: string; value: string; words: string[] }[] = [];
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      const words = englishWordsInVi(v, { menu: isViMenuKey(key) });
      if (words.length) out.push({ key, value: v, words });
    } else out.push(...findEnglishInVi(v, key));
  }
  return out;
}
