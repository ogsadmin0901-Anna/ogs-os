import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-271 — nối dây luật quyền Ở MÁY CHỦ của tab Working link (không chỉ ẩn nút): danh sách cắt dòng Internal ngay trong câu truy vấn; mọi
// thao tác ghi kiểm phạm vi khách + xem được dòng + quyền của thao tác TRƯỚC khi ghi DB.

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

test("AC4: danh sách lọc dòng Internal ngay trong câu truy vấn (workingLinkVisibleWhere), chỉ với khách trong phạm vi", () => {
  const src = read("src/lib/crm/customer-working-link-server.ts");
  const b = body(src, "loadCustomerWorkingLinks");
  assert.match(b, /const row = rows\.find\(\(r\) => r\.id === customerId\);\n  if \(!row\) return null;/);
  assert.match(b, /where: \{ AND: \[\{ customerId: customer\.id \}, workingLinkVisibleWhere\(actor, customer\.ownerId\)\] \}/);
});

test("AC2 / AC4 / AC5: thêm / sửa / đổi trạng thái / xoá kiểm quyền trước khi ghi", () => {
  const src = read("src/actions/customer-working-links.ts");
  // Dòng không xem được = không tồn tại (cùng câu với dòng không có thật).
  const vis = src.slice(src.indexOf("async function visibleLink("), src.indexOf("const revalidate"));
  before(vis, "scopedCustomer(session, spaceId, link.customerId)", "canSeeWorkingLink(actor, customer.ownerId, link)", "visibleLink");
  assert.match(vis, /if \(!canSeeWorkingLink\(actor, customer\.ownerId, link\)\) throw new ActionError\(WORKING_LINK_MSG\.notFound\)/);

  const create = body(src, "createCustomerWorkingLink");
  before(create, "scopedCustomer(session, spaceId, customerId)", "db.customerWorkingLink.create(", "createCustomerWorkingLink");
  before(create, "canAddWorkingLink(actor)", "db.customerWorkingLink.create(", "createCustomerWorkingLink");
  before(create, "parseWorkingLinkInput(columns, draft)", "db.customerWorkingLink.create(", "createCustomerWorkingLink");
  assert.match(create, /internal: parsed\.value\.internal,\n      createdById: session\.user\.id/);

  for (const [fn, guard, write] of [
    ["updateCustomerWorkingLink", "canEditWorkingLink(actor, customer.ownerId, link)", "db.customerWorkingLink.update("],
    ["setCustomerWorkingLinkStatus", "canEditWorkingLink(actor, customer.ownerId, link)", "db.customerWorkingLink.update("],
    ["deleteCustomerWorkingLink", "canDeleteWorkingLink(actor, customer.ownerId, link)", "db.customerWorkingLink.delete("],
  ] as const) {
    const b = body(src, fn);
    before(b, "visibleLink(session, spaceId, linkId)", write, fn);
    before(b, guard, write, fn);
  }
  // Cờ internal tính lại mỗi lần sửa (đổi Source sang Internal → người không còn quyền không thấy dòng nữa).
  const update = body(src, "updateCustomerWorkingLink");
  before(update, "parseWorkingLinkInput(columns, draft,", "db.customerWorkingLink.update(", "updateCustomerWorkingLink");
  assert.match(update, /internal: parsed\.value\.internal \}/);
});

test("màn chính: tab Working link — khách ngoài phạm vi / đã xoá → Không có quyền; chưa chọn khách → bảng Tất cả khách (OGS-359)", () => {
  const src = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  // OGS-356: khách trên URL ngoài phạm vi → Không có quyền cho mọi tab cần 1 khách (TabBody), trước khi nạp gì.
  assert.match(src, /if \(tab !== "list" && requested && !selected\) return <ScreenForbidden \/>;/);
  const i = src.indexOf("async function LinksBody(");
  assert.ok(i > 0);
  const b = src.slice(i, src.indexOf("async function WorkBody("));
  // OGS-359: chỉ khách trong phạm vi (rows); chưa chọn khách → mọi khách trong rows; trang đầu theo bộ lọc mặc định.
  assert.match(b, /loadWorkingLinkStudio\(session, spaceId, rows, \{\n    customerId: selected\?\.id \?\? null,\n    query: DEFAULT_STUDIO_QUERY,/);
  assert.match(b, /if \(!page\) return <ScreenForbidden \/>;/);
});

test("sửa cột (dùng chung mọi khách): chỉ CEO / Manager — kiểm quyền trước khi ghi DB; cột hệ thống không xoá", () => {
  const src = read("src/actions/customer-working-link-columns.ts");
  const guard = src.slice(src.indexOf("async function assertConfigure("), src.indexOf("async function findColumn("));
  assert.match(guard, /if \(!canConfigureWorkingLinkColumns\(actor\)\) throw new ActionError\(WORKING_LINK_COLUMN_MSG\.configDenied\)/);
  for (const [fn, write] of [
    ["createWorkingLinkColumn", "db.customerWorkingLinkColumn.create("],
    ["updateWorkingLinkColumn", "db.$transaction("],
    ["setWorkingLinkColumnHidden", "db.customerWorkingLinkColumn.update("],
    ["reorderWorkingLinkColumns", "db.$transaction("],
    ["deleteWorkingLinkColumn", "db.$transaction("],
  ] as const) {
    before(body(src, fn), "assertConfigure(session, spaceId)", write, fn);
  }
  before(body(src, "deleteWorkingLinkColumn"), "if (isLockedColumn(column)) throw", "db.$transaction(", "deleteWorkingLinkColumn");
  before(body(src, "setWorkingLinkColumnHidden"), "canHideColumn(column)", "db.customerWorkingLinkColumn.update(", "setWorkingLinkColumnHidden");
});

test("AC6: URL mở ở tab mới, không lộ trang gốc", () => {
  // OGS-302: ô của bảng tách ra src/components/working-links/ (dùng chung với Working File).
  const src = read("src/components/working-links/working-link-cells.tsx");
  assert.match(src, /target="_blank"\n\s+rel="noopener noreferrer"/);
});
