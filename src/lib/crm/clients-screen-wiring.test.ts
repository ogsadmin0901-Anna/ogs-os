import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-247 — nối dây luật quyền ở MÁY CHỦ của màn Khách hàng V6.3 (không chỉ ẩn nút): thao tác ghi kiểm vai CEO / Commercial Manager trước khi
// đọc / ghi; Finance không có tab Vận hành thương mại (đổi URL về Tổng quan, máy chủ không dựng nội dung); link cũ hồ sơ khách chuyển hướng.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** Thân 1 hàm export async trong file (đến hàm export kế tiếp). */
function body(src: string, name: string): string {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, `không thấy ${name}`);
  const next = src.indexOf("\nexport ", start + 10);
  return src.slice(start, next < 0 ? undefined : next);
}

test("thêm đầu mối / sửa thông tin khách / áp mẫu việc: kiểm vai (canCreateClient) TRƯỚC khi đọc khách hay ghi", () => {
  const src = read("src/actions/clients-screen.ts");
  for (const [fn, guard] of [
    ["addClientContactFromScreen", "assertCanManage(session)"],
    ["updateClientInfoFromScreen", "assertCanManage(session)"],
    ["applyTemplateFromClients", "canCreateClient(session.user.workScope"],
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

test("màn chính: Finance mở thẳng Vận hành thương mại → redirect Tổng quan; tab đó còn chặn thêm 1 lớp; khách ngoài phạm vi → Không có quyền", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.match(src, /if \(hiddenTabRequested\(sp\.tab, visible\)\) redirect\(clientsTabHref\(spaceId, "overview", customerId\)\)/);
  assert.match(src, /if \(!viewer\.canSeeCommerce\) return <ScreenForbidden \/>;/);
  assert.match(src, /if \(picked === "forbidden"\) return <ScreenForbidden \/>;/);
  assert.match(src, /if \(customerId && !rows\.some\(\(r\) => r\.id === customerId\)\) return <ScreenForbidden \/>;/);
  // Cây việc chỉ đọc khách trong phạm vi vai (loadClientRows → rows).
  assert.match(read("src/lib/crm/clients-work-tree-server.ts"), /const ids = customerIds\.filter\(\(id\) => inScope\.has\(id\)\)/);
  assert.match(read("src/lib/crm/clients-info-server.ts"), /const row = rows\.find\(\(r\) => r\.id === customerId\);\n  if \(!row\) return null;/);
});

test("màn Áp mẫu việc: Finance → Tổng quan, vai không phải CEO / Manager → khung cảnh báo", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/apply-template/page.tsx");
  assert.match(src, /if \(!viewer\.canSeeCommerce\) redirect\(clientsTabHref\(spaceId, "overview"\)\)/);
  assert.match(src, /if \(!viewer\.canManage\) \{/);
});

test("AC7: hồ sơ khách cũ /customers/<id> chỉ còn chuyển hướng (không dựng hồ sơ 5 tab / phần Hoạt động)", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/[customerId]/page.tsx");
  assert.match(src, /redirect\(id \? legacyProfileHref\(spaceId, id, sp\.tab\) : clientsBase\(spaceId\)\)/);
  assert.doesNotMatch(src, /CustomerActivities|CommentsSection|CustomerTimelinePanel/);
});

test("OGS-299: bỏ dòng mô tả dưới tiêu đề màn Khách hàng (trang + vi / en)", () => {
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.doesNotMatch(page, /t\("moTa"\)|data-page-subtitle/);
  for (const lang of ["vi", "en"]) {
    const screen = JSON.parse(read(`messages/${lang}.json`)).components.clients.screen;
    assert.equal(screen.moTa, undefined, lang);
  }
  assert.doesNotMatch(read("messages/vi.json"), /Danh sách, hồ sơ và việc trong đúng phạm vi quyền\./);
  // Tab Danh sách nạp số liệu cột thêm bằng truy vấn gộp (loadClientListRows), chỉ ở tab này.
  assert.match(page, /loadClientListRows\(session, rows\)/);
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
