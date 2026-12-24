import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { englishWordsInVi, findEnglishInVi, isVietnameseAsciiSyllable, stripIcu, type MessageTree } from "./vi-purity";

// OGS-73 AC2: bản VI không lẫn chữ tiếng Anh (trừ thương hiệu, mã, giá trị danh mục chuẩn — VI_KEEP_PHRASES trong vi-purity.ts).
// Test quét chữ cứng chỉ bắt chữ trong component; test này bắt chữ tiếng Anh nằm trong messages/vi.json.

const root = join(__dirname, "..", "..");

/**
 * Khoá được phép giữ chữ tiếng Anh vì giá trị là danh mục chuẩn 10.3 (Pipeline Stage "Cancel" …) hoặc ví dụ dữ liệu nhập.
 * Thêm vào đây phải có lý do.
 */
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  // Pipeline Stage chuẩn "Cancel"
  "components.crm.deals.dealFormDialog.batBuocKhiDealO",
  // OGS-118: câu cảnh báo đúng nguyên văn spec ("Space này chỉ dành cho việc xây OS…") — "Space" là tên mục trên menu.
  "components.workKind.canhBaoSpacePhatTrien",
  // OGS-130: "@all" là cú pháp nhắc cả kênh trong ô soạn tin; "release_manager" là ví dụ mã định danh vai trò (a-z, _).
  "components.chat.chatComposer.all",
  "components.roles.roleCreateDialog.releaseManager",
  // OGS-148: câu cảnh báo đúng nguyên văn spec ("… để ở module Nhân sự / Tài chính").
  "components.hrFin.sensitiveNumberWarning.canhBao",
  // OGS-215: câu báo chưa có mẫu đúng nguyên văn spec ("… Gửi SOP checklist để thêm mẫu.").
  "components.projects.applyTemplateDialog.chuaCoMauChoLoai",
]);

/**
 * Từ được giữ trong 1 nhóm khoá (tiền tố) — OGS-100: Bảng tổng quan khách hàng giữ thuật ngữ CRM "lead" / "deal" như spec ("Số lượng
 * Lead", "Nguồn lead", "N khách chưa có deal", "1 lead = 1 deal"); chữ tiếng Anh khác trong nhóm này vẫn bị bắt.
 */
/** Tên mục menu / vai trò V6.3 (OGS-166) giữ nguyên tiếng Anh như Mockup V6.3 (chữ thường — so sánh không phân biệt hoa thường). */
const V63_NAMES = ["overview", "clients", "client", "brand", "commercial", "operations", "people", "notification", "manager", "staff", "module", "team"];

