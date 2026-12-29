import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-359 — nối dây tab Working link của Client Studio V3: chặn trùng URL Ở MÁY CHỦ trước khi ghi; chế độ Tất cả khách chỉ khách trong phạm
// vi + cắt dòng Internal trong câu truy vấn; không giới hạn 500 dòng; CSS mockup chỉ áp trong khung .cslinks; Working File giữ nguyên.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

const before = (b: string, first: string, later: string, fn: string) => {
  const i = b.indexOf(first);
  const j = b.indexOf(later);
  assert.ok(i >= 0, `${fn}: thiếu ${first}`);
  assert.ok(j > i, `${fn}: ${later} chạy trước ${first}`);
};

test("AC4: Thêm và Sửa đổi URL kiểm trùng trong cùng khách (tính cả Closed / Internal) TRƯỚC khi ghi DB", () => {
  const src = read("src/actions/customer-working-links.ts");
  const guard = src.slice(src.indexOf("async function assertUrlNotDuplicate("), src.indexOf("export async function createCustomerWorkingLink("));
  // Mọi dòng của khách (không lọc trạng thái / Internal), trừ chính dòng đang sửa.
  assert.match(guard, /where: \{ customerId, \.\.\.\(exceptLinkId \? \{ id: \{ not: exceptLinkId \} \} : \{\}\) \}/);
  assert.match(guard, /throw new ActionError\(WORKING_LINK_MSG\.duplicate\)/);
  const create = body(src, "createCustomerWorkingLink");
  before(create, "canAddWorkingLink(actor)", "assertUrlNotDuplicate(customer.id, parsed.value.url, null)", "createCustomerWorkingLink");
  before(create, "assertUrlNotDuplicate(customer.id, parsed.value.url, null)", "db.customerWorkingLink.create(", "createCustomerWorkingLink");
  const update = body(src, "updateCustomerWorkingLink");
  before(update, "canEditWorkingLink(actor, customer.ownerId, link)", "assertUrlNotDuplicate(link.customerId, parsed.value.url, link.id)", "updateCustomerWorkingLink");
  before(update, "assertUrlNotDuplicate(link.customerId, parsed.value.url, link.id)", "db.customerWorkingLink.update(", "updateCustomerWorkingLink");
  // Dòng cũ đang trùng vẫn sửa được ô khác (chỉ kiểm khi đổi URL).
  assert.match(update, /if \(normalizeWorkingLinkUrl\(parsed\.value\.url\) !== normalizeWorkingLinkUrl\(link\.url\)\) await assertUrlNotDuplicate/);
});

test("AC3 / AC8: Tất cả khách — chỉ khách trong phạm vi, dòng Internal cắt trong câu truy vấn + kiểm lại từng dòng, không giới hạn 500", () => {
  const src = read("src/lib/crm/customer-working-link-server.ts");
  const b = body(src, "loadWorkingLinkStudio");
  assert.match(b, /const scoped = input\.customerId \? rows\.filter\(\(r\) => r\.id === input\.customerId\) : \[\.\.\.rows\];\n  if \(input\.customerId && scoped\.length === 0\) return null;/);
  assert.match(b, /where: \{ AND: \[\{ customerId: \{ in: \[\.\.\.customers\.keys\(\)\] \} \}, workingLinkVisibleWhereAnyCustomer\(actor\)\] \}/);
  assert.match(b, /if \(!customer \|\| !canSeeWorkingLink\(actor, ownerId, l\)\) continue;/);
  const query = b.slice(b.indexOf("db.customerWorkingLink.findMany("), b.indexOf("const valueColumns"));
  assert.doesNotMatch(query, /\btake:|LIMIT/);
  // Tìm / lọc / phân trang ở máy chủ; X / Y tính trên mọi dòng (kể cả chưa nạp).
  before(b, "matchesStudioQuery(r, input.query, columns)", "studioPage(matched, input.cursor, input.take)", "loadWorkingLinkStudio");
  assert.match(b, /total: visible\.length,\n    matched: matched\.length,/);
});

test("action đọc trang: vai vào được màn Khách hàng + khách trong phạm vi (loadClientRows) + dữ liệu lọc đã làm sạch", () => {
  const b = body(read("src/actions/customer-working-links.ts"), "listCustomerWorkingLinks");
  before(b, "requireAuth()", "loadWorkingLinkStudio(", "listCustomerWorkingLinks");
  before(b, "if (!(await loadClientsViewer(session)).canEnter) throw new ActionError(SPACE_FORBIDDEN);", "loadWorkingLinkStudio(", "listCustomerWorkingLinks");
  before(b, "const rows = await loadClientRows(session, spaceId);", "loadWorkingLinkStudio(", "listCustomerWorkingLinks");
  assert.match(b, /query: parseStudioQuery\(input\?\.query\)/);
  assert.match(b, /take: clampStudioTake\(input\?\.take\)/);
  assert.match(b, /if \(!page\) throw new ActionError\(CUSTOMER_NOT_FOUND\);/);
});

