// Công cụ CRM của connector MCP (OGS-77, đợt 6 — docs/MCP.md): tìm / xem / tạo / sửa khách, thêm đầu mối, ghi hoạt động, tạo / sửa
// deal. File THUẦN (không db / next) — khai công cụ + đọc tham số + đổi tên danh mục sang mục, có test (crm-model.test.ts).
// Xử lý: tools-crm.ts (chỉ gọi lại server action của Web — cấp mã CUS / DEAL, chặn trùng tên, kiểm Active, luật Lost, lịch sử).
// Không xoá khách / deal; không hợp đồng, hoá đơn, số tài chính; không nhận mã CUS / DEAL hay Deal Status từ model.

import type { ToolArgs, ToolDef } from "@/lib/mcp/tool-defs";
import { ToolInputError } from "@/lib/mcp/tool-error";
import { DEAL_CURRENCIES } from "@/lib/crm/deal-model";
import type { ContactChannel, ContactRole } from "@/lib/crm/customer-info-model";
import type { InteractionType } from "@/lib/crm/customer-activity-model";

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;
/** Đầu mô tả công cụ ghi — client (Claude / ChatGPT) hỏi người dùng xác nhận trước khi chạy. */
export const WRITE_MARK = "[WRITE — hỏi người dùng xác nhận trước khi gọi]";

const str = (description: string) => ({ type: "string", description });
const strOrNull = (description: string) => ({ type: ["string", "null"], description: `${description}; null = xoá` });
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolDef["inputSchema"] => ({
  type: "object",
  properties,
  ...(required.length > 0 && { required }),
  additionalProperties: false,
});

/** Số khách tối đa trả về 1 lần (search_customers). */
export const CUSTOMERS_DEFAULT = 20;
export const CUSTOMERS_MAX = 50;
/** Tên / mục tối đa liệt kê trong câu báo "chọn 1 trong". */
export const CHOICES_SHOWN = 30;
/** Dòng lịch sử ghi kèm mỗi thao tác ghi (G2 — không có cột nguồn). */
export const VIA_MCP = "qua Claude/MCP";

const SPACE = str("Mã space CRM, vd CRM. Bỏ trống khi người dùng chỉ ở 1 space CRM; ở nhiều space thì công cụ báo danh sách mã để hỏi lại");
const CUSTOMER = str("Khách: mã khách (vd CUS012) hoặc id");
const DEAL = str("Deal: mã DEAL (vd DEAL007), mã việc (vd CRM-12) hoặc id");
const YMD = (description: string) => ({ type: ["string", "null"], description: `${description} (YYYY-MM-DD); null = xoá` });
const MONEY = { type: ["number", "null"], minimum: 0, description: "Giá trị dự kiến (số, không dấu chấm); null = xoá" };
const CURRENCY = { type: "string", enum: DEAL_CURRENCIES, description: "Tiền tệ (mặc định VND)" };
const PIC = (description: string) => ({ type: ["string", "null"], description });

