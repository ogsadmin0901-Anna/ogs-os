import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-258 đợt 1: file liệt kê dữ liệu nghiệp vụ theo người tạo — chạy tay trên DB thật nên phải luôn CHỈ ĐỌC.
const FILE = "prisma/sql/manual/ogs-xoa-nguoi-01-liet-ke.sql";
const raw = readFileSync(join(process.cwd(), FILE), "utf8");
// Bỏ chú thích "-- …" để chỉ xét câu lệnh thật.
const code = raw
  .split("\n")
  .map((line) => line.replace(/--.*$/, ""))
  .join("\n");

test("OGS-258 file 01: mở transaction READ ONLY, kết thúc ROLLBACK, không COMMIT", () => {
  assert.match(code, /^\s*BEGIN TRANSACTION READ ONLY;/m);
  assert.match(code, /ROLLBACK;\s*$/);
  assert.doesNotMatch(code, /\bCOMMIT\b/i);
  assert.equal(code.indexOf("BEGIN TRANSACTION READ ONLY") < code.indexOf("SELECT"), true, "READ ONLY phải đứng trước câu SELECT đầu tiên");
});

test("OGS-258 file 01: không có lệnh ghi / đổi cấu trúc", () => {
  for (const word of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "ALTER", "DROP", "CREATE", "MERGE", "GRANT", "COPY"]) {
    assert.doesNotMatch(code, new RegExp(`\\b${word}\\b`, "i"), word);
  }
  assert.doesNotMatch(code, /^\s*\\/m, "không dùng lệnh psql (dòng bắt đầu bằng \\)");
});

test("OGS-258 file 01: nhận biết bot giống OGS-257 (vai SYSTEM hoặc có token agent)", () => {
  assert.match(code, /"role"::text = 'SYSTEM' OR EXISTS \(SELECT 1 FROM "agent_token" t WHERE t\."userId" = u\."id"\)/);
});

test("OGS-258 file 01: không xuất cột tiền, lương, SĐT, email, địa chỉ; có che nội dung tự do", () => {
  const sensitive = [
    "phone", "email", "billing_email", "address", "billingAddress", "contactEmail", "salary", "amount", "amountExVat", "valueExVat",
    "amount_limit", "gmv_actual", "nmv_actual", "feeVnd", "approvedBudgetVnd", "dealValue", "opening", "closing", "counterparty",
  ];
  for (const col of sensitive) assert.equal(code.includes(`"${col}"`), false, col);
  assert.match(code, /'\[email\]'/);
  assert.match(code, /'\[số\]'/);
  assert.match(code, /'\[tiền\]'/);
});

test("OGS-258 file 01: đủ 3 nhóm và đủ các bảng nghiệp vụ trong danh sách XOÁ của spec", () => {
  for (const group of ["'XOÁ'", "'GIỮ'", "'CHƯA CHẮC'"]) assert.equal(code.includes(group), true, group);
  const tables = [
    "crm_customer", "customer_brand", "space_project", "quotes", "annexes", "fin_contract", "fin_invoice", "fin_expense", "fin_bank_txn",
    "fin_bank_match", "crm_customer_brief", "brand_brief", "import_batch", "attendance_logs", "ot_requests", "work_item", "comment",
    "time_block", "chat_message", "notification", "idea", "hub_company_info", "hub_template", "hub_training", "hub_market_update",
  ];
  for (const table of tables) assert.match(code, new RegExp(`SELECT '${table}'`), table);
});

test("OGS-258 file 01: space OGS vào CHƯA CHẮC, space DEMO và tài khoản duyệt app vào GIỮ", () => {
  assert.match(code, /WHEN k\.dac_biet = 'OGS' THEN 'CHƯA CHẮC'/);
  assert.match(code, /WHEN k\.dac_biet = 'DEMO' OR k\.kenh_demo THEN 'GIỮ'/);
  assert.match(code, /'appreview', 'appreview\.team'/);
  // Dữ liệu của tài khoản duyệt app ngoài space DEMO (chấm công, tin nhắn…) cũng GIỮ.
  assert.match(code, /WHEN k\.loai IN \('bot', 'duyet_app'\) THEN 'GIỮ'/);
});

// Mỗi khoá ngoại giữa các bảng liệt kê là 1 nhánh của CTE canh: [bảng con, cột, bảng cha, kiểu].
const edge = (con: string, col: string, cha: string, kieu: string) =>
  new RegExp(`SELECT '${con}'(::text)?, x\\."id"(::text)?, '${cha}'(::text)?, x\\."${col}"(::text)?, '${kieu}'`);

test("OGS-258 file 01: cặp cha – con xét mọi khoá ngoại (1 dòng nhiều cha), kể cả các khoá Review chỉ ra", () => {
  assert.match(code, /canh \(con_bang, con_id, cha_bang, cha_id, kieu\) AS \(/);
  const edges: [string, string, string, string][] = [
    ["fin_invoice", "customer_id", "crm_customer", "chặn xoá"],
    ["fin_invoice", "contractId", "fin_contract", "chặn xoá"],
    ["fin_expense", "contractId", "fin_contract", "chặn xoá"],
    ["fin_expense", "bankTransactionId", "fin_bank_txn", "chặn xoá"],
    ["fin_invoice_leg", "invoiceId", "fin_invoice", "chặn xoá"],
    ["fin_invoice_leg", "bankTransactionId", "fin_bank_txn", "chặn xoá"],
    ["fin_bank_match", "bank_txn_id", "fin_bank_txn", "chặn xoá"],
    ["fin_bank_match", "invoice_id", "fin_invoice", "chặn xoá"],
    ["fin_bank_match", "expense_id", "fin_expense", "chặn xoá"],
    ["fin_contract", "parentContractId", "fin_contract", "chặn xoá"],
    ["quote_confirmations", "quote_id", "quotes", "chặn xoá"],
    ["chat_message", "channelId", "chat_channel", "kéo theo"],
    ["chat_message", "parentId", "chat_message", "kéo theo"],
    ["chat_channel", "projectId", "space_project", "mất liên kết"],
    ["comment", "workItemId", "work_item", "kéo theo"],
    ["work_item", "parentId", "work_item", "mất liên kết"],
  ];
  for (const [con, col, cha, kieu] of edges) assert.match(code, edge(con, col, cha, kieu), `${con}.${col} → ${cha}`);
  // Cặp tính trên canh (không còn 1 cột cha cố định trong r), gộp mọi cặp của 1 dòng.
  assert.doesNotMatch(code, /cha_tao/);
  assert.match(code, /JOIN k con ON con\.bang = e\.con_bang AND con\.id = e\.con_id/);
  assert.match(code, /JOIN k cha ON cha\.bang = e\.cha_bang AND cha\.id = e\.cha_id/);
  assert.match(code, /string_agg\(d\.mo_ta/);
});

test("OGS-258 file 01: ngày giờ hiện theo giờ VN; chi tiết từng mã chỉ cho XOÁ và CHƯA CHẮC", () => {
  assert.match(code, /BEGIN TRANSACTION READ ONLY;\s*SET LOCAL TIME ZONE 'UTC';/);
  assert.match(code, /AT TIME ZONE 'Asia\/Ho_Chi_Minh', 'YYYY-MM-DD'/);
  assert.doesNotMatch(code, /to_char\(h\.ngay_tao/, "ngày tạo phải đổi sang giờ VN trước khi hiện");
  assert.match(code, /SELECT 'B\. CHI TIẾT'[\s\S]*?WHERE h\.nhom <> 'GIỮ'/);
});