test("AC2 / AC6: giao diện theo mockup Tab 3 — 6 cột, lọc Status mặc định Active, thẻ điện thoại đủ tên file, CSS chỉ trong .cslinks", () => {
  const ui = read("src/components/clients/clients-links-tab.tsx");
  assert.match(ui, /import "\.\/clients-links\.css";/);
  assert.match(ui, /<div className="cslinks" data-working-link-studio>/);
  assert.match(ui, /useState<WorkingLinkStudioQuery>\(DEFAULT_STUDIO_QUERY\)/);
  for (const key of ["cotTen", "cotKhach", "cotTrangThai", "cotThaoTac", "chiTiet", "studioSub", "timGoiY", "moiType", "moiSource", "moiStatus", "taiThem"]) {
    assert.ok(ui.includes(`t("${key}"`), key);
  }
  assert.match(ui, /className="mobilecard"/);
  // Hộp Thêm ở Tất cả khách có ô Khách hàng (chỉ khách được thêm link).
  assert.match(ui, /customers=\{dialog\.kind === "add" && !scope \? initial\.customers : undefined\}/);

  const css = read("src/components/clients/clients-links.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = css
    .replace(/@media[^{]+\{/g, "")
    .split("}")
    .map((block) => block.split("{")[0].trim())
    .filter(Boolean);
  assert.ok(selectors.length > 20);
  for (const sel of selectors) for (const part of sel.split(",")) assert.match(part.trim(), /^\.cslinks(\s|$)/, part);
  // Tên file đầy đủ trên thẻ điện thoại (không cắt chữ).
  assert.match(css, /\.cslinks \.mobilecard b \{[^}]*overflow-wrap: anywhere;/);
  assert.doesNotMatch(css.slice(css.indexOf(".cslinks .mobilecard b {")), /^[^}]*(text-overflow|line-clamp)/);
});

test("AC7: Working File của Tài chính / Nhân sự giữ bảng chung — không dùng bảng / CSS / lọc mới của Client Studio", () => {
  const wf = read("src/components/working-files/working-files-tab.tsx");
  assert.match(wf, /<WorkingLinkBoard data=\{data\} api=\{api\} columnApi=\{columnApi\} copy=\{copy\} \/>/);
  assert.doesNotMatch(wf, /clients-links|cslinks|listCustomerWorkingLinks|customer-working-link-studio/);
  const board = read("src/components/working-links/working-link-board.tsx");
  assert.doesNotMatch(board, /clients-links\.css|cslinks|customer-working-link-studio/);
  // Bảng chung chỉ dùng ô Khách hàng / onSaved khi người gọi truyền (Working File không truyền).
  assert.match(board, /const pickCustomer = !row && !!customers;/);
  assert.match(board, /if \(onSaved\) onSaved\(\);\n        else router\.refresh\(\);/);
});

test("UI/UX trả về: 375px hàng lọc chia 2 cột (không cắt chữ ô Source / Status); báo trùng dưới ô URL; Esc trong danh sách chọn giữ hộp", () => {
  const css = read("src/components/clients/clients-links.css");
  const mobile = css.slice(css.indexOf("@media (max-width: 600px)"));
  const fsel = mobile.slice(mobile.indexOf(".cslinks .filters .fsel {"), mobile.indexOf("}", mobile.indexOf(".cslinks .filters .fsel {")));
  assert.match(fsel, /flex: 1 1 calc\(50% - 4px\);/);
  assert.doesNotMatch(fsel, /(^|[^-])width: 0;/);
  const board = read("src/components/working-links/working-link-board.tsx");
  const form = board.slice(board.indexOf("export function LinkFormDialog("));
  assert.match(form, /actionErrorSource\(err\) === WORKING_LINK_MSG\.duplicate\) setErrors\(\(e\) => \(\{ \.\.\.e, \[urlCol\.id\]: "duplicate" \}\)\)/);
  assert.match(form, /details\.reason === "escape-key" && escapeFromSelectMenu\(details\.event\)/);
  for (const lang of ["vi", "en"]) {
    const msg = JSON.parse(read(`messages/${lang}.json`)) as { components: { workingLinks: { loi: Record<string, string> } } };
    assert.ok(msg.components.workingLinks.loi.duplicate, `${lang}: thiếu components.workingLinks.loi.duplicate`);
  }
});
