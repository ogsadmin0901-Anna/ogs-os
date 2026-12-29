// Cổng "toàn quyền" của Agent Kế Toán — phần THUẦN: phân loại đọc / ghi, nhóm bị chặn, tìm chức năng, kiểm lời gọi, tóm tắt thao tác.
// Dùng ở scripts/gen-agent-os-actions.ts (sinh danh mục); cổng chạy (os-gateway) đã gỡ cùng Agent Kế Toán. Có test (os-actions-model.test.ts).
//
// Luật (Quyên 2026-11-21): admin cấp quyền cho bot ở đâu (Users → Agent AI → Cài đặt: vai trò từng space / Toàn quyền) thì bot làm được
// hết ở đó — xem, thêm, sửa, xoá — nhưng CHỈ nhận lệnh từ "người điều khiển bot" admin đã thêm; thêm / sửa / xoá phải chờ người đó trả
// lời "Đồng ý". Không code thêm từng mục: danh mục tự sinh từ mọi server action ("use server" — endpoint public, tự kiểm quyền).

export interface OsActionMeta {
  /** "<nhóm>#<tên hàm>", vd "sales/inventory#listStock". */
  id: string;
  module: string;
  name: string;
  /** read = chạy ngay; write = soạn, chờ "Đồng ý". */
  kind: "read" | "write";
  doc: string;
  /** Tham số (kiểu TypeScript mở rộng) theo thứ tự. */
  params: string;
}

/** Cổng toàn quyền + "Người điều khiển" chỉ dành cho Agent Kế Toán (Quyên 2026-11-21). */
export const OS_GATEWAY_BOT_USERNAME = "ke-toan-ai";
/** Bot dùng được cổng toàn quyền + "Người điều khiển": Agent Kế Toán, Agent Sales Admin (Quyên 2026-11-27). */
export const OS_GATEWAY_BOTS: readonly string[] = [OS_GATEWAY_BOT_USERNAME, "sales-admin-ai"];
export const isGatewayBot = (username: string | null | undefined): boolean => !!username && OS_GATEWAY_BOTS.includes(username);

export const OS_DOC_MAX_CHARS = 400;
export const OS_PARAMS_MAX_CHARS = 4_000;
/** Tham số 1 lời gọi tối đa chừng này ký tự JSON. */
export const OS_ARGS_MAX_CHARS = 20_000;
export const OS_SEARCH_LIMIT = 15;

/**
 * Nhóm KHÔNG mở cho bot (kể cả khi admin cấp Toàn quyền): tự quản lý bot / token / người điều khiển (bot không được tự nâng quyền mình),
 * tài khoản người dùng & mật khẩu, vai trò / phân quyền, đăng nhập Google / OAuth, chat (bot nhắn tin qua bộ chạy, không qua đây).
 */
export const OS_BLOCKED_MODULES: readonly RegExp[] = [
  /^agent/,
  /^finance-agent$/,
  /^roles$/,
  /^space-roles$/,
  /^space-ownership$/,
  /^users$/,
  /^profile$/,
  /^google-account$/,
  /^mcp-oauth$/,
  // Mọi module chat, kể cả tên ghép (chat-attachments, project-chat của EXC-1561 — soát bảo mật 21/11).
  /(^|[-/])chat([-/]|$)/,
  // Nhân sự (OGS-13): dữ liệu cá nhân / hợp đồng — chưa mở cho agent / MCP (spec: làm US riêng).
  /^hr-/,
  // Finance (OGS-69): hợp đồng, hóa đơn, công nợ — không mở cho agent / MCP (spec mục 8).
  /^finance-/,
  // Commerce Operations (OGS-80 / OGS-81): hồ sơ vận hành, chiến dịch Ads… — không mở cho agent / MCP (spec mục 11).
  /^commerce-/,
  // Mục tiêu kinh doanh của Tổng quan CEO (OGS-78): không mở cho API / MCP (spec mục 2).
  /^goal-business$/,
  // Data Hub (OGS-83): bot không tự gỡ cờ Dừng / Chỉ đọc của mình, không sửa từ điển KPI.
  /^data-hub/,
  // Company Hub (OGS-34): tài liệu cốt lõi của OGS — tài khoản hệ thống (bot) không vào Hub.
  /^company-hub/,
  // Danh bạ Freelancer (OGS-145): SĐT / email người ngoài — chưa mở cho API agent / MCP (spec mục 2).
  /^freelancers$/,
  // Báo giá (OGS-176): luồng ra tiền — duyệt, gửi khách, lưu xác nhận của khách chỉ do người làm.
  /^crm-customer-quotes$/,
  // Trang Nhãn hàng (OGS-211): CEO duyệt kế hoạch / ngân sách — luồng ra tiền, chỉ người làm.
  /^crm-brand-page$/,
];

