import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FINANCE_HOME_ACTIONS } from "@/lib/finance/finance-home-model";

// OGS-197 Trang chủ Finance — phần nối dây: chặn vai ở MÁY CHỦ (trang forbidden() + API 403 trước khi đọc), Phải thu đọc cùng điều kiện
// với thẻ Dashboard (AC2), đường dẫn 3 nút chỉ khai 1 chỗ (AC5), chữ mới có đủ VI / EN (AC4).

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const PAGE = "src/app/(dashboard)/overview/finance/page.tsx";
const CARDS = "src/components/finance-home/finance-home-cards.tsx";

test("AC1 trang /overview/finance: kiểm vai rồi forbidden() trước khi dựng phần nào; không còn trang tạm", () => {
  const src = read(PAGE);
  assert.doesNotMatch(src, /UnderConstruction/);
  assert.match(src, /<AttendanceCard \/>/, "giữ thẻ chấm công OGS-194");
  const guard = src.indexOf("if (!(await canOpenFinanceHomeFor(session))) forbidden();");
  assert.ok(guard > 0, "thiếu chặn vai");
  for (const part of ["<FinanceQuickActions", "<ReceivableStat", "<PayableStat", "<BankStat", "<OpenTasksStat", "<DueTasksCard", "<AttentionInvoicesCard", "<RecurringCard"]) {
    assert.ok(src.indexOf(part) > guard, `${part} phải sau chặn vai`);
  }
});

test("AC1 GET /api/v1/finance-home: 403 khi không được mở, kiểm trước khi đọc; trả qua financeHomeApiDto", () => {
  const src = read("src/app/api/v1/finance-home/route.ts");
  const guard = src.indexOf("if (!(await canOpenFinanceHomeFor(session))) throw new ApiV1Error(403");
  assert.ok(guard > 0, "thiếu 403");
  assert.ok(src.indexOf("loadFinanceHome(session)") > guard);
  assert.match(src, /return financeHomeApiDto\(await loadFinanceHome\(session\)\)/);
});

test("AC1 luật quyền là 1 hàm thuần dùng chung trang + API", () => {
  const server = read("src/lib/finance/finance-home.ts");
  assert.match(server, /return canOpenFinanceHome\(\{/);
  assert.doesNotMatch(read("src/lib/app-shell/v63-nav-model.ts"), /"finance-home": \{[^}]*placeholder: true/);
});

test("AC2 Phải thu / Phải trả / Số dư của Trang chủ Finance đọc theo điều kiện chung (finance-scope.ts)", () => {
  const home = read("src/lib/finance/finance-home.ts");
  assert.match(home, /receivableInvoiceWhere\(/);
  assert.match(home, /receivedLegWhere\(/);
  // OGS-403: Phải trả cùng 1 hàm (khoản chi đã duyệt + Σ đợt chi tới ngày tính).
  assert.match(home, /loadPayableFacts\(/);
  // OGS-401: Tổng quan /finance V4 lấy Phải thu / Phải trả từ AR & AP Tracker (cùng hàm tab Công nợ — Phải trả theo luật OGS-403), dồn tới
  // cuối kỳ.
  assert.match(read("src/lib/finance/finance-v63-queries.ts"), /buildArApAging\(f, dashboardAsOf\(range, today\)\)/);
  assert.match(read("src/lib/finance/finance-queries.ts"), /payableExpenseWhere\(past\)/);
  // Ngày tính = ngày Đến mặc định của Dashboard (cuối tháng hiện tại).
  assert.match(home, /return currentMonthRange\(now\)\.to;/);
});

test("AC5 đường dẫn 3 nút chỉ khai ở FINANCE_HOME_ACTIONS (component không viết cứng link tab)", () => {
  const cards = read(CARDS);
  assert.match(cards, /FINANCE_HOME_ACTIONS\.map/);
  for (const a of FINANCE_HOME_ACTIONS) assert.ok(!cards.includes(a.href), a.href);
  assert.doesNotMatch(cards, /"\/finance\?/);
  assert.doesNotMatch(read(PAGE), /"\/finance\?/);
});

type Tree = { [k: string]: string | Tree };
const keysOf = (t: Tree, prefix = ""): string[] =>
  Object.entries(t).flatMap(([k, v]) => (typeof v === "string" ? [`${prefix}${k}`] : keysOf(v, `${prefix}${k}.`)));

test("AC4 chữ mới nằm ở messages vi + en (cùng bộ khoá), component lấy qua components.financeHome", () => {
  const vi = (JSON.parse(read("messages/vi.json")) as { components: Record<string, Tree> }).components.financeHome;
  const en = (JSON.parse(read("messages/en.json")) as { components: Record<string, Tree> }).components.financeHome;
  assert.ok(vi && en);
  assert.deepEqual(keysOf(en).sort(), keysOf(vi).sort());
  assert.equal((vi.actions as Tree).addIncome, "+ Nhập Thu");
  assert.equal((vi.actions as Tree).addExpense, "+ Nhập Chi");
  assert.equal((vi.actions as Tree).reconcile, "Đối soát ngân hàng");
  assert.equal(vi.chuaCoDuLieu, "Chưa có dữ liệu");
  assert.equal((vi.stats as Tree).chuaCoSaoKe, "Chưa có sao kê");
  // Mọi khoá t("…") trong component / trang đều có trong messages.
  const files = [CARDS, PAGE, ...readdirSync(join(root, "src/app/(dashboard)/overview/finance")).map((f) => `src/app/(dashboard)/overview/finance/${f}`)];
  const all = new Set(keysOf(vi));
  for (const file of files) {
    for (const m of read(file).matchAll(/\bt\("([\w.]+)"/g)) assert.ok(all.has(m[1]), `${file}: ${m[1]}`);
    for (const m of read(file).matchAll(/\bt\(`(\w+)\.\$\{/g)) assert.ok([...all].some((k) => k.startsWith(`${m[1]}.`)), `${file}: ${m[1]}`);
  }
});
