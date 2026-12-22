import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-196 AC3: Trang chủ W02 chặn vai ở MÁY CHỦ — trang gọi forbidden() và API trả 403 TRƯỚC khi đọc dữ liệu thẻ nào; API chỉ trả qua
// homeApiDto (dựng lại từng trường); truy vấn tiền chỉ đọc 3 cột của HĐ.

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("trang /overview/home: kiểm canOpenHome rồi forbidden() trước khi dựng thẻ", () => {
  const src = read("src/app/(dashboard)/overview/home/page.tsx");
  assert.doesNotMatch(src, /UnderConstruction/);
  const guard = src.indexOf("if (!(await canOpenHome(session))) forbidden();");
  assert.ok(guard > 0, "thiếu chặn vai");
  for (const card of ["<TodayTasksCard", "<MyCustomersCard", "<CompanyNoticesCard", "<OnboardingCard"]) {
    assert.ok(src.indexOf(card) > guard, `${card} phải sau chặn vai`);
  }
});

test("GET /api/v1/home: 403 khi không được mở, kiểm trước khi đọc; trả qua homeApiDto", () => {
  const src = read("src/app/api/v1/home/route.ts");
  const guard = src.indexOf("if (!(await canOpenHome(session))) throw new ApiV1Error(403");
  assert.ok(guard > 0, "thiếu 403");
  assert.ok(src.indexOf("loadManagerStaffHome(session)") > guard);
  assert.match(src, /return homeApiDto\(await loadManagerStaffHome\(session\)\)/);
});

test("đọc dữ liệu Trang chủ: select tường minh, HĐ chỉ đọc dự án / trạng thái / giá trị chưa VAT", () => {
  const src = read("src/lib/home/manager-staff-home.ts");
  assert.doesNotMatch(src, /include:/, "không dùng include (trả nguyên bản ghi)");
  for (const m of src.matchAll(/db\.\w+\.findMany\(\{/g)) {
    const body = src.slice(m.index, src.indexOf("})", m.index) + 2);
    assert.match(body, /select:/, `truy vấn thiếu select: ${body.slice(0, 60)}`);
  }
  assert.match(src, /select: \{ projectId: true, status: true, valueExVat: true \}/);
  assert.doesNotMatch(src, /paid|receivable|budget|invoice|fileUrl|attachment/i);
});