/**
 * Hàm GHI có tên chạm tới quyền / thành viên / token — chặn ở mọi nhóm (vd addSpaceMember, removeSpaceMember). DemoVideo: ô "Quay video
 * demo" chỉ NGƯỜI chọn (tốn hạn mức Claude) — bot không tự bật (lib/agent/demo-video-model.ts).
 */
const BLOCKED_WRITE_NAME = /(SpaceMember|Role|Permission|Ownership|Token|Password|FullAccess|Agent|Controller|DemoVideo)/;

const READ_PREFIX = /^(list|get|search|load|find|count|fetch|preview|check|compute|calc|summari[sz]e|export)/;
/** Tên đọc nhưng có ghi (getOrCreate…, ensure…, mark…) → coi là ghi. */
const WRITE_HINT = /(Create|Ensure|Upsert|Sync|Seed|Mark|Claim|Save|Update|Delete|Remove|Set[A-Z])/;

/** Đọc hay ghi theo tên hàm. Không chắc → ghi (an toàn: phải "Đồng ý"). THUẦN. */
export function classifyOsAction(name: string): "read" | "write" {
  return READ_PREFIX.test(name) && !WRITE_HINT.test(name) ? "read" : "write";
}

/** Có bị chặn không (nhóm chặn, hoặc hàm ghi chạm quyền). THUẦN. */
export function isBlockedOsAction(module: string, name: string, kind: "read" | "write"): boolean {
  if (OS_BLOCKED_MODULES.some((re) => re.test(module))) return true;
  return kind === "write" && BLOCKED_WRITE_NAME.test(name);
}

/** Chuỗi so khớp: thường, bỏ dấu tiếng Việt, đ → d. THUẦN. */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase();
}