/** Trường khách dùng chung cho tạo / sửa. Tên danh mục (Ngành, Nguồn lead, Đối tác, Trạng thái hồ sơ) phải đúng tên trong danh mục. */
const CUSTOMER_FIELDS = {
  pic: PIC("Username người phụ trách (PIC) — thành viên space; null = bỏ PIC (cần quyền sửa khách của người khác)"),
  industry: strOrNull("Ngành, đúng tên trong danh mục Ngành"),
  lead_source: strOrNull("Nguồn lead, đúng tên trong danh mục Nguồn lead"),
  partner: strOrNull("Đối tác giới thiệu, đúng tên trong danh mục Đối tác"),
  profile_status: str(
    "Trạng thái hồ sơ, đúng tên trong danh mục (vd Pitching, Dealing contract, Active). Khách mới: chỉ CEO chọn tay được Pitching / Dealing contract / Active (người khác bị chặn kèm bước cần làm); khách cũ và Pending / Inactive ai sửa được khách cũng chọn được",
  ),
  brand: strOrNull("Thương hiệu"),
  website: strOrNull("Website, bắt đầu bằng http:// hoặc https://"),
  province: strOrNull("Tỉnh / thành"),
  country: strOrNull("Quốc gia"),
  tags: { type: ["array", "string", "null"], items: { type: "string" }, description: "Tags (danh sách hoặc chuỗi cách nhau dấu phẩy); null = xoá" },
  notes: strOrNull("Ghi chú"),
  company: strOrNull("Công ty"),
  email: strOrNull("Email"),
  phone: strOrNull("SĐT"),
  address: strOrNull("Địa chỉ"),
  legal_entity: strOrNull("Pháp nhân ký HĐ"),
  contact_unknown_reason: strOrNull("Lý do chưa xác định đầu mối (thay cho đầu mối chính khi lên Active)"),
  cancel_reason: strOrNull("Lý do hủy — BẮT BUỘC khi đổi profile_status sang Cancel (Đã hủy), tối đa 500 ký tự"),
};

/** Trường deal dùng chung cho tạo / sửa (Deal Status tự tính theo stage — không có ô status). */
const DEAL_FIELDS = {
  stage: str("Pipeline Stage, đúng tên stage của space (vd Pitching, Dealing contract, Sign off, Cancel)"),
  service_category: strOrNull("Service Category, đúng tên trong danh mục"),
  deal_source: strOrNull("Deal Source (Nguồn lead), đúng tên trong danh mục Nguồn lead"),
  pic: PIC("Username người phụ trách deal — thành viên space; null = bỏ người phụ trách"),
  value: MONEY,
  currency: CURRENCY,
  expected_close_date: YMD("Ngày dự kiến chốt"),
  follow_up_date: YMD("Ngày follow up"),
  next_action: strOrNull("Việc tiếp theo"),
  loss_reason: strOrNull("Lý do mất / tạm dừng — BẮT BUỘC khi stage thuộc nhóm Lost (Cancel)"),
};

