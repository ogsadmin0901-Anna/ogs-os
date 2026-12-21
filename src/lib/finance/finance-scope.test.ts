import { test } from "node:test";
import assert from "node:assert/strict";
import { andWhere, contractScope, expenseScope, invoiceScope, workItemScope } from "./finance-scope";

// OGS-201 (AC7): lọc Client / Brand suy qua Dự án — không đổi DB. Kiểm dạng điều kiện Prisma (hàm thuần).

const brandX = { OR: [{ annex: { is: { brandId: "X" } } }, { issuedAnnex: { is: { brandId: "X" } } }] };
const hasBrand = { OR: [{ annex: { isNot: null } }, { issuedAnnex: { isNot: null } }] };

test("không lọc → null (không thêm điều kiện)", () => {
  const none = { client: null, brand: null };
  assert.equal(contractScope(none), null);
  assert.equal(invoiceScope(none), null);
  assert.equal(expenseScope(none), null);
  assert.equal(workItemScope(none), null);
});

test("AC7: Brand = X → hóa đơn có dự án thuộc Brand X (Brand của dự án = nhãn của phụ lục cấp ra dự án)", () => {
  assert.deepEqual(invoiceScope({ client: null, brand: "X" }), { contract: { is: { AND: [{ project: { is: brandX } }] } } });
});

test("AC7: Brand = Không gắn → hóa đơn không có dự án (hoặc dự án không có Brand)", () => {
  assert.deepEqual(invoiceScope({ client: null, brand: "none" }), { contract: { is: { AND: [{ NOT: { project: { is: hasBrand } } }] } } });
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
  const n = workItemScope({ client: null, brand: "none" })!;
  assert.ok("AND" in n && Array.isArray(n.AND) && "NOT" in n.AND[0]);
});

test("andWhere: bỏ phần trống, 1 phần giữ nguyên, nhiều phần gộp AND", () => {
  assert.deepEqual(andWhere(null, {}, undefined), {});
  assert.deepEqual(andWhere({ a: 1 }, null), { a: 1 });
  assert.deepEqual(andWhere<Record<string, unknown>>({ a: 1 }, { b: 2 }), { AND: [{ a: 1 }, { b: 2 }] });
});