/** Tách tên hàm camelCase thành từ: "listStockTakes" → "list stock takes". THUẦN. */
export function splitName(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

/** Tập từ của 1 chuỗi đã fold (tách theo ký tự không phải chữ / số). THUẦN. */
function wordsOf(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Từ khoá khớp 1 từ: trùng hẳn, hoặc (từ khoá ≥ 4 ký tự) là đầu của từ — "stock" khớp "stocks", "kho" KHÔNG khớp "khong". THUẦN. */
const hit = (words: readonly string[], w: string) => words.some((x) => x === w || (w.length >= 4 && x.startsWith(w)));

/**
 * Cụm tiếng Việt (đã fold) → từ tiếng Anh trong tên hàm / nhóm — tên hàm OS là tiếng Anh, nhiều hàm không có chú thích. Thêm cụm khi
 * thấy bot tìm trượt. THUẦN.
 */
export const OS_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  "cong viec": ["work", "item", "task"],
  "nhiem vu": ["work", "item", "task"],
  "nhan su": ["hrm", "employee"],
  "nhan vien": ["employee", "hrm", "user"],
  "ton kho": ["stock"],
  "the kho": ["movement", "movements"],
  "kiem kho": ["take", "takes"],
  "nhap hang": ["purchase", "purchases"],
  "kho": ["stock", "warehouse", "inventory"],
  "hang hoa": ["sku", "skus"],
  "san pham": ["product", "products", "sku"],
  "nha cung cap": ["supplier", "suppliers"],
  "don hang": ["order", "orders"],
  "khach hang": ["customer", "customers"],
  "doi tac": ["retail", "club", "partner"],
  "hoa hong": ["commission", "commissions", "payout"],
  "phieu thu": ["cash", "transaction", "income"],
  "phieu chi": ["cash", "transaction", "expense"],
  "so quy": ["cashbook", "cash"],
  "cong no": ["debt", "debts", "collection"],
  "ngan sach": ["budget"],
  "ke hoach": ["plan", "plans"],
  "cham cong": ["attendance", "checkin"],
  "muc tieu": ["goal", "goals"],
  "du an": ["project", "projects"],
  "binh luan": ["comment", "comments"],
  "sprint": ["sprint", "sprints"],
  "lich": ["calendar"],
  // Deal = việc (work item) loại "Deal" trong space CRM — tạo bằng createWorkItem (xem OS_DOC_HINTS). OGS-142: chữ cũ "co hoi" của hồ sơ
  // khách nay là Dự án (mã PRJ — OGS-368: tạo theo báo giá CEO duyệt + email, POST /api/v1/projects), vẫn nhận cả deal như cũ.
  "co hoi": ["project", "projects", "customer", "deal", "deals"],
  "deal": ["deal", "deals", "work", "item", "pipeline"],
  "thu no": ["collection", "activity", "debt"],
  "hua tra": ["collection", "activity", "promise"],
  "ghi chu": ["note", "activity", "comment"],
  "ngung": ["active", "deactivate", "stop"],
  "ngung giao dich": ["active"],
  "dat hang": ["order"],
  "phieu nhap": ["purchase", "purchases"],
  "phieu kiem": ["take", "takes"],
  "nhan hang": ["receive"],
  "can bang": ["balance"],
  "chot": ["confirm", "close"],
  "xuat kho": ["deliver", "delivery"],
  "dot thu": ["installment", "schedule"],
  "doi han": ["reschedule"],
  "chien dich": ["campaign"],
  "bao cao": ["report"],
  "hach toan": ["accounting"],
  // Động từ — để "tạo công việc" ra createWorkItem.
  "tao": ["create", "add"],
  "them": ["create", "add"],
  "sua": ["update", "edit", "save"],
  "cap nhat": ["update", "save"],
  "xoa": ["delete", "remove"],
  "huy": ["cancel"],
  "danh sach": ["list"],
  "chi tiet": ["get", "detail"],
};

/**
 * Gợi ý thêm vào chú thích của vài chức năng hay bị tìm trượt / gọi sai (tên hàm không nói lên nghiệp vụ). Bộ sinh danh mục ghép vào
 * `doc` (scripts/gen-agent-os-actions.ts). Thêm khi thấy bot tìm trượt. THUẦN.
 */
export const OS_DOC_HINTS: Readonly<Record<string, string>> = {
  "work-items#createWorkItem":
    "Tạo việc: data = { title, spaceId, typeId (id loại việc — spaces#getWorkItemTypes), assigneeId, deadline, description… }.",
  "work-items#updateWorkItem": "Sửa việc: id + data chỉ gồm các trường cần đổi (title, description, status, priority, assigneeId, deadline…).",
  "spaces#getWorkItemTypes": 'Các loại việc của space (lấy typeId của "Task", "User Story"…).',
};

/**
 * Tìm chức năng theo từ khoá (tiếng Việt có / không dấu, hoặc tên hàm): mỗi biến thể của 1 ý (từ khoá + từ đồng nghĩa) khớp tên hàm
 * ×3, nhóm ×2, chú thích hàm ×2, chú thích nhóm ×1 (cộng dồn); cả cụm nằm nguyên trong chú thích hàm +4 (chú thích nhóm +1); chức năng
 * đọc +0,5. Khớp nhiều ý hơn luôn đứng trước. Không từ khoá → []. THUẦN.
 */
export function searchOsActions(
  actions: readonly OsActionMeta[],
  moduleDocs: Readonly<Record<string, string>>,
  query: string,
  opts: { kind?: "read" | "write"; limit?: number } = {},
): OsActionMeta[] {
  const limit = opts.limit ?? OS_SEARCH_LIMIT;
  const exact = actions.find((a) => a.id === query.trim());
  if (exact) return [exact];
  const words = [...new Set(wordsOf(query).filter((w) => w.length >= 2))];
  if (words.length === 0) return [];
  const phrase = words.join(" ");
  // Mỗi "ý" = 1 từ khoá hoặc 1 cụm có trong OS_SYNONYMS (kèm từ tiếng Anh tương ứng); khớp bất kỳ biến thể nào là khớp ý đó.
  const folded = ` ${phrase} `;
  const concepts: string[][] = [];
  const covered = new Set<string>();
  for (const [vi, en] of Object.entries(OS_SYNONYMS).sort((x, y) => y[0].length - x[0].length)) {
    if (!folded.includes(` ${vi} `) || vi.split(" ").every((w) => covered.has(w))) continue;
    vi.split(" ").forEach((w) => covered.add(w));
    concepts.push([...vi.split(" "), ...en]);
  }
  for (const w of words) if (!covered.has(w)) concepts.push([w]);
  const scored = actions
    .filter((a) => !opts.kind || a.kind === opts.kind)
    .map((a) => {
      const name = [...wordsOf(a.name), ...wordsOf(splitName(a.name))];
      const mod = wordsOf(a.module);
      const doc = wordsOf(a.doc);
      const mdoc = wordsOf(moduleDocs[a.module] ?? "");
      let matched = 0;
      let score = 0;
      for (const variants of concepts) {
        const s = variants.reduce((sum, w) => sum + (hit(name, w) ? 3 : 0) + (hit(mod, w) ? 2 : 0) + (hit(doc, w) ? 2 : 0) + (hit(mdoc, w) ? 1 : 0), 0);
        if (s > 0) matched++;
        score += s;
      }
      if (words.length > 1) score += doc.join(" ").includes(phrase) ? 4 : mdoc.join(" ").includes(phrase) ? 1 : 0;
      if (a.kind === "read") score += 0.5;
      // Tên ngắn (ít từ thừa) trước: "createWorkItem" hơn "addWorkItemAttachment" khi cùng khớp.
      score -= 0.3 * splitName(a.name).split(" ").length;
      return { a, matched, score };
    })
    .filter((x) => x.matched > 0)
    .sort((x, y) => y.matched - x.matched || y.score - x.score || x.a.id.localeCompare(y.a.id))
    .map((x) => x.a);
  return scored.slice(0, limit);
}

export class OsCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OsCallError";
  }
}