const ALLOWED_WORDS_BY_PREFIX: readonly { prefix: string; words: readonly string[] }[] = [
  { prefix: "components.crm.leadReport.", words: ["lead", "leads", "deal", "deals"] },
  { prefix: "components.sales.reports.reportsFrame.", words: ["lead"] },
  // OGS-131: hộp bàn giao dùng đúng nhãn spec "Bàn giao deal sang dự án" (Thiên An chốt 11/12).
  { prefix: "components.crm.deals.dealHandoverDialog.", words: ["deal"] },
  // OGS-166: tên vai trò V6.3 trong danh mục quyền. OGS-226 (Anna 23/12): khung app (menu, thanh dưới, menu Tài khoản, tiêu đề trang,
  // đường dẫn trang — VI_MENU_PREFIXES) Việt hoá hết, không còn ngoại lệ tên mục / tên vai.
  { prefix: "common.permissionCatalog.", words: V63_NAMES },
  { prefix: "serverErrors.", words: V63_NAMES },
  // OGS-201: tên 9 tab Finance đúng nguyên văn Mockup V6.3 màn W09 (Anna 20/12) + "Client" / "Brand" của bộ lọc chung.
  { prefix: "common.financeTab.", words: ["dashboard", "tasks", "revenue", "invoice", "expense", "payment", "bank", "transactions", "reconciliation", "tracker", "financial", "model"] },
  { prefix: "components.finance.frame.", words: V63_NAMES },
  // OGS-202: 6 cột bảng MAT của Bank Reconciliation đúng nguyên văn Mockup V6.3 màn W09 (Match_ID, Bank_Txn_ID, Doc Type, Doc_ID, Amount
  // matched, Line Status) + ô lọc "Line Status" của thanh lọc chung.
  { prefix: "components.finance.recon.cot.", words: ["match", "bank", "txn", "doc", "type", "amount", "matched", "line", "status"] },
  { prefix: "components.finance.frame.lineStatus", words: ["line", "status"] },
  { prefix: "components.finance.dashboard.", words: V63_NAMES },
  // OGS-204: thanh 5 tab People đúng tên Mockup V6.3 màn W10 ("All Staff", nhãn vùng "People").
  { prefix: "components.hr.hrUi.", words: [...V63_NAMES, "all"] },
  // OGS-207: Bộ phận + chip nhóm Company Hub đúng tên Mockup V6.3 màn W13 (Anna 21/12): "Commercial", "Đào tạo E-commerce", "Metric",
  // "Others".
  { prefix: "components.companyHub.", words: [...V63_NAMES, "commerce", "metric", "others"] },
  // OGS-190: nút "Mở Clients" ở tab Client Overview của CEO Overview — tên mục menu V6.3.
  { prefix: "components.ceo.clientsTab.", words: V63_NAMES },
  // OGS-196: tên 2 tab Company Hub "Company Info" / "Market Update" ở thẻ Thông báo công ty của Trang chủ — đúng tên tab trên Hub.
  { prefix: "components.home.notices.tab.", words: ["company", "info", "market", "update"] },
  // OGS-208: loại mục "Live" (ca livestream) trên trang Lịch — đúng nhãn Mockup V6.3 màn W14 (Việc / Việc con / Sự kiện / Live).
  { prefix: "components.calendar.w14.", words: ["live"] },
  // OGS-214: tên mục / tab đúng nguyên văn spec khung V6.3 (Anna 22/12): "Team của tôi" (trang), tab "Board" của Lịch, tab "Admin" của
  // trang Gửi góp ý. Menu Tài khoản thuộc khung app — không ngoại lệ (OGS-226).
  { prefix: "app.dashboard.team.page.", words: V63_NAMES },
  // OGS-224: màn Team của tôi — "team", "People" đúng tên mục menu V6.3.
  { prefix: "components.myTeam.", words: V63_NAMES },
  { prefix: "app.dashboard.feedback.page.", words: ["admin"] },
  { prefix: "components.calendar.workWeek.calendarViewTabs.", words: ["board"] },
  // OGS-198: Trang chủ People (W35) — tên mục menu V6.3 "People" và bước phễu "Offer" đúng nguyên văn Mockup V6.3 (Anna chốt Q1 21/12).
  { prefix: "components.peopleHome.", words: [...V63_NAMES, "offer"] },
  // OGS-192: tab AI-Powered Management — tên nhóm cảnh báo Commerce · Finance · Project giữ nguyên như Mockup V6.3.
  { prefix: "components.ceo.aiAlerts.", words: [...V63_NAMES, "commerce", "project"] },
  // OGS-199: tab Brief đề xuất — tên 35 mã / kênh / cột đúng nguyên văn mục 03c Mockup V6.3 (Anna 21/12): "Ngôn ngữ deck", "theme",
  // "Tên concept", "Discount (%)", "commission", "Key learnings", "Solution mong muốn", "Insight", "Website / Eshop", "Facebook / Social
  // commerce", "Zalo OA / Mini App", "Số shop", "Số tháng data", "Ngân sách media", "English" (giá trị Ngôn ngữ deck), "live".
  {
    prefix: "components.sales.brandPage.brief.",
    words: [
      "deck", "theme", "concept", "discount", "commission", "key", "learnings", "solution", "insight", "eshop", "social", "commerce",
      "mini", "app", "english", "shop", "data", "media", "live", "external", "commercial", "no",
    ],
  },
  { prefix: "serverErrors.brief", words: ["discount", "theme", "concept", "commercial"] },
  // OGS-203: Nhập Thu / Nhập Chi / Xuất Excel — tên cột đúng file FO "03. OGS_FIN_Operations_Master" (Anna 21/12): "Category",
  // "Sub-category", "Account_Code"; Hình thức thu "Deposit" đúng chữ Anna chốt; "Client" / "Brand" của bộ lọc chung V6.3.
  { prefix: "components.finance.financeForms.", words: ["category", "sub", "account", "code"] },
  { prefix: "components.finance.financeTabs.", words: ["category", "sub"] },
  { prefix: "components.finance.export.", words: [...V63_NAMES, "category", "sub", "account", "code"] },
  { prefix: "common.finPaymentMethod.", words: ["deposit"] },
  { prefix: "serverErrors.finExp", words: ["category", "sub", "account", "code"] },
  // OGS-206: Hệ thống — "Agent owner" (nhãn Anna chốt cho ô Người phụ trách), tên 5 nguồn dữ liệu đúng Mockup V6.3 màn W12 ("SALES Master",
  // "HR Master", "FIN Operations", "Financial Model", "Commercial"), cột "Customer_ID" của file mẫu OGS-92, đơn vị USD.
  { prefix: "components.dataHub.", words: ["owner", "master", "operations", "financial", "model", "commercial", "fin", "hr", "sales", "customer_id", "usd", "reference", "deal", "customer"] },
  { prefix: "serverErrors.agentOwner", words: ["owner"] },
  { prefix: "serverErrors.tyGiaUsd", words: ["usd"] },
];

function allowedWord(key: string, word: string): boolean {
  return ALLOWED_WORDS_BY_PREFIX.some((a) => key.startsWith(a.prefix) && a.words.includes(word.toLowerCase()));
}

