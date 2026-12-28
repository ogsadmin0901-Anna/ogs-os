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
  // Nút chính theo tab + vai (máy chủ tính).
  assert.match(src, /action=\{clientsMainAction\(tab, viewer, selected !== null\)\}/);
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

test("màn Áp mẫu việc: Nhân sự 403, Tài chính → tab Công việc, vai không áp được mẫu → khung cảnh báo", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/apply-template/page.tsx");
  assert.match(src, /if \(!viewer\.canEnter\) forbidden\(\);/);
  assert.match(src, /if \(viewer\.kind === "finance"\) redirect\(commerceTabHref\(spaceId, source\)\);/);
  assert.match(src, /if \(!viewer\.can\.applyTemplate\) \{/);
});

test("AC1: hồ sơ khách cũ /customers/<id> chỉ còn chuyển hướng (không dựng hồ sơ 5 tab / phần Hoạt động)", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/[customerId]/page.tsx");
  assert.match(src, /redirect\(id \? legacyProfileHref\(spaceId, id, sp\) : clientsBase\(spaceId\)\)/);
  assert.doesNotMatch(src, /CustomerActivities|CommentsSection|CustomerTimelinePanel/);
});

test("OGS-356 khung: thanh dưới cố định chỉ ≤ 600px, thanh tab ngang mọi cỡ; khung không in tiêu đề ở màn Client Studio", () => {
  const nav = read("src/components/clients/clients-nav.tsx");
  assert.match(nav, /data-clients-bottom-bar\n\s+className="no-print fixed inset-x-0 [^"]*hidden [^"]*max-\[600px\]:flex"/);
  assert.match(nav, /data-clients-tabs/);
  // UI/UX: khung cha có transform (animate-fade-in) → thanh dưới phải portal ra document.body mới cố định theo màn hình.
  assert.match(nav, /createPortal\(\s*<nav[^>]*data-clients-bottom-bar[\s\S]*?<\/nav>,\s*document\.body,?\s*\)/);
  // Đổi tab cuộn lên đầu trang.
  assert.equal((nav.match(/onClick=\{scrollToTop\}/g) ?? []).length, 2);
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

test("OGS-299: bảng gọn điện thoại chỉ bật ở Danh sách, Nhãn hàng, Đầu mối, Lịch livestream — Pháp lý, Dự án, Working link giữ dạng riêng", () => {
  const compactCount = (file: string) => (read(file).match(/compact=\{\{ columns: /g) ?? []).length;
  assert.equal(compactCount("src/components/clients/clients-list-tab.tsx"), 1);
  assert.equal(compactCount("src/components/clients/clients-overview-tab.tsx"), 1);
  assert.equal(compactCount("src/components/clients/clients-info-tab.tsx"), 2);
  assert.equal(compactCount("src/components/clients/clients-commerce-tab.tsx"), 1);
  assert.equal(compactCount("src/components/clients/clients-links-tab.tsx"), 0);
  // Pháp lý / Dự án / Working link vẫn dùng dòng gọn riêng (mobileList) — OGS-285, OGS-287, OGS-293.
  assert.match(read("src/components/clients/clients-info-tab.tsx"), /mobileList=\{/);
  assert.match(read("src/components/clients/clients-overview-tab.tsx"), /mobileList=\{<ProjectRows /);
  // OGS-302: bảng Working link tách ra src/components/working-links/working-link-board.tsx (dùng chung với Working File).
  assert.match(read("src/components/working-links/working-link-board.tsx"), /mobileList=\{<LinkRows /);
  // mobileList thắng compact trong bảng dùng chung.
  const ui = read("src/components/clients/clients-ui.tsx");
  assert.ok(ui.indexOf("mobileList !== undefined ?") < ui.indexOf(") : compact ? ("));
  // Tiêu đề bảng gọn dính khi cuộn.
  assert.match(ui, /sticky top-0 z-\[1\] h-9/);
});

test("OGS-299: bảng máy tính tab Danh sách (tiêu đề dính, không cuộn ngang) tự co ở 768–1279px", () => {
  const list = read("src/components/clients/clients-list-tab.tsx");
  assert.match(list, /stickyHeader/);
  // Ô Khách chiếm phần còn lại + cắt "…"; Ngành chỉ hiện từ 1280px; tiêu đề cột số xuống dòng được.
  assert.match(list, /\{ \.\.\.nameColumn\(\), className: "w-full max-w-0" \}/);
  assert.match(list, /className: "hidden whitespace-nowrap xl:table-cell"/);
  assert.equal((list.match(/wrapHeader: true/g) ?? []).length, 2);
  assert.doesNotMatch(list, /max-w-\[320px\]/);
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