export const CRM_TOOL_DEFS: readonly ToolDef[] = [
  {
    name: "search_customers",
    title: "Tìm khách hàng",
    description:
      "Tìm khách hàng CRM người dùng xem được: q = chữ trong tên, mã khách (CUS…), công ty, email hoặc SĐT; lọc trạng thái hồ sơ " +
      "(profile_status) và PIC (username; \"none\" = chưa có PIC). Trả mã, tên, PIC, trạng thái hồ sơ, ngành, nguồn, link. Mới tạo trước. " +
      "Chi tiết 1 khách: get_customer.",
    inputSchema: obj({
      space: SPACE,
      q: str("Chữ cần tìm"),
      profile_status: str("Tên trạng thái hồ sơ, vd Pitching"),
      pic: str('Username PIC, hoặc "none" = chưa có PIC'),
      limit: { type: "integer", minimum: 1, maximum: CUSTOMERS_MAX, description: `Số khách tối đa (mặc định ${CUSTOMERS_DEFAULT}, tối đa ${CUSTOMERS_MAX})` },
    }),
    annotations: READ,
  },
  {
    name: "get_customer",
    title: "Chi tiết khách hàng",
    description:
      "Chi tiết 1 khách theo mã CUS / id: thông tin hồ sơ, đầu mối, deal đang mở, dự án, việc tới hạn, hoạt động gần nhất, link. " +
      "MST / tên xuất hoá đơn / địa chỉ thanh toán chỉ có khi người dùng có quyền \"Xem thông tin hoá đơn khách\". " +
      "money: contract_value (Giá trị HĐ, chưa VAT, bỏ HĐ Hủy) luôn có; received (Đã thu), outstanding (Còn phải thu), budget (Ngân sách) chỉ có " +
      "khi người dùng có quyền \"Xem Đã thu, Còn phải thu, Ngân sách\" — không có khoá nghĩa là không được xem, KHÔNG phải bằng 0.",
    inputSchema: obj({ customer: CUSTOMER, space: SPACE }, ["customer"]),
    annotations: READ,
  },
  {
    name: "create_customer",
    title: "Tạo khách hàng",
    description:
      `${WRITE_MARK} Tạo 1 khách CRM, đứng tên người dùng (cần quyền Tạo khách hàng). Mã khách CUS… do hệ thống cấp — không gửi mã. ` +
      "Khách chỉ được tạo trong space Clients (mã CRM): bỏ space thì tự lấy Clients, gửi space khác (vd FIN) → bị từ chối. " +
      "Trùng tên với khách đã có (không phân biệt hoa thường) → bị chặn, báo mã khách đó. Bỏ profile_status = Pitching. " +
      "Tên danh mục sai → công cụ báo danh sách tên đúng (không tự tạo mục mới).",
    inputSchema: obj({ space: SPACE, name: str("Tên hiển thị của khách (bắt buộc)"), ...CUSTOMER_FIELDS }, ["name"]),
    annotations: WRITE,
  },
  {
    name: "update_customer",
    title: "Sửa khách hàng",
    description:
      `${WRITE_MARK} Sửa 1 khách theo mã CUS / id — chỉ gửi trường cần đổi (cần quyền sửa khách đó). Đổi profile_status theo luật trạng thái ` +
      "khách: khách mới sang Pitching / Dealing contract / Active chỉ CEO (người khác → lỗi kèm bước cần làm: gửi báo giá CEO đã duyệt / nộp email " +
      "khách đồng ý), khách giữ nguyên.",
    inputSchema: obj({ customer: CUSTOMER, space: SPACE, name: str("Tên hiển thị mới"), ...CUSTOMER_FIELDS }, ["customer"]),
    annotations: { ...WRITE, idempotentHint: true },
  },
  {
    name: "add_customer_contact",
    title: "Thêm đầu mối khách",
    description:
      `${WRITE_MARK} Thêm 1 đầu mối (người liên hệ) cho khách (cần quyền sửa khách đó). is_primary = true → thành đầu mối chính, đầu mối chính cũ tự bỏ.`,
    inputSchema: obj(
      {
        customer: CUSTOMER,
        space: SPACE,
        full_name: str("Họ tên (bắt buộc)"),
        job_title: str("Chức danh"),
        role: { type: "string", enum: ["DECISION", "OPERATION", "ACCOUNTING"], description: "Vai trò: DECISION (quyết định), OPERATION (vận hành), ACCOUNTING (kế toán)" },
        email: str("Email"),
        phone: str("SĐT (8–15 chữ số, có thể có + ở đầu)"),
        channel: { type: "string", enum: ["PHONE", "ZALO", "EMAIL", "OTHER"], description: "Kênh liên hệ chính" },
        company: str("Công ty của đầu mối (nếu khác khách)"),
        is_primary: { type: "boolean", description: "Đầu mối chính" },
      },
      ["customer", "full_name"],
    ),
    annotations: WRITE,
  },
  {
    name: "add_customer_activity",
    title: "Ghi hoạt động với khách",
    description:
      `${WRITE_MARK} Ghi 1 hoạt động chăm sóc khách (họp / gọi / email / ghi chú) vào dòng thời gian của khách, đứng tên người dùng (cần quyền sửa khách đó). ` +
      "at = thời điểm (ISO, thiếu múi giờ = giờ VN; bỏ trống = bây giờ). Cần title hoặc summary.",
    inputSchema: obj(
      {
        customer: CUSTOMER,
        space: SPACE,
        type: { type: "string", enum: ["MEETING", "CALL", "EMAIL", "NOTE"], description: "MEETING (họp), CALL (gọi), EMAIL, NOTE (ghi chú)" },
        at: str("Thời điểm, vd 2026-12-10T15:00:00+07:00"),
        title: str("Tiêu đề ngắn"),
        summary: str("Tóm tắt nội dung"),
        deal: DEAL,
      },
      ["customer", "type"],
    ),
    annotations: WRITE,
  },
  {
    name: "create_deal",
    title: "Tạo deal",
    description:
      `${WRITE_MARK} Tạo 1 deal (việc loại Deal) cho khách, đứng tên người dùng (cần quyền tạo work item ở space CRM). Mã DEAL… do hệ thống cấp. ` +
      "Bỏ stage = stage đầu (Pitching). Deal Status (Open / Won / Lost) tự tính theo stage. Stage nhóm Lost (Cancel) bắt buộc loss_reason. " +
      "Deal hiện ở tab Deal của khách và kanban Pipeline.",
    inputSchema: obj({ customer: CUSTOMER, space: SPACE, title: str("Tên deal (bắt buộc)"), ...DEAL_FIELDS }, ["customer", "title"]),
    annotations: WRITE,
  },
  {
    name: "update_deal",
    title: "Sửa deal",
    description:
      `${WRITE_MARK} Sửa 1 deal theo mã DEAL / mã việc / id — chỉ gửi trường cần đổi: stage, giá trị, ngày, lý do mất… Không nhận Deal Status ` +
      "(tự tính theo stage). Sang stage Cancel (Lost) mà deal chưa có lý do → phải gửi loss_reason, không thì bị chặn. Sang nhóm Won (Thắng) " +
      "lần đầu: hệ thống TỰ TẠO 1 dự án mã PRJ trong space CRM của khách (gắn khách, tên = tên deal, chép dịch vụ / NMV / ngân sách / kỳ đo), " +
      "PIC = project_pic (bỏ trống = người phụ trách khách), ngày bắt đầu = project_start_date (bỏ trống = hôm nay); deal đã có dự án thì " +
      "không tạo thêm; tạo dự án lỗi → deal giữ stage cũ. Câu trả lời có project_created (mã PRJ + link).",
    inputSchema: obj(
      {
        deal: DEAL,
        space: SPACE,
        title: str("Tên deal mới"),
        ...DEAL_FIELDS,
        project_pic: str("Username PIC của dự án tự tạo khi deal sang Won lần đầu — thành viên space; bỏ trống = người phụ trách khách"),
        project_start_date: str("Ngày bắt đầu của dự án tự tạo khi deal sang Won lần đầu, YYYY-MM-DD (bỏ trống = hôm nay)"),
      },
      ["deal"],
    ),
    annotations: { ...WRITE, idempotentHint: true },
  },
];

