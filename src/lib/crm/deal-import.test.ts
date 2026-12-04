// node:test — chạy: node --import tsx --test src/lib/crm/deal-import.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanStatus, importMilestones, parseDealDate, parseDealImport, parseMoneyCell, parseProbability, suggestProduct, suggestStage } from "@/lib/crm/deal-import";

test("đọc số / % / ngày", () => {
  assert.equal(parseMoneyCell("26000000"), 26_000_000);
  assert.equal(parseMoneyCell("26.000.000"), 26_000_000);
  assert.equal(parseMoneyCell("abc"), null);
  assert.equal(parseProbability("0.3"), 30);
  assert.equal(parseProbability("1"), 100);
  assert.equal(parseProbability("90"), 90);
  assert.equal(parseProbability("150"), null);
  assert.equal(parseDealDate("2026-10-14T16:59:30.000Z"), "2026-10-14");
  assert.equal(parseDealDate("14/10/2026"), "2026-10-14");
  assert.equal(cleanStatus("⬤  Purchase Completed"), "Purchase Completed");
});

test("file Jira: cột, dòng đã gộp, trùng mã, giá trị cần ghép", () => {
  const r = parseDealImport([
    ["Loại issue", "Khóa issue", "Tóm tắt", "Customer Name", "Lead Product", "Doanh thu", "Gross Profit", "Nguồn khách (Kênh)", "Ngày bắt đầu", "% Win", "Trạng thái", "Người thực hiện", "Phone number"],
    ["Epic", "CRM-1", "Deal A", "Anh A", "Phần mềm CRM", "26000000", "", "Fanpage", "2026-10-04", "0.3", "⬤  Deposit", "Nguyen Vu", "0909 111 222"],
    ["Epic", "CRM-2", "[ĐÃ GỘP → CRM-1] Deal A cũ", "", "", "", "", "", "", "", "⬤  Closed Lost", "Unassigned", ""],
    ["Epic", "CRM-1", "Deal trùng mã", "", "", "x", "", "", "", "", "", "", ""],
  ]);
  assert.equal(r.fileError, null);
  assert.equal(r.rows.length, 3);
  const [a, merged, dup] = r.rows;
  assert.equal(a.revenue, 26_000_000);
  assert.equal(a.probability, 30);
  assert.equal(a.status, "Deposit");
  assert.equal(a.phone, "0909111222");
  assert.equal(merged.skip !== null, true);
  assert.equal(merged.owner, null);
  assert.deepEqual(dup.errors.length, 2); // trùng mã + doanh thu không phải số
  assert.deepEqual(r.distinct.statuses, ["Closed Lost", "Deposit"]);
  assert.deepEqual(r.distinct.owners, ["Nguyen Vu"]);
  assert.match(a.description ?? "", /Mã Jira: CRM-1/);
});

test("thiếu cột tên → lỗi file", () => {
  assert.match(parseDealImport([["Khóa issue"], ["CRM-1"]]).fileError ?? "", /Tóm tắt/);
});

test("gợi ý ghép stage + mốc lịch sử", () => {
  const stages = [{ id: "a", name: "Advisory" }, { id: "l", name: "Closed Lost" }, { id: "d", name: "Deposit" }];
  assert.equal(suggestStage("Advocacy/Loyalty", stages), "a");
  assert.equal(suggestStage("deposit", stages), "d");
  assert.equal(suggestStage("Lạ", stages), "");
  const seedStages = [{ id: "lead", name: "Lead", phase: "LEAD" }, { id: "q", name: "Qualified", phase: "QUALIFIED" }, { id: "won", name: "Won", phase: "WON" }, { id: "lost", name: "Lost", phase: "LOST" }];
  assert.equal(suggestStage("Purchase Completed", seedStages), "won");
  assert.equal(suggestStage("Follow up / Demo / Quotation", seedStages), "q");
  assert.equal(suggestStage("Closed Lost", seedStages), "lost");
  const products = [{ id: "p1", name: "Phần mềm CRM" }, { id: "p2", name: "Thiết bị A" }];
  assert.equal(suggestProduct("phan mem crm", products), "p1");
  assert.equal(suggestProduct("Thiết bị A", products), "p2");
  assert.equal(suggestProduct("Lạ", products), "");
  const m = importMilestones("WON", { leadDate: "2026-10-04", depositDate: "2026-10-10", setupDate: null });
  assert.equal(m.wonAt?.toISOString(), "2026-10-10T05:00:00.000Z");
  assert.equal(m.qualifiedAt?.toISOString(), "2026-10-04T05:00:00.000Z");
  assert.equal(importMilestones("LEAD", { leadDate: "2026-10-04", depositDate: null, setupDate: null }).qualifiedAt, null);
});

test("cột Loại liên hệ (EXC-2178): B2B → khách mới là B2B; trống / chữ lạ → null, vẫn ghi vào mô tả", () => {
  const r = parseDealImport([
    ["Tên deal", "Khách hàng", "Loại liên hệ"],
    ["Deal 1", "CTV Minh", "B2B"],
    ["Deal 2", "Anh A", ""],
    ["Deal 3", "Anh B", "Đại lý"],
  ]);
  assert.equal(r.fileError, null);
  assert.deepEqual(r.rows.map((x) => x.contactType), ["B2B", null, null]);
  assert.match(r.rows[0].description ?? "", /Loại liên hệ: B2B/);
  assert.equal(r.rows[2].errors.length, 0);
});