test("vi.json: không còn chữ tiếng Anh ngoài thương hiệu / mã / danh mục chuẩn", () => {
  const vi = JSON.parse(readFileSync(join(root, "messages", "vi.json"), "utf8")) as MessageTree;
  const found = findEnglishInVi(vi)
    .filter((f) => !ALLOWED_KEYS.has(f.key))
    .map((f) => ({ ...f, words: f.words.filter((w) => !allowedWord(f.key, w)) }))
    .filter((f) => f.words.length > 0)
    .map((f) => `${f.key}: ${f.words.join(", ")} — "${f.value.slice(0, 80)}"`);
  assert.deepEqual(found.slice(0, 30), [], `${found.length} câu VI còn chữ tiếng Anh — dịch sang tiếng Việt hoặc thêm vào VI_KEEP_PHRASES nếu là thương hiệu / danh mục chuẩn`);
});

test("isVietnameseAsciiSyllable: âm tiết không dấu là tiếng Việt, từ tiếng Anh thì không", () => {
  for (const w of ["cho", "theo", "nhanh", "nguyen", "khuya", "Tin"]) assert.ok(isVietnameseAsciiSyllable(w), w);
  for (const w of ["Backlog", "Description", "High", "Done", "Settings", "Calendar", "Goals"]) assert.ok(!isVietnameseAsciiSyllable(w), w);
});

test("englishWordsInVi: bắt từ tiếng Anh, bỏ qua mã / thương hiệu / biến ICU / đường dẫn", () => {
  assert.deepEqual(englishWordsInVi("Mở Backlog của space"), ["Backlog", "space"]);
  assert.deepEqual(englishWordsInVi("Description"), ["Description"]);
  assert.deepEqual(englishWordsInVi("Đã lưu {sprintName} cho CUS-12 · PIC"), []);
  assert.deepEqual(englishWordsInVi("Nhập từ Excel hoặc Google Sheet"), []);
  assert.deepEqual(englishWordsInVi("Link phải bắt đầu bằng http:// hoặc https://"), []);
  assert.deepEqual(englishWordsInVi("{count, plural, one {# việc} other {# việc}}"), []);
  assert.deepEqual(englishWordsInVi("Tải lên <b>file</b> mẫu"), []);
});

test("englishWordsInVi: câu không dấu có từ tiếng Anh trùng âm tiết Việt (No / to / do) vẫn bị bắt (OGS-130)", () => {
  assert.deepEqual(englishWordsInVi("No sprint"), ["No"]);
  assert.deepEqual(englishWordsInVi("to"), ["to"]);
  assert.deepEqual(englishWordsInVi("To do"), ["To", "do"]);
  // Câu tiếng Việt: không dấu nhưng không có từ tiếng Anh, hoặc có dấu (to / no là tiếng Việt)
  assert.deepEqual(englishWordsInVi("Giao cho {name}"), []);
  assert.deepEqual(englishWordsInVi("Tham gia"), []);
  assert.deepEqual(englishWordsInVi("Chữ to, ăn no"), []);
});

test("stripIcu giữ chữ trong nhánh plural / select", () => {
  assert.match(stripIcu("{n, plural, one {# item} other {# items}}"), /items/);
});

test("OGS-226: khung app kiểm chặt — Finance / Clients / People / Notification không còn được giữ nguyên ở menu", () => {
  assert.deepEqual(englishWordsInVi("Trang chủ Finance", { menu: true }), ["Finance"]);
  assert.deepEqual(englishWordsInVi("Trang chủ Finance"), []);
  assert.deepEqual(englishWordsInVi("Notification", { menu: true }), ["Notification"]);
  // Tên riêng vẫn giữ: Company Hub, Chat, CEO, OT.
  assert.deepEqual(englishWordsInVi("Company Hub · Chat · Tổng quan CEO · Chấm công & OT", { menu: true }), []);
  const vi = JSON.parse(readFileSync(join(root, "messages", "vi.json"), "utf8")) as MessageTree;
  const nav = (vi.common as MessageTree).v63Nav as MessageTree;
  assert.deepEqual(Object.values(nav.label as MessageTree), [
    "Tổng quan CEO", "Trang chủ", "Trang chủ Tài chính", "Trang chủ Nhân sự", "Công việc", "Lịch", "Chấm công & OT", "Khách hàng",
    // OGS-226 v2: 3 mục của menu Kinh doanh & Vận hành.
    "Vận hành thương mại", "Mục tiêu", "Sản phẩm",
    "Tài chính", "Nhân sự", "Hệ thống", "Company Hub", "Chat", "Thông báo", "Gửi góp ý",
  ]);
});

test("OGS-226 v3: tên vai VI là \"Kinh doanh & Vận hành\" — \"Sales & Operation\" không còn được giữ nguyên (bị bắt ở mọi màn)", () => {
  assert.deepEqual(englishWordsInVi("Sales & Operation", { menu: true }), ["Sales", "Operation"]);
  assert.deepEqual(englishWordsInVi("Sales & Operation"), ["Sales", "Operation"]);
  assert.deepEqual(englishWordsInVi("Kinh doanh & Vận hành", { menu: true }), []);
  const vi = JSON.parse(readFileSync(join(root, "messages", "vi.json"), "utf8")) as MessageTree;
  const role = ((vi.common as MessageTree).v63Nav as MessageTree).role as MessageTree;
  assert.equal(role.salesops, "Kinh doanh & Vận hành");
});
