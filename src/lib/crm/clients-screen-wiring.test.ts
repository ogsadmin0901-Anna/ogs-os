import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-247 / OGS-356 — nối dây luật quyền ở MÁY CHỦ của màn Khách hàng (Client Studio 4 tab — không chỉ ẩn nút): thao tác ghi kiểm vai CEO /
// Commercial Manager trước khi đọc / ghi; Nhân sự 403 ở trang lẫn API; link cũ chuyển hướng; tab Công việc lọc theo khối việc.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** Thân 1 hàm export async trong file (đến hàm export kế tiếp). */
function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

test("thêm đầu mối / sửa thông tin khách / áp mẫu việc: kiểm vai (canCreateClient / isClientsWorkWriter) TRƯỚC khi đọc khách hay ghi", () => {
  const src = read("src/actions/clients-screen.ts");
  for (const [fn, guard] of [
    ["addClientContactFromScreen", "assertCanManage(session)"],
    ["updateClientInfoFromScreen", "assertCanManage(session)"],
    ["applyTemplateFromClients", "isClientsWorkWriter(session.user.workScope"],
  ] as const) {
    const b = body(src, fn);
    const at = b.indexOf(guard);
    assert.ok(at > 0, `${fn}: thiếu kiểm vai`);
    for (const later of ["screenCustomer(", "createClientContact(", "updateCustomer(", "applyTemplate("]) {
      const i = b.indexOf(later);
      if (i >= 0) assert.ok(i > at, `${fn}: ${later} chạy trước khi kiểm vai`);
    }
    // Khách phải thuộc space đang mở + trong phạm vi xem.
    assert.match(b, /screenCustomer\(session, spaceId/);
  }
  assert.match(body(src, "updateClientInfoFromScreen"), /clientInfoPatch\(draft, access\.policy\.has\("customer\.billing\.view"\)\)/);
  assert.match(body(src, "applyTemplateFromClients"), /templateGrowthSource\(version\.template\.name\) !== raw\.source/);
});

test("OGS-356 màn chính: Nhân sự → 403 trước khi đọc gì; link cũ chuyển hướng ở máy chủ; khách ngoài phạm vi → Không có quyền", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  const enter = src.indexOf("if (!viewer.canEnter) forbidden();");
  assert.ok(enter > 0);
  // Chuyển link cũ sau khi kiểm vai, trước khi nạp khách.
  const canon = src.indexOf("const canonical = canonicalClientsSearch(sp);");
  assert.ok(canon > enter);
  assert.match(src, /if \(canonical !== null\) redirect\(`\$\{clientsBase\(spaceId\)\}\$\{canonical\}`\);/);
  assert.ok(src.indexOf("await loadClientRows(session, spaceId)") > canon);
  // Ô chọn khách: chỉ khách trong phạm vi; ?customer= ngoài phạm vi → Tất cả; tab cần 1 khách → Không có quyền.
  assert.match(src, /const selected = selectedInScope\(rows, requested\);/);
  assert.match(src, /if \(tab !== "list" && requested && !selected\) return <ScreenForbidden \/>;/);
  // Không tự chọn khách đầu tiên: Client 360 chưa chọn → màn Chọn khách hàng.
  assert.match(src, /if \(!selected\) return <PickCustomer spaceId=\{spaceId\} hasCustomers=\{rows\.length > 0\} \/>;/);
  assert.doesNotMatch(src, /pickInfoCustomer|rows\[0\]/);
  // Tab Công việc: chỉ việc thuộc khối việc của vai.
  assert.match(src, /areas: viewer\.workAreas,/);
  // Nút chính theo tab + vai (máy chủ tính). OGS-383: Tạo khách còn xét space Clients + quyền tạo khách ở đó (canAddClient).
  assert.match(src, /action=\{clientsMainAction\(tab, \{ can: \{ \.\.\.viewer\.can, createClient: canAddClient \} \}, selected !== null\)\}/);
  // Cây việc chỉ đọc khách trong phạm vi vai (loadClientRows → rows) và lọc khối việc ngay trong truy vấn.
  const tree = read("src/lib/crm/clients-work-tree-server.ts");
  assert.match(tree, /const ids = customerIds\.filter\(\(id\) => inScope\.has\(id\)\)/);
  assert.match(tree, /where: \{ AND: \[readableWorkItemWhere\(session\), areaWhere, \{ OR: taskOr \}\] \}/);
  assert.match(read("src/lib/crm/clients-info-server.ts"), /const row = rows\.find\(\(r\) => r\.id === customerId\);\n  if \(!row\) return null;/);
});

