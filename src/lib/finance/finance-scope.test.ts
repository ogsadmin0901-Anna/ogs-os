import { test } from "node:test";
import assert from "node:assert/strict";
import {
  andWhere,
  contractScope,
  dbDay,
  expenseScope,
  invoiceDateWhere,
  invoiceScope,
  PNL_EXPENSE_WHERE,
  INVESTMENT_ACCOUNT_CODE,
  NON_INVESTMENT_EXPENSE_WHERE,
  PREPAID_EXPENSE_WHERE,
  receivedLegWhere,
  recognitionDateWhere,
  taskDeadlineWhere,
  payableExpenseWhere,
  workItemScope,
} from "./finance-scope";

// OGS-201 (AC7): lọc Client / Brand suy qua Dự án — không đổi DB. Kiểm dạng điều kiện Prisma (hàm thuần).

const brandX = { OR: [{ brandId: "X" }, { brandId: null, OR: [{ annex: { is: { brandId: "X" } } }, { issuedAnnex: { is: { brandId: "X" } } }] }] };
const noBrand = { brandId: null, annexId: null, issuedAnnex: { is: null } };
const noClient = { crmCustomerLinks: { none: {} }, annexId: null, issuedAnnex: { is: null } };

test("không lọc → null (không thêm điều kiện)", () => {
  const none = { client: null, brand: null };
  assert.equal(contractScope(none), null);
  assert.equal(invoiceScope(none), null);
  assert.equal(expenseScope(none), null);
  assert.equal(workItemScope(none), null);
});

test("AC7: Brand = X → hóa đơn có dự án thuộc Brand X (dự án lưu ở hóa đơn, không có thì dự án của hợp đồng — OGS-203)", () => {
  assert.deepEqual(invoiceScope({ client: null, brand: "X" }), {
    AND: [{ OR: [{ project: { is: brandX } }, { projectId: null, contract: { is: { project: { is: brandX } } } }] }],
  });
});

test("AC7: Brand = Không gắn → hóa đơn không có dự án (cả hóa đơn lẫn hợp đồng) hoặc dự án không có Brand — không dùng NOT trên quan hệ rỗng", () => {
  const w = invoiceScope({ client: null, brand: "none" });
  assert.deepEqual(w, {
    AND: [
      {
        OR: [
          { project: { is: noBrand } },
          { projectId: null, contractId: null },
          { projectId: null, contract: { is: { OR: [{ projectId: null }, { project: { is: noBrand } }] } } },
        ],
      },
    ],
  });
  assert.ok(!JSON.stringify(w).includes('"NOT"'));
});

test("OGS-203: Client của hóa đơn = khách lưu ở hóa đơn; hóa đơn cũ chưa lưu khách → suy qua dự án", () => {
  const clientC1 = {
    OR: [{ crmCustomerLinks: { some: { customerId: "C1" } } }, { annex: { is: { clientId: "C1" } } }, { issuedAnnex: { is: { clientId: "C1" } } }],
  };
  assert.deepEqual(invoiceScope({ client: "C1", brand: null }), {
    AND: [
      {
        OR: [
          { customerId: "C1" },
          { customerId: null, OR: [{ project: { is: clientC1 } }, { projectId: null, contract: { is: { project: { is: clientC1 } } } }] },
        ],
      },
    ],
  });
  // Không gắn: không có khách ở hóa đơn VÀ không suy ra được khách từ dự án.
  const none = invoiceScope({ client: "none", brand: null })!;
  assert.deepEqual(none, {
    AND: [
      {
        customerId: null,
        OR: [
          { project: { is: noClient } },
          { projectId: null, contractId: null },
          { projectId: null, contract: { is: { OR: [{ projectId: null }, { project: { is: noClient } }] } } },
        ],
      },
    ],
  });
});

test("OGS-203: khoản chi tính P&L = chưa có Sub-category (khoản chi cũ) hoặc Sub-category Ghi P&L; OGS-432: bỏ khoản Không ghi P&L / có Account override; OGS-446: luôn bỏ tiền gửi TK 1281", () => {
  assert.deepEqual(PNL_EXPENSE_WHERE, {
    excludeFromPnl: false,
    OR: [{ prepaidMonths: null }, { prepaidStartMonth: null }, { prepaidMonths: { lte: 0 } }],
    AND: [{ OR: [{ subCategoryId: null }, { subCategory: { is: { inPnl: true } } }] }, NON_INVESTMENT_EXPENSE_WHERE],
  });
});

test("OGS-448: khoản chi trả trước có lịch phân bổ — PNL_EXPENSE_WHERE bỏ (không đếm cả số theo ngày chi); PREPAID_EXPENSE_WHERE lấy, bỏ qua cờ Không ghi P&L, vẫn loại 1281", () => {
  assert.deepEqual(PREPAID_EXPENSE_WHERE, { prepaidMonths: { gt: 0 }, prepaidStartMonth: { not: null }, AND: [NON_INVESTMENT_EXPENSE_WHERE] });
  assert.ok(!("excludeFromPnl" in PREPAID_EXPENSE_WHERE));
});

