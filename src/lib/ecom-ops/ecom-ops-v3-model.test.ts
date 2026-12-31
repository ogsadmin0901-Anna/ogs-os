import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ECOM_ACCEPTANCE,
  ECOM_ACCEPTANCE_5_1_V3,
  ECOM_OPS_STEPS_V2,
  ECOM_OPS_STEPS_V3,
  ECOM_OPS_TEMPLATE_NAME,
  activeSteps,
  fullGrid,
  planBrandOps,
} from "@/lib/ecom-ops/ecom-ops-model";
import { previewRows } from "@/lib/process-templates/checklist-rows-model";
import { ECOM_OPS_TEMPLATE_V2, ECOM_OPS_TEMPLATE_V3, PROCESS_TEMPLATE_SEEDS } from "@/lib/process-templates/seed-data";

// OGS-429 — bản 3 mẫu "E-commerce · Vận hành" (chỉ đổi dòng nghiệm thu 5.1) + bỏ qua bước đã tắt khi tự sinh kỳ / Áp mẫu + file SQL ghi các
// bản code đã nạp trước đây.

const OLD = "(số giờ: chưa xác nhận)";
const NEW = "(trong 4 giờ làm việc)";

test("AC10: bản 3 khác bản 2 đúng 1 chỗ — dòng 5.1 có '(trong 4 giờ làm việc)' thay '(số giờ: chưa xác nhận)'", () => {
  assert.equal(ECOM_OPS_STEPS_V3.length, ECOM_OPS_STEPS_V2.length);
  const diffs: string[] = [];
  ECOM_OPS_STEPS_V3.forEach((s3, i) => {
    const s2 = ECOM_OPS_STEPS_V2[i];
    for (const k of Object.keys(s2) as (keyof typeof s2)[]) if (s2[k] !== s3[k]) diffs.push(`${s2.stepKey}.${k}`);
  });
  assert.deepEqual(diffs, ["am-issue.description"]);
  const d2 = ECOM_OPS_STEPS_V2.find((s) => s.stepKey === "am-issue")!.description!;
  const d3 = ECOM_OPS_STEPS_V3.find((s) => s.stepKey === "am-issue")!.description!;
  assert.equal(d3, d2.replace(OLD, NEW));
  assert.ok(d2.includes(OLD) && !d2.includes(NEW));
  assert.ok(d3.includes(NEW) && !d3.includes(OLD));
  assert.equal(
    ECOM_ACCEPTANCE_5_1_V3,
    "5.1: Chuyển trực tiếp các lỗi duyệt sản phẩm, giới hạn ngành hàng hoặc sự cố kỹ thuật tới AM. Nghiệm thu team theo giờ chuyển lỗi cho AM (trong 4 giờ làm việc). Giờ AM trả lời chỉ để theo dõi, quá 48 giờ thì báo client.",
  );
  assert.equal(ECOM_ACCEPTANCE_5_1_V3, ECOM_ACCEPTANCE["5.1"].replace(OLD, NEW));
  // Bản 2 giữ nguyên chữ cũ (ecom-ops-v2-model.test.ts khoá nguyên văn).
  assert.ok(ECOM_ACCEPTANCE["5.1"].includes(OLD));
});

test("bản 3 nạp bằng code: cùng tên mẫu, mã bản code riêng, ghi chú theo spec, nạp sau bản 2", () => {
  assert.equal(ECOM_OPS_TEMPLATE_V3.name, ECOM_OPS_TEMPLATE_NAME);
  assert.equal(ECOM_OPS_TEMPLATE_V3.version, 3);
  assert.equal(ECOM_OPS_TEMPLATE_V3.codeKey, "ecom-ops@3");
  assert.equal(ECOM_OPS_TEMPLATE_V3.note, "Đổi nghiệm thu 5.1: chuyển lỗi cho AM trong 4 giờ làm việc");
  assert.equal(ECOM_OPS_TEMPLATE_V3.description, ECOM_OPS_TEMPLATE_V2.description);
  assert.deepEqual(
    ECOM_OPS_TEMPLATE_V3.steps.map((s) => ({ ...s, description: null })),
    ECOM_OPS_TEMPLATE_V2.steps.map((s) => ({ ...s, description: null })),
  );
  const keys = PROCESS_TEMPLATE_SEEDS.map((t) => t.codeKey);
  assert.equal(new Set(keys).size, keys.length, "mã bản code bị trùng");
  assert.ok(keys.indexOf("ecom-ops@2") < keys.indexOf("ecom-ops@3"));
});

