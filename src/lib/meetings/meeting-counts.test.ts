import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// OGS-371 AC2 — cuộc họp nằm trên lịch (TimeBlock), không phải Task: các số Task / Done / KPI / Workload / thẻ CEO không đọc
// bảng lịch nên tạo cuộc họp không làm đổi số. Test chặn ai đó vô tình đếm lịch vào các số này.

const ROOT = join(process.cwd(), "src", "lib");
const COUNT_FILES = [
  "workload-server.ts",
  "workload-model.ts",
  "workload-period-model.ts",
  "my-work-v3-model.ts",
  ...readdirSync(join(ROOT, "ceo"))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => join("ceo", name)),
];

test("OGS-371 AC2: số Task / Done / KPI / Workload / thẻ CEO không đọc lịch (cuộc họp không bị đếm)", () => {
  const offenders = COUNT_FILES.filter((file) => /\btimeBlock\b|time_block/.test(readFileSync(join(ROOT, file), "utf8")));
  assert.deepEqual(offenders, []);
});
