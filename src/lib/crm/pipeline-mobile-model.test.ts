import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { activeFilterCount, pickMobileStage } from "./pipeline-mobile-model";

const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("OGS-256: nút Lọc đếm số BỘ LỌC đang bật (không đếm số giá trị đã chọn)", () => {
  assert.equal(activeFilterCount([[], [], [], []]), 0);
  assert.equal(activeFilterCount([["a", "b", "c"], [], ["x"], []]), 2);
  assert.equal(activeFilterCount([["a"], ["b"], ["c"], ["d"]]), 4);
});

test("OGS-256: chip mặc định = trạng thái đầu tiên có thương vụ; chip đã bấm được giữ", () => {
  const stages = [
    { id: "lead", deals: [] },
    { id: "pitch", deals: [1, 2, 3] },
    { id: "deal", deals: [1] },
  ];
  assert.equal(pickMobileStage(stages, null), "pitch");
  assert.equal(pickMobileStage(stages, "lead"), "lead", "đã bấm chip trống → vẫn giữ (hiện Chưa có thương vụ)");
  assert.equal(pickMobileStage(stages, "deal"), "deal");
  assert.equal(pickMobileStage(stages, "da-xoa"), "pitch", "chip đã bấm không còn → về chip đầu có thương vụ");
  assert.equal(pickMobileStage([{ id: "a", deals: [] }, { id: "b", deals: [] }], null), "a", "mọi trạng thái trống → trạng thái đầu");
  assert.equal(pickMobileStage([], null), null);
});

test("OGS-256: màn Khách hàng — bỏ dòng tên vai lẻ; thanh trên điện thoại ghi Khách hàng (không ghi tên space Clients)", () => {
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.doesNotMatch(page, /tRole|v63Nav\.role/);
  const header = read("src/components/os/app-header.tsx");
  assert.match(header, /isClientsAreaPath\(pathname\)/);
  const vi = JSON.parse(read("messages/vi.json"));
  assert.equal(vi.common.nav.label.crm, "Khách hàng");
});

test("OGS-256: tab Tình trạng trên điện thoại — đủ 4 bộ lọc trong bảng chọn, chữ mới có cả vi / en", () => {
  const board = read("src/components/spaces/pipeline-board.tsx");
  // Bảng chọn dùng tấm trượt từ đáy có sẵn.
  assert.match(board, /<MobileSheet\b/);
  for (const key of ["nguoiKhaiThac", "nguonLead", "dichVu"]) assert.match(board, new RegExp(`t\\("${key}"\\)`));
  const vi = JSON.parse(read("messages/vi.json")).components.spaces.pipelineBoard;
  const en = JSON.parse(read("messages/en.json")).components.spaces.pipelineBoard;
  assert.equal(vi.loc, "Lọc");
  assert.equal(vi.locSo, "Lọc · {count}");
  assert.equal(vi.xoaLoc, "Xoá lọc");
  assert.equal(vi.xong, "Xong");
  assert.equal(vi.chuaCoDeal, "Chưa có thương vụ");
  for (const key of ["loc", "locSo", "xong", "chipTrangThai", "trangThaiThuongVu"]) assert.ok(vi[key] && en[key], key);
});
