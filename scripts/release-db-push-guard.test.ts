// OGS-230: bước 3 của phát hành (server/ogs-os-release.sh) — bộ kiểm "chỉ thêm" (Python nhúng trong script) và index chống trùng mã TASK.
// Lượt 40 → 50 đỏ vì SQL Prisma có `ALTER COLUMN "contractId" DROP NOT NULL` (bị coi là không chỉ thêm) và `DROP INDEX
// "work_item_task_code_uq"` (index không khai trong schema). Test chạy đúng đoạn Python trong script bằng python3.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const script = readFileSync(join(ROOT, "server/ogs-os-release.sh"), "utf8");
const py = /<<'PY'\n([\s\S]*?)\nPY\n/.exec(script)?.[1];

function check(sql: string, bootstrap = 'CREATE UNIQUE INDEX IF NOT EXISTS "work_item_task_code_uq" ON "work_item" ("task_code");') {
  assert.ok(py, "không tìm thấy đoạn Python additive_only trong server/ogs-os-release.sh");
  const dir = mkdtempSync(join(tmpdir(), "ogs230-"));
  try {
    writeFileSync(join(dir, "diff.sql"), sql);
    writeFileSync(join(dir, "boot.sql"), bootstrap);
    const r = spawnSync("python3", ["-", join(dir, "diff.sql"), join(dir, "boot.sql")], { input: py, encoding: "utf8" });
    return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Trích đúng dạng Prisma 6 sinh cho lượt 40 → 50 (prisma migrate diff, rút gọn).
const LUOT_50 = `-- CreateEnum
CREATE TYPE "FinPaymentMethod" AS ENUM ('TRANSFER', 'OFFSET', 'ACCEPTANCE_DEDUCTION', 'DEPOSIT');

-- AlterEnum
ALTER TYPE "FinRevenueType" ADD VALUE 'FINANCIAL_INCOME';
ALTER TYPE "FinRevenueType" ADD VALUE 'OTHER_INCOME';

-- AlterTable
ALTER TABLE "fin_invoice" ADD COLUMN     "client_request_id" VARCHAR(64),
ADD COLUMN     "payment_method" "FinPaymentMethod",
ALTER COLUMN "contractId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "fin_expense" ADD COLUMN     "pit_amount" DECIMAL(18,0) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "fin_invoice_client_request_id_key" ON "fin_invoice"("client_request_id");

-- AddForeignKey
ALTER TABLE "fin_invoice" ADD CONSTRAINT "fin_invoice_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "crm_customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
`;

test("SQL của lượt 40 → 50 (thêm cột / enum / unique + nới NOT NULL) được coi là chỉ thêm", () => {
  const r = check(LUOT_50);
  assert.ok(r.ok, r.out);
});

test("DROP INDEX của index bootstrap.sql dựng lại vẫn được, index khác thì dừng", () => {
  assert.ok(check(`DROP INDEX "work_item_task_code_uq";\n${LUOT_50}`).ok);
  const r = check(`DROP INDEX "work_item_title_idx";`);
  assert.equal(r.ok, false);
  assert.match(r.out, /không chỉ thêm/);
});

test("mọi ALTER COLUMN khác DROP NOT NULL, DROP COLUMN, RENAME → dừng", () => {
  for (const sql of [
    `ALTER TABLE "fin_invoice" ALTER COLUMN "contractId" SET NOT NULL;`,
    `ALTER TABLE "fin_invoice" ALTER COLUMN "code" SET DATA TYPE VARCHAR(10);`,
    `ALTER TABLE "fin_invoice" ALTER COLUMN "code" DROP DEFAULT;`,
    `ALTER TABLE "fin_invoice" ADD COLUMN     "x" TEXT,\nDROP COLUMN "y";`,
    `ALTER TABLE "fin_invoice" ADD COLUMN     "x" TEXT,\nALTER COLUMN "contractId" DROP NOT NULL,\nALTER COLUMN "code" TYPE TEXT;`,
    `ALTER TABLE "fin_invoice" RENAME COLUMN "a" TO "b";`,
    `DROP TABLE "fin_invoice";`,
    `ALTER TYPE "FinRevenueType" RENAME VALUE 'A' TO 'B';`,
  ]) {
    const r = check(sql);
    assert.equal(r.ok, false, sql);
    assert.match(r.out, /không chỉ thêm/, sql);
  }
});

test("schema.prisma khai index work_item_task_code_uq đúng tên — db push không xoá index chống trùng mã TASK", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
  assert.match(schema, /^\s*taskCode\s+String\?\s+@unique\(map: "work_item_task_code_uq"\) @map\("task_code"\)/m);
});

test("bootstrap.sql chạy được cả khi db push dừng (DB còn schema cũ): trigger bước mẫu không viết cứng cột OGS-215", () => {
  // Lượt 50: db push dừng → script chạy lại bootstrap.sql để dựng cột search → `column "cycle" ... does not exist`.
  const boot = readFileSync(join(ROOT, "prisma/sql/bootstrap.sql"), "utf8");
  const block = /DROP TRIGGER IF EXISTS "process_template_step_immutable"[\s\S]*?\nEND \$\$;/.exec(boot)?.[0];
  assert.ok(block, "không tìm thấy khối tạo trigger process_template_step_immutable");
  assert.match(block, /information_schema\.columns/);
  assert.match(block, /EXECUTE 'CREATE TRIGGER "process_template_step_immutable"/);
  const outside = boot.replace(block, "");
  assert.doesNotMatch(outside, /"process_template_step_immutable"[\s\S]{0,300}"cycle"/);
});

test("bootstrap.sql chạy được cả khi db push dừng: trigger dòng lương không viết cứng cột thưởng OGS-422", () => {
  // Cùng loại lượt 50: DROP TRIGGER chạy xong, CREATE lỗi `column "bonusAmount" does not exist` → mất trigger chỉ-thêm của dòng lương.
  const boot = readFileSync(join(ROOT, "prisma/sql/bootstrap.sql"), "utf8");
  const block = /DROP TRIGGER IF EXISTS "hr_employee_salary_append_only"[\s\S]*?\nEND \$\$;/.exec(boot)?.[0];
  assert.ok(block, "không tìm thấy khối tạo trigger hr_employee_salary_append_only");
  assert.match(block, /information_schema\.columns/);
  assert.match(block, /EXECUTE 'CREATE TRIGGER "hr_employee_salary_append_only"/);
  const outside = boot.replace(block, "");
  assert.doesNotMatch(outside, /CREATE TRIGGER "hr_employee_salary_append_only"/);
  assert.doesNotMatch(outside, /"hr_employee_salary_append_only"[\s\S]{0,300}"bonusAmount", /);
});

// OGS-408: lượt 199 → 204 đỏ vì OGS-368 bỏ `@default(DRAFT)` của annexes.status → Prisma sinh `ALTER COLUMN "status" DROP DEFAULT`
// trong cùng lệnh ALTER TABLE thêm cột (trích đúng SQL Prisma sinh khi dựng DB theo schema lượt 198).
const LUOT_199_ANNEXES = `ALTER TABLE "annexes" ADD COLUMN     "draft_pic_id" VARCHAR(30),
ADD COLUMN     "follow_up_date" DATE,
ADD COLUMN     "sent_date" DATE,
ADD COLUMN     "signed_date" DATE,
ALTER COLUMN "number" DROP NOT NULL`;

test("lượt 199: ALTER TABLE annexes kèm DROP DEFAULT bị dừng; bỏ DROP DEFAULT (giữ mặc định) thì là chỉ thêm", () => {
  const blocked = check(`${LUOT_199_ANNEXES},\nALTER COLUMN "status" DROP DEFAULT;\n`);
  assert.equal(blocked.ok, false);
  assert.match(blocked.out, /không chỉ thêm/);
  const r = check(`${LUOT_199_ANNEXES};\n`);
  assert.ok(r.ok, r.out);
});

test("schema.prisma giữ mặc định DRAFT của annexes.status như DB đang chạy — db push không sinh DROP DEFAULT", () => {
  const schema = readFileSync(join(ROOT, "prisma/schema.prisma"), "utf8");
  const annex = /^model Annex \{[\s\S]*?^\}/m.exec(schema)?.[0];
  assert.ok(annex, "không tìm thấy model Annex");
  assert.match(annex, /^\s*status\s+AnnexStatus\s+@default\(DRAFT\)\s*$/m);
});