test("AC9: file SQL ghi mã cho MỌI bản code đã nạp trước OGS-429 (đúng tên + số), không ghi bản 3", () => {
  const sql = readFileSync(join(__dirname, "..", "..", "..", "prisma", "sql", "2026-12-31-ogs429-template-edit.sql"), "utf8");
  assert.ok(!/^\s*(BEGIN|COMMIT)\s*;/im.test(sql), "file SQL không tự BEGIN / COMMIT");
  assert.ok(!/^\s*\\/m.test(sql), "không lệnh psql");
  const rows = [...sql.matchAll(/\('([^']+)', (\d+), '([^']+)'\)/g)].map((m) => `${m[1]}#${m[2]}#${m[3]}`);
  const before = PROCESS_TEMPLATE_SEEDS.filter((t) => t.codeKey !== "ecom-ops@3").map((t) => `${t.name}#${t.version}#${t.codeKey}`);
  assert.deepEqual([...rows].sort(), [...before].sort());
  assert.ok(!sql.includes("ecom-ops@3"));
  assert.match(sql, /SET LOCAL ogs\.process_template_backfill = 'on'/);
  assert.match(sql, /"code_key" IS NULL/);
});

const BRAND = "b1";
const today = "2027-01-04"; // thứ Hai, ngày làm việc
const allOn = fullGrid([
  { platform: "shopee", group: "OPS", enabled: true },
  { platform: "shopee", group: "ADS", enabled: true },
  { platform: "shopee", group: "REP", enabled: true },
  { platform: "shopee", group: "CAM", enabled: true },
]);
const asPlan = (steps: readonly { stepKey: string }[], off: Set<string> = new Set()) =>
  ECOM_OPS_STEPS_V3.filter((s) => steps.some((x) => x.stepKey === s.stepKey)).map((s, i) => ({ ...s, order: i + 1, enabled: !off.has(s.stepKey) }));

test("AC3: mục con đã tắt không sinh; việc cha tắt → không sinh cả mục con; tick lại thì có lại", () => {
  const plan = (off: Set<string>) => planBrandOps({ brandId: BRAND, steps: asPlan(ECOM_OPS_STEPS_V3, off), cells: allOn, today, holidays: new Set() });
  const on = plan(new Set());
  const daily = on.find((p) => p.parent.stepKey === "daily" && p.platform === "shopee")!;
  assert.ok(daily.children.some((c) => c.step.stepKey === "daily-cs"));
  const offKid = plan(new Set(["daily-cs"]));
  const daily2 = offKid.find((p) => p.parent.stepKey === "daily" && p.platform === "shopee")!;
  assert.equal(daily2.children.some((c) => c.step.stepKey === "daily-cs"), false);
  assert.equal(daily2.children.length, daily.children.length - 1);
  assert.equal(daily2.dedupeKey, daily.dedupeKey, "khoá kỳ không đổi → không sinh trùng kỳ đang chạy");
  const offParent = plan(new Set(["daily"]));
  assert.equal(offParent.some((p) => p.parent.stepKey === "daily"), false);
  assert.ok(offParent.some((p) => p.parent.stepKey === "daily-report"));
  // Việc cha không có mục con đã tắt → không sinh.
  assert.equal(plan(new Set(["daily-report"])).some((p) => p.parent.stepKey === "daily-report"), false);
});

test("AC4: lên phiên bản mới giữa kỳ (đổi tên, thêm mục) → khoá chống trùng của kỳ đang chạy giữ nguyên", () => {
  const v2 = planBrandOps({ brandId: BRAND, steps: asPlan(ECOM_OPS_STEPS_V2), cells: allOn, today, holidays: new Set() });
  const edited = asPlan(ECOM_OPS_STEPS_V3).map((s) => (s.stepKey === "daily" ? { ...s, title: "Checklist Daily mới" } : s));
  edited.push({ ...edited.find((s) => s.stepKey === "daily-cs")!, stepKey: "s-new1", title: "Mục mới", order: 999 });
  const v3 = planBrandOps({ brandId: BRAND, steps: edited, cells: allOn, today, holidays: new Set() });
  assert.deepEqual(v3.map((p) => p.dedupeKey).sort(), v2.map((p) => p.dedupeKey).sort());
});

test("Áp mẫu: bước đã tắt (và mục con của việc cha tắt) không có dòng — không chọn / không tạo được", () => {
  const steps = ECOM_OPS_STEPS_V3.map((s, i) => ({ ...s, id: `id-${s.stepKey}`, order: i + 1, enabled: !["campaign", "live-sample"].includes(s.stepKey) }));
  const rows = previewRows(steps, ["shopee"]);
  assert.equal(rows.some((r) => r.step.stepKey === "campaign" || r.step.parentStepKey === "campaign"), false);
  assert.equal(rows.some((r) => r.step.stepKey === "live-sample"), false);
  assert.ok(rows.some((r) => r.step.stepKey === "live-host"));
  // Thiếu cột enabled (dữ liệu cũ) = bật.
  assert.equal(activeSteps([{ stepKey: "a", parentStepKey: null }, { stepKey: "b", parentStepKey: "a" }]).length, 2);
});