test("OGS-446: khoản chi không phải tiền gửi = Account override trống / khác 1281 VÀ Sub-category trống / khác TK 1281 (không dùng NOT — giữ dòng NULL)", () => {
  assert.equal(INVESTMENT_ACCOUNT_CODE, "1281");
  assert.deepEqual(NON_INVESTMENT_EXPENSE_WHERE, {
    AND: [
      { OR: [{ accountOverride: null }, { accountOverride: { not: "1281" } }] },
      { OR: [{ subCategoryId: null }, { subCategory: { is: { accountCode: { not: "1281" } } } }] },
    ],
  });
  assert.ok(!JSON.stringify(NON_INVESTMENT_EXPENSE_WHERE).includes('"NOT"'));
});

test("Client = Không gắn → dự án không gắn khách, không gắn phụ lục (hoặc không có dự án)", () => {
  assert.deepEqual(contractScope({ client: "none", brand: null }), { AND: [{ OR: [{ projectId: null }, { project: { is: noClient } }] }] });
});

test("Client: khách gắn dự án hoặc khách của phụ lục; Client + Brand cùng lúc → AND", () => {
  const c = contractScope({ client: "C1", brand: "X" })!;
  assert.deepEqual(c, {
    AND: [
      {
        project: {
          is: {
            OR: [{ crmCustomerLinks: { some: { customerId: "C1" } } }, { annex: { is: { clientId: "C1" } } }, { issuedAnnex: { is: { clientId: "C1" } } }],
          },
        },
      },
      { project: { is: brandX } },
    ],
  });
});

test("Khoản chi không gắn hợp đồng: chỉ khớp khi mọi ô đang lọc là Không gắn", () => {
  assert.deepEqual(expenseScope({ client: null, brand: "X" }), { contract: { is: contractScope({ client: null, brand: "X" }) } });
  const none = expenseScope({ client: "none", brand: "none" })!;
  assert.deepEqual(none, { OR: [{ contractId: null }, { contract: { is: contractScope({ client: "none", brand: "none" }) } }] });
  // Không gắn + Brand X → khoản chi phải có hợp đồng.
  assert.ok(!("OR" in expenseScope({ client: "none", brand: "X" })!));
});

test("Việc: dự án qua nhóm (epic) của việc hoặc của việc cha", () => {
  const w = workItemScope({ client: null, brand: "X" })!;
  assert.deepEqual(w, {
    AND: [{ OR: [{ projectGroup: { is: { project: { is: brandX } } } }, { parent: { is: { projectGroup: { is: { project: { is: brandX } } } } } }] }],
  });
  // Không gắn: chính việc và việc cha (nếu có) đều không thuộc dự án có Brand — kể cả việc không có nhóm / không có việc cha.
  const own = { OR: [{ projectGroup: { is: null } }, { projectGroup: { is: { project: { is: noBrand } } } }] };
  assert.deepEqual(workItemScope({ client: null, brand: "none" }), {
    AND: [{ AND: [own, { OR: [{ parentId: null }, { parent: { is: own } }] }] }],
  });
});

test("andWhere: bỏ phần trống, 1 phần giữ nguyên, nhiều phần gộp AND", () => {
  assert.deepEqual(andWhere(null, {}, undefined), {});
  assert.deepEqual(andWhere({ a: 1 }, null), { a: 1 });
  assert.deepEqual(andWhere<Record<string, unknown>>({ a: 1 }, { b: 2 }), { AND: [{ a: 1 }, { b: 2 }] });
});

test("Hóa đơn chưa có ngày vẫn hiện ở Revenue & Invoice: lọc From–To gồm cả issueDate NULL", () => {
  assert.deepEqual(invoiceDateWhere("2026-12-01", "2026-12-31"), {
    OR: [{ issueDate: { gte: dbDay("2026-12-01"), lte: dbDay("2026-12-31") } }, { issueDate: null }],
  });
});

test("OGS-402 G1: kỳ tab Doanh thu & Hóa đơn theo ngày ghi nhận, thiếu thì ngày hóa đơn, thiếu cả 2 vẫn hiện", () => {
  const range = { gte: dbDay("2026-12-01"), lte: dbDay("2026-12-31") };
  assert.deepEqual(recognitionDateWhere("2026-12-01", "2026-12-31"), {
    OR: [{ revenueRecognitionDate: range }, { revenueRecognitionDate: null, issueDate: range }, { revenueRecognitionDate: null, issueDate: null }],
  });
});

test("Việc FIN chưa có hạn vẫn hiện ở tab Tasks: lọc theo hạn gồm cả deadline NULL", () => {
  assert.deepEqual(taskDeadlineWhere("2026-12-01", "2026-12-31"), {
    OR: [{ deadline: { gte: dbDay("2026-12-01"), lte: dbDay("2026-12-31") } }, { deadline: null }],
  });
});

test("Phải thu: chặng đã về OGS tới To = đích OGS + nối NH chiều Vào + ngày ≤ To", () => {
  assert.deepEqual(receivedLegWhere("2026-12-31"), {
    route: { in: ["CLIENT_OGS", "PARTNER_OGS"] },
    date: { lte: dbDay("2026-12-31") },
    bankTransaction: { is: { direction: "IN" } },
  });
});

test("OGS-403 Phải trả: khoản chi ĐÃ DUYỆT có ngày ≤ To (còn phải trả tính theo đợt chi ở expense-payments.ts)", () => {
  assert.deepEqual(payableExpenseWhere("2026-12-31"), { date: { lte: dbDay("2026-12-31") }, approvalStatus: "DA_DUYET" });
});