export interface OsCall {
  action: string;
  args: unknown[];
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Body { action, args } → lời gọi. args: mảng tham số theo thứ tự (1 object → bọc thành [object]). THUẦN. */
export function parseOsCall(body: unknown): OsCall {
  if (!isRec(body)) throw new OsCallError("Body phải là JSON object { action, args }");
  const action = typeof body.action === "string" ? body.action.trim() : "";
  if (!/^[a-z0-9/_-]+#[A-Za-z0-9_]+$/.test(action)) throw new OsCallError('Thiếu "action" (mã chức năng dạng "nhóm#tênHàm", lấy từ kết quả tìm)');
  const raw = body.args === undefined || body.args === null ? [] : Array.isArray(body.args) ? body.args : [body.args];
  if (raw.length > 6) throw new OsCallError('"args" tối đa 6 tham số');
  if (JSON.stringify(raw).length > OS_ARGS_MAX_CHARS) throw new OsCallError('"args" quá dài');
  return { action, args: raw };
}

/** Tóm tắt thao tác ghi cho người xác nhận — do SERVER viết từ đúng tham số sẽ chạy (không lấy chữ của AI). THUẦN. */
export function osCallSummary(meta: OsActionMeta, args: readonly unknown[], why: string | null): string {
  const json = JSON.stringify(args.length === 1 ? args[0] : args, null, 1) ?? "";
  const shown = json.length > 1_500 ? `${json.slice(0, 1_500)}…` : json;
  return [
    `Chức năng OS: ${meta.name} (nhóm ${meta.module})${meta.doc ? ` — ${meta.doc.slice(0, 200)}` : ""}`,
    ...(why ? [`Mục đích: ${why.slice(0, 300)}`] : []),
    `Dữ liệu gửi: ${shown}`,
  ].join("\n");
}

/** Kết quả chạy → chữ ngắn lưu nhật ký / báo người nhờ. THUẦN. */
export function osResultText(result: unknown): { ok: boolean; text: string } {
  if (isRec(result) && result.ok === false) return { ok: false, text: String(result.error ?? "OS báo lỗi").slice(0, 400) };
  const json = result === undefined || result === null ? "" : (JSON.stringify(result) ?? "");
  return { ok: true, text: `đã thực hiện xong${json ? ` — kết quả: ${json.slice(0, 360)}` : ""}` };
}