// ---------- Đổi tên ↔ mục danh mục ----------

/** Khoá so tên: NFC, thường, gộp khoảng trắng, bỏ khoảng trắng quanh "/" ("Inactive/ Closed" = "inactive/closed"). */
export function nameKey(name: string): string {
  return name.normalize("NFC").trim().toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");
}

/** Như nameKey nhưng bỏ dấu tiếng Việt (đ → d) — chỉ dùng khi không có tên khớp đúng. */
export function looseKey(name: string): string {
  return nameKey(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").normalize("NFC");
}

/** "a, b, c" — tối đa CHOICES_SHOWN tên, còn lại ghi "… và N mục khác". */
export function choiceList(names: readonly string[]): string {
  const shown = names.slice(0, CHOICES_SHOWN);
  const more = names.length > shown.length ? ` … và ${names.length - shown.length} mục khác` : "";
  return `${shown.join(", ")}${more}`;
}

/**
 * Tên model gửi → mục trong danh mục (`items` = mục đang dùng). Khớp đúng tên (không phân biệt hoa thường / khoảng trắng) trước; không có
 * thì khớp bỏ dấu nếu chỉ 1 mục. Không khớp → ToolInputError kèm danh sách tên đúng (KHÔNG tạo mục mới — spec mục 7).
 */
export function pickByName<T extends { name: string }>(label: string, input: string, items: readonly T[]): T {
  const key = nameKey(input);
  const exact = items.filter((i) => nameKey(i.name) === key);
  if (exact.length >= 1) return exact[0];
  const loose = items.filter((i) => looseKey(i.name) === looseKey(input));
  if (loose.length === 1) return loose[0];
  if (items.length === 0) throw new ToolInputError(`Danh mục ${label} của space đang trống — thêm trên web (Cài đặt CRM) trước`);
  throw new ToolInputError(`${label} "${input}" không có trong danh mục. Chọn 1 trong: ${choiceList(items.map((i) => i.name))}`);
}

export interface PersonOption {
  id: string;
  username: string | null;
  name: string;
}

/** Người theo username (bỏ @, không phân biệt hoa thường) hoặc đúng họ tên (chỉ 1 người). Không khớp → danh sách username đúng. */
export function pickPerson(label: string, input: string, people: readonly PersonOption[]): PersonOption {
  const raw = input.trim().replace(/^@/, "");
  const byUsername = people.find((p) => p.username && p.username.toLowerCase() === raw.toLowerCase());
  if (byUsername) return byUsername;
  const byName = people.filter((p) => nameKey(p.name) === nameKey(raw));
  if (byName.length === 1) return byName[0];
  const choices = people.filter((p) => p.username).map((p) => `${p.username} (${p.name})`);
  throw new ToolInputError(`${label} "${input}" không phải thành viên space. Chọn 1 trong: ${choiceList(choices)}`);
}

// ---------- Giá trị liệt kê (nhận cả tên tiếng Việt) ----------

function pickAlias<V extends string>(label: string, input: unknown, aliases: Record<string, V>, shown: readonly string[]): V {
  if (typeof input !== "string") throw new ToolInputError(`"${label}" phải là chuỗi`);
  const hit = aliases[looseKey(input)];
  if (!hit) throw new ToolInputError(`"${label}" chỉ nhận: ${shown.join(", ")}`);
  return hit;
}

const ROLE_ALIASES: Record<string, ContactRole> = {
  decision: "DECISION", "quyet dinh": "DECISION", "nguoi quyet dinh": "DECISION",
  operation: "OPERATION", "van hanh": "OPERATION",
  accounting: "ACCOUNTING", "ke toan": "ACCOUNTING",
};
const CHANNEL_ALIASES: Record<string, ContactChannel> = {
  phone: "PHONE", "dien thoai": "PHONE", sdt: "PHONE",
  zalo: "ZALO",
  email: "EMAIL", mail: "EMAIL",
  other: "OTHER", khac: "OTHER",
};
const ACTIVITY_ALIASES: Record<string, InteractionType> = {
  meeting: "MEETING", hop: "MEETING", "cuoc hop": "MEETING", gap: "MEETING",
  call: "CALL", goi: "CALL", "goi dien": "CALL", "cuoc goi": "CALL",
  email: "EMAIL", mail: "EMAIL",
  note: "NOTE", "ghi chu": "NOTE",
};

export const contactRoleArg = (v: unknown) => pickAlias("role", v, ROLE_ALIASES, ["DECISION", "OPERATION", "ACCOUNTING"]);
export const contactChannelArg = (v: unknown) => pickAlias("channel", v, CHANNEL_ALIASES, ["PHONE", "ZALO", "EMAIL", "OTHER"]);
export const activityTypeArg = (v: unknown) => pickAlias("type", v, ACTIVITY_ALIASES, ["MEETING", "CALL", "EMAIL", "NOTE"]);

export function currencyArg(v: unknown): string {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (!(DEAL_CURRENCIES as readonly string[]).includes(s)) throw new ToolInputError(`"currency" chỉ nhận: ${DEAL_CURRENCIES.join(", ")}`);
  return s;
}

// ---------- Giá trị đơn ----------

/** Có gửi key không (null cũng là gửi — nghĩa là xoá). */
export const sent = (args: ToolArgs, key: string): boolean => Object.hasOwn(args, key) && args[key] !== undefined;

/** Chữ tuỳ chọn: không gửi → undefined; null / "" → null (xoá); dài quá → lỗi. */
export function textOrNull(args: ToolArgs, key: string, max: number): string | null | undefined {
  if (!sent(args, key)) return undefined;
  const v = args[key];
  if (v === null) return null;
  if (typeof v !== "string") throw new ToolInputError(`"${key}" phải là chuỗi`);
  const s = v.trim();
  if (s.length > max) throw new ToolInputError(`"${key}" dài quá ${max} ký tự`);
  return s || null;
}

/** Ngày YYYY-MM-DD: không gửi → undefined; null → null. */
export function ymdOrNull(args: ToolArgs, key: string): string | null | undefined {
  const s = textOrNull(args, key, 10);
  if (s === undefined || s === null) return s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw new ToolInputError(`"${key}" phải dạng YYYY-MM-DD`);
  return s;
}

/** Số tiền ≥ 0: không gửi → undefined; null → null. */
export function moneyOrNull(args: ToolArgs, key: string): number | null | undefined {
  if (!sent(args, key)) return undefined;
  const v = args[key];
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw new ToolInputError(`"${key}" phải là số ≥ 0 (không dấu chấm / chữ)`);
  return v;
}

/** Tags: danh sách hoặc chuỗi "a, b" → "a, b" (bỏ trống, bỏ trùng); null / rỗng → null. */
export function tagsOrNull(args: ToolArgs): string | null | undefined {
  if (!sent(args, "tags")) return undefined;
  const v = args.tags;
  if (v === null) return null;
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : null;
  if (!list || list.some((x) => typeof x !== "string")) throw new ToolInputError(`"tags" phải là danh sách chữ hoặc chuỗi cách nhau dấu phẩy`);
  const tags = [...new Set((list as string[]).map((t) => t.trim()).filter(Boolean))];
  const text = tags.join(", ");
  if (text.length > 500) throw new ToolInputError(`"tags" dài quá 500 ký tự`);
  return text || null;
}

// ---------- Khách / deal theo mã ----------

/** Mã / id khách model gửi: cắt khoảng trắng, ≤ 50 ký tự, không rỗng. */
export function customerRefArg(args: ToolArgs): string {
  const v = args.customer;
  if (typeof v !== "string" || !v.trim()) throw new ToolInputError(`Thiếu "customer" (mã CUS hoặc id)`);
  const s = v.trim();
  if (s.length > 50) throw new ToolInputError(`"customer" dài quá 50 ký tự`);
  return s;
}

export type DealRef = { kind: "dealCode"; code: string } | { kind: "taskKey"; spaceKey: string; number: number } | { kind: "id"; id: string };

/** DEAL007 → mã deal; CRM-12 → mã việc; còn lại = id. */
export function dealRefArg(raw: unknown, key = "deal"): DealRef {
  if (typeof raw !== "string" || !raw.trim()) throw new ToolInputError(`Thiếu "${key}" (mã DEAL, mã việc hoặc id)`);
  const s = raw.trim();
  if (s.length > 40) throw new ToolInputError(`"${key}" dài quá 40 ký tự`);
  if (/^deal\d{1,9}$/i.test(s)) return { kind: "dealCode", code: s.toUpperCase() };
  const task = /^([A-Za-z][A-Za-z0-9]{0,9})-(\d{1,7})$/.exec(s);
  if (task) return { kind: "taskKey", spaceKey: task[1].toUpperCase(), number: Number(task[2]) };
  return { kind: "id", id: s };
}

/** Nhiều space CRM mà không truyền space (G1) → câu nhờ model hỏi lại. */
export function chooseSpaceMessage(keys: readonly string[]): string {
  return `Bạn ở ${keys.length} space CRM: ${keys.join(", ")}. Hỏi người dùng rồi gọi lại với space (mã space).`;
}

export const noCrmViewMessage = (spaceKey: string | null): string =>
  spaceKey ? `Bạn không có quyền xem khách hàng ở space ${spaceKey}` : "Bạn không có quyền xem khách hàng ở space CRM nào";

// ---------- Trường khách (tạo / sửa) ----------

/** Trường chữ của khách: key công cụ → key server action (createCustomer / updateCustomer) + độ dài tối đa. */
const CUSTOMER_TEXT_KEYS = {
  brand: ["brand", 200],
  website: ["website", 500],
  notes: ["notes", 10_000],
  company: ["company", 200],
  email: ["email", 200],
  phone: ["phone", 50],
  address: ["address", 2_000],
  legal_entity: ["legalEntity", 300],
  contact_unknown_reason: ["contactUnknownReason", 1_000],
  cancel_reason: ["cancelReason", 500],
} as const;

/** Trường hồ sơ ghi qua updateCustomerProfile (Web: khối Hồ sơ). */
const PROFILE_TEXT_KEYS = { province: ["province", 100], country: ["country", 100] } as const;

/** Trường danh mục / người — đổi tên → id ở tools-crm.ts. */
export const CUSTOMER_REF_KEYS = ["pic", "industry", "lead_source", "partner", "profile_status"] as const;
export type CustomerRefKey = (typeof CUSTOMER_REF_KEYS)[number];

export interface CustomerWritePlan {
  /** Trường chữ gửi thẳng cho createCustomer / updateCustomer (null = xoá). */
  text: Record<string, string | null>;
  /** Tỉnh / quốc gia → updateCustomerProfile. */
  profile: Record<string, string | null>;
  /** Tên danh mục / username model gửi (null = xoá) — undefined = không gửi. */
  refs: Partial<Record<CustomerRefKey, string | null>>;
  /** Key công cụ đã gửi (để ghi dòng lịch sử). */
  keys: string[];
}

/**
 * Tham số khách → phần gửi cho server action. Tạo mới: null / rỗng = bỏ qua (không gửi). Trạng thái hồ sơ không xoá được (Web cũng
 * không cho bỏ trống).
 */
export function customerWritePlan(args: ToolArgs, mode: "create" | "update"): CustomerWritePlan {
  const plan: CustomerWritePlan = { text: {}, profile: {}, refs: {}, keys: [] };
  const put = (target: Record<string, string | null>, toolKey: string, field: string, value: string | null | undefined) => {
    if (value === undefined || (mode === "create" && value === null)) return;
    target[field] = value;
    plan.keys.push(toolKey);
  };
  const name = textOrNull(args, "name", 200);
  if (name === null) throw new ToolInputError(`"name" không được để trống`);
  put(plan.text, "name", "name", name);
  for (const [toolKey, [field, max]] of Object.entries(CUSTOMER_TEXT_KEYS)) put(plan.text, toolKey, field, textOrNull(args, toolKey, max));
  put(plan.text, "tags", "tags", tagsOrNull(args));
  for (const [toolKey, [field, max]] of Object.entries(PROFILE_TEXT_KEYS)) put(plan.profile, toolKey, field, textOrNull(args, toolKey, max));
  for (const key of CUSTOMER_REF_KEYS) {
    const value = textOrNull(args, key, 200);
    if (value === undefined || (mode === "create" && value === null)) continue;
    if (key === "profile_status" && value === null) throw new ToolInputError(`"profile_status" không bỏ trống được — chọn 1 trạng thái hồ sơ`);
    plan.refs[key] = value;
    plan.keys.push(key);
  }
  return plan;
}

// ---------- Trường deal (tạo / sửa) ----------

export const DEAL_REF_KEYS = ["stage", "service_category", "deal_source", "pic"] as const;
export type DealRefKey = (typeof DEAL_REF_KEYS)[number];

export interface DealWritePlan {
  /** Trường gửi thẳng cho createWorkItem / updateWorkItem (null = xoá). */
  fields: Record<string, string | number | null>;
  refs: Partial<Record<DealRefKey, string | null>>;
  keys: string[];
}

/** Tham số deal → phần gửi cho createWorkItem / updateWorkItem (cùng trường form Deal trên Web gửi). Stage không xoá được qua công cụ. */
export function dealWritePlan(args: ToolArgs): DealWritePlan {
  const plan: DealWritePlan = { fields: {}, refs: {}, keys: [] };
  const put = (toolKey: string, field: string, value: string | number | null | undefined) => {
    if (value === undefined) return;
    plan.fields[field] = value;
    plan.keys.push(toolKey);
  };
  const title = textOrNull(args, "title", 200);
  if (title === null) throw new ToolInputError(`"title" không được để trống`);
  put("title", "title", title);
  put("value", "dealValue", moneyOrNull(args, "value"));
  if (sent(args, "currency")) put("currency", "currency", currencyArg(args.currency));
  // OGS-129: bỏ tham số "channel" (Kênh Direct / PMAX trùng Nguồn lead) — không gửi nên Kênh cũ trong DB giữ nguyên.
  put("expected_close_date", "expectedCloseDate", ymdOrNull(args, "expected_close_date"));
  put("follow_up_date", "followUpDate", ymdOrNull(args, "follow_up_date"));
  put("next_action", "nextAction", textOrNull(args, "next_action", 500));
  put("loss_reason", "lossReason", textOrNull(args, "loss_reason", 1_000));
  for (const key of DEAL_REF_KEYS) {
    const value = textOrNull(args, key, 200);
    if (value === undefined) continue;
    if (key === "stage" && value === null) throw new ToolInputError(`"stage" không bỏ trống được — chọn 1 stage`);
    plan.refs[key] = value;
    plan.keys.push(key);
  }
  return plan;
}

// ---------- Lịch sử + câu trả lời ----------

const FIELD_VI: Record<string, string> = {
  name: "tên",
  title: "tên deal",
  pic: "PIC",
  industry: "ngành",
  lead_source: "nguồn lead",
  partner: "đối tác",
  profile_status: "trạng thái hồ sơ",
  brand: "thương hiệu",
  website: "website",
  province: "tỉnh",
  country: "quốc gia",
  tags: "tags",
  notes: "ghi chú",
  company: "công ty",
  email: "email",
  phone: "SĐT",
  address: "địa chỉ",
  legal_entity: "pháp nhân",
  contact_unknown_reason: "lý do chưa xác định đầu mối",
  stage: "stage",
  service_category: "Service Category",
  channel: "kênh liên hệ",
  deal_source: "Deal Source",
  value: "giá trị",
  currency: "tiền tệ",
  expected_close_date: "ngày dự kiến chốt",
  follow_up_date: "ngày follow up",
  next_action: "việc tiếp theo",
  loss_reason: "lý do mất",
};

/**
 * Nội dung dòng lịch sử "thao tác qua Claude" (field VIA_CLAUDE_FIELD — lịch sử khách hiện "Thao tác qua Claude/MCP: …", lịch sử deal hiện
 * "… thao tác qua Claude: …"), vd "Sửa trạng thái hồ sơ, PIC". ≤ 1000 ký tự như cột lịch sử.
 */
export function mcpLogText(action: string, keys: readonly string[] = []): string {
  const fields = [...new Set(keys)].map((k) => FIELD_VI[k] ?? k).join(", ");
  return `${action}${fields ? ` ${fields}` : ""}`.slice(0, 1000);
}

/** OGS-142: deal vừa có dự án sau lần sửa này (trước chưa có, sau có — tự tạo khi sang Won lần đầu) → báo project_created. */
export function projectJustCreated(beforeProjectId: string | null, afterProjectId: string | null): boolean {
  return !beforeProjectId && !!afterProjectId;
}