test("OGS-356 API /api/v1/clients/*: vai không vào được màn (Nhân sự) → 403 trước khi chạy handler", () => {
  const src = read("src/lib/crm/clients-route.ts");
  const gate = src.indexOf('if (clientsViewerKind(ctx.session.user.workScope) === "none") throw new ApiV1Error(403, FORBIDDEN_BODY.error);');
  assert.ok(gate > 0);
  assert.ok(gate < src.indexOf("return await handler(ctx);"));
});

test("màn Áp mẫu việc: Nhân sự 403, Tài chính áp được (Anna 29/12 — không còn chuyển về tab), vai không áp được mẫu → khung cảnh báo", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/apply-template/page.tsx");
  assert.match(src, /if \(!viewer\.canEnter\) forbidden\(\);/);
  assert.doesNotMatch(src, /viewer\.kind === "finance"/);
  assert.match(src, /viewer\.roleKeys\.map\(\(k\) => tRole\(k\)\)\.join\(", "\)/);
  assert.match(src, /if \(!viewer\.can\.applyTemplate\) \{/);
});

test("AC1: hồ sơ khách cũ /customers/<id> chỉ còn chuyển hướng (không dựng hồ sơ 5 tab / phần Hoạt động)", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/[customerId]/page.tsx");
  assert.match(src, /redirect\(id \? legacyProfileHref\(spaceId, id, sp\) : clientsBase\(spaceId\)\)/);
  assert.doesNotMatch(src, /CustomerActivities|CommentsSection|CustomerTimelinePanel/);
});

