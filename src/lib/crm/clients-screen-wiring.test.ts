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