test("OGS-379 khung: chỉ 1 thanh tab ngang mọi cỡ màn, không còn thanh tab dính đáy; khung không in tiêu đề ở màn Client Studio", () => {
  const nav = read("src/components/clients/clients-nav.tsx");
  // Đúng 1 thanh 4 tab (thanh trên), không portal / không fixed — đáy màn điện thoại chỉ còn menu chính của app.
  assert.equal((nav.match(/data-clients-tabs/g) ?? []).length, 1);
  assert.equal((nav.match(/<nav\b/g) ?? []).length, 1);
  assert.doesNotMatch(nav, /data-clients-bottom-bar|createPortal|cacTabDuoi/);
  const tabs = nav.slice(nav.indexOf("export function ClientsStudioTabs("), nav.indexOf("// ---------- Thân tab ----------"));
  assert.doesNotMatch(tabs, /\bfixed\b|\bsticky\b/);
  // Đổi tab: link giữ ?customer= (href máy chủ tính) và cuộn lên đầu trang.
  assert.match(tabs, /href=\{tab\.href\}/);
  assert.equal((nav.match(/onClick=\{scrollToTop\}/g) ?? []).length, 1);
  // Bỏ phần đệm dưới đã chừa cho thanh cũ: nút "+", toast, đáy trang về như các trang khác.
  for (const file of ["src/app/globals.css", "src/components/quick-create/quick-create-button.tsx", "src/components/feedback-widget.tsx"]) {
    assert.doesNotMatch(read(file), /os-subbar-h|data-clients-bottom-bar/, file);
  }
  for (const lang of ["vi", "en"]) {
    assert.equal(JSON.parse(read(`messages/${lang}.json`)).components.clients.studio.cacTabDuoi, undefined, lang);
  }
  // Không có ô DEMO / chọn vai mô phỏng của mockup.
  assert.doesNotMatch(nav, />DEMO<|data-demo|roleSelect/);
  assert.match(read("src/components/main-content.tsx"), /\{!isClientsStudioPath\(pathname\) && \(/);
});

test("OGS-299: bỏ dòng mô tả dưới tiêu đề màn Khách hàng (trang + vi / en) — OGS-356 dòng phụ mới theo mockup nằm ở phần đầu Client Studio", () => {
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.doesNotMatch(page, /t\("moTa"\)|data-page-subtitle/);
  for (const lang of ["vi", "en"]) {
    const clients = JSON.parse(read(`messages/${lang}.json`)).components.clients;
    assert.equal(clients.screen, undefined, lang);
  }
  assert.doesNotMatch(read("messages/vi.json"), /Danh sách, hồ sơ và việc trong đúng phạm vi quyền\./);
  // Tab Danh sách nạp số liệu cột thêm bằng truy vấn gộp (loadClientListRows), chỉ ở tab này.
  assert.match(page, /loadClientListRows\(session, scoped\)/);
});

test("OGS-299: bảng gọn điện thoại chỉ bật ở Lịch livestream — Working link giữ dạng riêng; Danh sách (OGS-357) dùng thẻ, Client 360 (OGS-358) không còn bảng", () => {
  const compactCount = (file: string) => (read(file).match(/compact=\{\{ columns: /g) ?? []).length;
  // OGS-357: tab Danh sách dùng thẻ khách của mockup Tab 1 (.mobilecards) thay bảng gọn.
  assert.equal(compactCount("src/components/clients/clients-list-tab.tsx"), 0);
  // OGS-358: Client 360 dựng theo mockup Tab 2 (khối + dòng, không bảng) — Nhãn hàng / Đầu mối / Pháp lý / Dự án không còn bảng gọn.
  assert.equal(compactCount("src/components/clients/clients-overview-tab.tsx"), 0);
  assert.equal(compactCount("src/components/clients/clients-info-tab.tsx"), 0);
  assert.doesNotMatch(read("src/components/clients/clients-overview-tab.tsx"), /ClientsTable|ProjectRows/);
  assert.equal(compactCount("src/components/clients/clients-commerce-tab.tsx"), 1);
  assert.equal(compactCount("src/components/clients/clients-links-tab.tsx"), 0);
  // OGS-302: bảng Working link tách ra src/components/working-links/working-link-board.tsx (dùng chung với Working File).
  assert.match(read("src/components/working-links/working-link-board.tsx"), /mobileList=\{<LinkRows /);
  // mobileList thắng compact trong bảng dùng chung.
  const ui = read("src/components/clients/clients-ui.tsx");
  assert.ok(ui.indexOf("mobileList !== undefined ?") < ui.indexOf(") : compact ? ("));
  // Tiêu đề bảng gọn dính khi cuộn.
  assert.match(ui, /sticky top-0 z-\[1\] h-9/);
});

test("OGS-357 tab Danh sách: List 6 cột đúng thứ tự mockup, bấm dòng mở Client 360, điện thoại hiện thẻ thay bảng", () => {
  const list = read("src/components/clients/clients-list-tab.tsx");
  const heads = [...list.matchAll(/<th(?: className="num")?>\{t\("cot\.(\w+)"\)\}<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ["khachHang", "trangThai", "pic", "nhan", "prj", "maCus"]);
  assert.match(list, /const href = clientRowHref\(spaceId, r\);\n\s+return \(\n\s+<tr key=\{r\.id\} data-client=\{r\.code \?\? r\.id\} onClick=\{\(\) => router\.push\(href\)\}>/);
  assert.match(list, /<div className="mobilecards" data-clients-mobile-cards>/);
  assert.doesNotMatch(list, /industries|brandCount|nganh/);
  // CSS mockup khoá trong .cslist; điện thoại ẩn bảng, hiện thẻ, cột Kanban 80vw.
  const css = read("src/components/clients/clients-list.css");
  const selectors = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@media[^{]+\{/g, "")
    .split("}")
    .map((block) => block.split("{")[0].trim())
    .filter((sel) => sel && !sel.startsWith("--"));
  for (const group of selectors) for (const sel of group.split(",")) assert.match(sel.trim(), /^\.cslist(\s|$|\.|\[)/, sel);
  const phone = css.slice(css.indexOf("@media (max-width: 600px)"));
  assert.match(phone, /\.cslist \.tablewrap \{\n\s+display: none;/);
  assert.match(phone, /\.cslist \.mobilecards \{\n\s+display: block;/);
  assert.match(phone, /\.cslist \.lane \{\n\s+min-width: 80vw;/);
  assert.match(phone, /\.cslist \.money \.stat:last-child \{\n\s+grid-column: 1\/-1;/);
});

test("OGS-357 khối Tổng quan danh mục: máy chủ chỉ tính / gửi tiền cho CEO / Tài chính (canSeePortfolioMoney) — Quản lý, Staff không có số nào", () => {
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.match(page, /canSeePortfolioMoney\(viewer\) \? loadPortfolioFinance\(session, scoped\) : Promise\.resolve\(null\)/);
  assert.match(page, /finance=\{finance\}/);
  assert.match(page, /canDrag=\{viewer\.can\.dragKanban\}/);
  const server = read("src/lib/crm/clients-screen-server.ts");
  const fin = body(server, "loadPortfolioFinance");
  // Cùng hàm tài chính của Client 360, mỗi PRJ 1 lần.
  assert.match(fin, /uniqueProjectOwners\(/);
  assert.match(fin, /buildClientsOverview\(/);
  // OGS-447: Giá trị HĐ theo dự án như cũ; Đã thu / Còn phải thu theo mọi hóa đơn của các khách đang xem.
  assert.match(fin, /loadCustomerInvoiceMoney\(customerIds\)/);
  assert.match(fin, /return clientFinance\(overview\.totals\.contractValue, totalCustomerInvoiceMoney\(invoiceMoney\.values\(\)\)\);/);
  assert.match(read("src/components/clients/clients-list-tab.tsx"), /\{finance && \(/);
});

test("OGS-357 Kanban: hủy khách kiểm vai CEO / Quản lý TRƯỚC khi đọc khách, ghi qua updateCustomer; cột khác cùng luật dải trạng thái (OGS-394)", () => {
  const src = read("src/actions/clients-screen.ts");
  const b = body(src, "changeClientStatusFromScreen");
  const at = b.indexOf("if (!canCreateClient(session.user.workScope, session.user.role === \"SYSTEM\")) throw new ActionError(CLIENT_LIST_MSG.statusDenied);");
  assert.ok(at > 0, "thiếu kiểm vai");
  for (const later of ["screenCustomer(", "updateCustomer("]) assert.ok(b.indexOf(later) > at, `${later} chạy trước khi kiểm vai`);
  assert.match(b, /screenCustomer\(session, spaceId, customerId\)/);
  assert.match(b, /if \(status !== "CANCELLED"\) return changeClientStatusFromStrip\(spaceId, customerId, status\);/);
  assert.ok(b.indexOf("changeClientStatusFromStrip(") < at, "cột khác Hủy đi theo luật dải trạng thái");
  assert.match(b, /updateCustomer\(access\.customer\.id, \{ status, cancelReason:/);
  // Dải trạng thái: khách phải thuộc space đang mở + trong phạm vi xem; ghi qua setCustomerStatus (luật chọn tay).
  const strip = body(src, "changeClientStatusFromStrip");
  assert.match(strip, /if \(!isStatusStripCell\(status\)\) throw new ActionError\(STATUS_RULE_MSG\.stripCellInvalid\);/);
  assert.ok(strip.indexOf("screenCustomer(session, spaceId, customerId)") < strip.indexOf("setCustomerStatus("));
  // Giao diện: chỉ người kéo được mới có kéo thả / nút đổi trạng thái; điện thoại không kéo thả.
  const kanban = read("src/components/clients/clients-status-tab.tsx");
  assert.match(kanban, /const dragEnabled = canDrag && !phone;/);
  assert.match(kanban, /draggable=\{dragEnabled && !saving\}/);
  assert.match(kanban, /\{canDrag && \(\n\s+<div className="kmove"/);
  assert.match(kanban, /\{dragEnabled && dragId && \(/);
  assert.match(kanban, /const lanes = buildKanbanLanes\(rows\);/);
});

test("OGS-356 API: PATCH /clients/:id và POST /clients/:id/contacts kiểm vai CEO / Quản lý kinh doanh TRƯỚC khi đọc / ghi (Staff là PIC vẫn bị 403)", () => {
  const src = read("src/lib/crm/clients-server.ts");
  assert.match(src, /function assertCanManage\(session: AuthSession\): void \{\n\s+if \(!canCreateClient\(session\.user\.workScope, isBot\(session\)\)\) throw new ActionError\(CLIENT_INFO_MSG\.manageDenied\);/);
  for (const fn of ["patchClient", "createClientContact"]) {
    const b = body(src, fn);
    const at = b.indexOf("assertCanManage(session)");
    assert.ok(at > 0, `${fn}: thiếu kiểm vai`);
    for (const later of ["updateCustomer(", "loadCustomerAccess(", "db.$transaction("]) {
      const i = b.indexOf(later);
      if (i >= 0) assert.ok(i > at, `${fn}: ${later} chạy trước khi kiểm vai`);
    }
  }
  // Câu lỗi đó → 403 ở khung route.
  const route = read("src/lib/crm/clients-route.ts");
  // OGS-360 thêm câu của tab Công việc vào cùng dòng 403.
  assert.match(route, /if \(message === CLIENT_INFO_MSG\.manageDenied \|\|[^\n]*\) return 403;\n[\s\S]*return clientApiErrorStatus\(message\);/);
  assert.match(route, /throw new ApiV1Error\(clientsErrorStatus\(err\.message\), err\.message\)/);
  // Tạo khách / nhãn vẫn chỉ CEO / Quản lý.
  assert.match(body(src, "createClient"), /^[^]*?assertCanCreate\(session\)/);
  assert.match(body(src, "createClientBrand"), /assertCanCreate\(session\)/);
});
