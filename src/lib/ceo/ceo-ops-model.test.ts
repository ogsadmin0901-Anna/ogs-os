// node:test — chạy: node --import tsx --test src/lib/ceo/ceo-ops-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ALL_MONTHS,
  OPS_CARDS,
  OPS_DEBT_NOTE,
  buildOpsSummary,
  legExVat,
  monthBounds,
  monthOptions,
  opsHref,
  opsRows,
  overdueCutoff,
  parseOpsQuery,
  ratioOf,
  shiftMonth,
  sumAmount,
  type OpsBudgetFact,
  type OpsContractFact,
  type OpsFacts,
  type OpsInvoiceFact,
  type OpsLegFact,
  type OpsQuery,
} from "@/lib/ceo/ceo-ops-model";

const TODAY = "2026-12-22";
const DEC: OpsQuery = { month: "2026-12", status: null, card: null };

const contract = (p: Partial<OpsContractFact> = {}): OpsContractFact => ({
  id: "c1",
  code: "CON001",
  title: "HĐ A",
  kind: "CONTRACT",
  status: "Đã ký",
  signedYmd: "2026-12-05",
  valueExVat: 100_000_000,
  ...p,
});
const leg = (p: Partial<OpsLegFact> = {}): OpsLegFact => ({
  id: "l1",
  route: "CLIENT_OGS",
  amount: 11_000_000,
  bankDirection: "IN",
  bankYmd: "2026-12-10",
  bankCode: "BNK-1",
  ...p,
});
const invoice = (p: Partial<OpsInvoiceFact> = {}): OpsInvoiceFact => ({
  id: "i1",
  code: "INV-1",
  contractCode: "CON001",
  contractStatus: "Đã ký",
  issueYmd: "2026-12-01",
  dueYmd: "2026-12-31",
  amountExVat: 20_000_000,
  vatRate: 10,
  legs: [],
  ...p,
});
const budget = (p: Partial<OpsBudgetFact> = {}): OpsBudgetFact => ({
  id: "b1",
  period: "2026-12",
  status: "APPROVED",
  amountLimit: 50_000_000,
  projectName: "PRJ A",
  brandName: "Nhãn A",
  customerName: "Khách A",
  href: "/spaces/s1/customers/k1",
  contractStatuses: ["Đã ký"],
  spends: [],
  ...p,
});
const facts = (p: Partial<OpsFacts> = {}): OpsFacts => ({ contracts: [], invoices: [], budgets: [], ...p });

test("URL: tháng mặc định = tháng hiện tại; tháng sai → mặc định; link cũ ?from= → tháng của ngày đó; trạng thái theo mã", () => {
  assert.deepEqual(parseOpsQuery({}, TODAY), { month: "2026-12", status: null, card: null });
  assert.equal(parseOpsQuery({ month: "2026-13" }, TODAY).month, "2026-12");
  assert.equal(parseOpsQuery({ month: "1999-01" }, TODAY).month, "2026-12");
  assert.equal(parseOpsQuery({ from: "2026-10-01", to: "2026-10-31" }, TODAY).month, "2026-10");
  assert.equal(parseOpsQuery({ month: "2026-11", status: "SIGNED", card: "receivable" }, TODAY).status, "Đã ký");
  assert.equal(parseOpsQuery({ status: "Đã ký" }, TODAY).status, null, "chỉ nhận mã, không nhận chữ");
  assert.equal(parseOpsQuery({ card: "deals" }, TODAY).card, null);
});

test("AC1: URL giữ tháng + trạng thái HĐ (+ thẻ); đổi tháng ra link mới", () => {
  assert.equal(opsHref({ month: "2026-11", status: "Đã ký", card: "value" }), "/ceo?tab=ops&month=2026-11&status=SIGNED&card=value");
  assert.equal(opsHref({ month: "2026-12", status: null }), "/ceo?tab=ops&month=2026-12");
  const q = parseOpsQuery(Object.fromEntries(new URLSearchParams("tab=ops&month=2026-11&status=ACCEPTING&card=spent")), TODAY);
  assert.deepEqual(q, { month: "2026-11", status: "Đang nghiệm thu", card: "spent" });
  // OGS-240: "Tạm dừng" bỏ khỏi bộ lọc → link cũ ?status=PAUSED = Tất cả trạng thái.
  assert.equal(parseOpsQuery({ month: "2026-11", status: "PAUSED" }, TODAY).status, null);
});

test("tháng: ngày đầu / cuối (tháng 2, tháng 12), cộng trừ tháng, lựa chọn ô Tháng", () => {
  assert.deepEqual(monthBounds("2026-02"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(monthBounds("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthBounds("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  const opts = monthOptions(TODAY, "2026-12");
  assert.equal(opts[0], ALL_MONTHS, "OGS-240: Tất cả tháng đứng đầu");
  assert.equal(opts[1], "2026-12");
  assert.equal(opts.at(-1), "2024-01");
  assert.equal(opts.length, 37);
  assert.ok(monthOptions(TODAY, "2020-05").includes("2020-05"));
  assert.deepEqual(monthOptions(TODAY, ALL_MONTHS), opts, "đang chọn Tất cả tháng → không thêm lựa chọn lạ");
});

test("Giá trị HĐ: hợp đồng + phụ lục ký trong tháng, lọc trạng thái HĐ; đếm số hợp đồng / phụ lục", () => {
  const f = facts({
    contracts: [
      contract(),
      contract({ id: "c2", code: "CON002", kind: "ANNEX", valueExVat: 30_000_000, signedYmd: "2026-12-31" }),
      contract({ id: "c3", code: "CON003", signedYmd: "2026-11-30" }),
      contract({ id: "c4", code: "CON004", signedYmd: null }),
      contract({ id: "c5", code: "CON005", status: "Hủy", valueExVat: 7 }),
    ],
  });
  const s = buildOpsSummary(f, DEC, TODAY);
  assert.equal(s.value, 130_000_007);
  assert.equal(s.contractCount, 2);
  assert.equal(s.annexCount, 1);
  const signed = buildOpsSummary(f, { ...DEC, status: "Đã ký" }, TODAY);
  assert.equal(signed.value, 130_000_000);
  assert.equal(signed.contractCount, 1);
});

test("Đã thu: chặng đích OGS đã nối giao dịch Vào, ngày giao dịch trong tháng, số trước VAT theo hóa đơn", () => {
  assert.equal(legExVat(11_000_000, { amountExVat: 20_000_000, vatRate: 10 }), 10_000_000);
  assert.equal(legExVat(5_000_000, { amountExVat: 0, vatRate: 10 }), 0);
  const f = facts({
    invoices: [
      invoice({
        legs: [
          leg(),
          leg({ id: "l2", bankYmd: "2026-11-30" }), // tháng trước
          leg({ id: "l3", bankDirection: null, bankYmd: null }), // chưa nối BNK
          leg({ id: "l4", route: "CLIENT_PARTNER" }), // không về OGS
          leg({ id: "l5", bankDirection: "OUT" }),
          leg({ id: "l6", amount: 5_500_000, bankYmd: "2026-12-31" }),
        ],
      }),
    ],
  });
  const rows = opsRows("collected", f, DEC, TODAY);
  assert.equal(rows.card, "collected");
  assert.deepEqual(rows.rows.map((r) => r.id), ["l1", "l6"]);
  const s = buildOpsSummary(f, DEC, TODAY);
  assert.equal(s.collected, 15_000_000);
  assert.equal(s.collectedRatio, null, "Giá trị HĐ = 0 → —");
  const withValue = buildOpsSummary({ ...f, contracts: [contract({ valueExVat: 60_000_000 })] }, DEC, TODAY);
  assert.equal(withValue.collectedRatio, 0.25);
});

test("Còn phải thu: hóa đơn xuất đến hết tháng chưa thu đủ (chặng về đến hết tháng), số trước VAT; quá hạn theo hạn thanh toán", () => {
  const f = facts({
    invoices: [
      invoice({ id: "i1", dueYmd: "2026-12-10", legs: [leg({ amount: 11_000_000, bankYmd: "2026-12-05" })] }), // còn 10tr, quá hạn
      invoice({ id: "i2", code: "INV-2", legs: [leg({ amount: 22_000_000 })] }), // đã thu đủ
      invoice({ id: "i3", code: "INV-3", issueYmd: "2027-01-02" }), // xuất sau tháng
      invoice({ id: "i4", code: "INV-4", issueYmd: null }), // chưa xuất
      invoice({ id: "i5", code: "INV-5", dueYmd: "2026-12-31", legs: [leg({ amount: 22_000_000, bankYmd: "2027-01-05" })] }), // thu sau tháng
    ],
  });
  const rows = opsRows("receivable", f, DEC, TODAY);
  assert.deepEqual(rows.rows.map((r) => r.id), ["i1", "i5"]);
  const s = buildOpsSummary(f, DEC, TODAY);
  assert.equal(s.receivable, 30_000_000);
  assert.deepEqual(s.overdue, { amount: 10_000_000, count: 1 });
  // Tháng đã qua: hạn ≤ ngày cuối tháng là quá hạn.
  assert.equal(overdueCutoff("2026-11-30", TODAY), "2026-12-01");
  assert.equal(overdueCutoff("2026-12-31", TODAY), TODAY);
  const nov = buildOpsSummary(facts({ invoices: [invoice({ issueYmd: "2026-11-01", dueYmd: "2026-11-30" })] }), { ...DEC, month: "2026-11" }, TODAY);
  assert.deepEqual(nov.overdue, { amount: 20_000_000, count: 1 });
});

test("Ngân sách / Đã chi: ngân sách đã duyệt của kỳ, Đã chi = yêu cầu Được chi; kỳ không có ngân sách → Chưa có (không 0), % —", () => {
  const f = facts({
    budgets: [
      budget({
        spends: [
          { id: "s1", item: "Quảng cáo", amount: 10_000_000, result: "APPROVED", decidedYmd: "2026-12-03", requesterName: "An" },
          { id: "s2", item: "Vượt", amount: 90_000_000, result: "OVER_LIMIT", decidedYmd: "2026-12-04", requesterName: "An" },
          { id: "s3", item: "Chặn", amount: 1, result: "BLOCKED", decidedYmd: "2026-12-04", requesterName: null },
        ],
      }),
      budget({ id: "b2", status: "SUBMITTED", amountLimit: 999 }),
      budget({ id: "b3", period: "2026-11", amountLimit: 777 }),
      budget({ id: "b4", amountLimit: 30_000_000, contractStatuses: ["Đang nghiệm thu"] }),
    ],
  });
  const s = buildOpsSummary(f, DEC, TODAY);
  assert.equal(s.budget, 80_000_000);
  assert.equal(s.spent, 10_000_000);
  assert.equal(s.spentRatio, 0.125);
  const accepting = buildOpsSummary(f, { ...DEC, status: "Đang nghiệm thu" }, TODAY);
  assert.equal(accepting.budget, 30_000_000);
  assert.equal(accepting.spent, 0, "có ngân sách mà chưa chi → 0 thật");
  const none = buildOpsSummary(f, { ...DEC, month: "2026-10" }, TODAY);
  assert.equal(none.budget, null);
  assert.equal(none.spent, null);
  assert.equal(none.spentRatio, null);
  assert.equal(ratioOf(5, 0), null);
  assert.equal(ratioOf(null, 10), null);
});

test("AC1: tổng danh sách mở từ thẻ = số trên thẻ, với mọi thẻ, tháng và trạng thái HĐ", () => {
  const f = facts({
    contracts: [contract(), contract({ id: "c2", kind: "ANNEX", status: "Chờ ký", valueExVat: 3 })],
    invoices: [
      invoice({ legs: [leg(), leg({ id: "l2", amount: 3_333_333 })] }),
      invoice({ id: "i2", contractStatus: "Chờ ký", amountExVat: 7_777_777, vatRate: 8, legs: [leg({ id: "l3", amount: 1_234_567 })] }),
    ],
    budgets: [budget({ spends: [{ id: "s1", item: "x", amount: 5, result: "APPROVED", decidedYmd: "2026-12-01", requesterName: null }] })],
  });
  for (const status of [null, "Đã ký", "Chờ ký", "Hủy"] as const) {
    for (const month of ["2026-11", "2026-12", ALL_MONTHS]) {
      const q: OpsQuery = { month, status, card: null };
      const s = buildOpsSummary(f, q, TODAY);
      const card = { value: s.value, collected: s.collected, receivable: s.receivable, budget: s.budget ?? 0, spent: s.spent ?? 0 };
      for (const c of OPS_CARDS) assert.equal(sumAmount(opsRows(c, f, q, TODAY).rows), card[c], `${c} ${month} ${status}`);
    }
  }
});

test("AC8: câu ghi chú công nợ đúng nguyên văn Anna duyệt, cùng chữ ở messages vi", () => {
  assert.equal(OPS_DEBT_NOTE, "Còn phải thu là phần đã xuất hóa đơn chưa thu. Phần chưa xuất hóa đơn không tính vào công nợ.");
  const vi = JSON.parse(readFileSync(join(process.cwd(), "messages", "vi.json"), "utf8"));
  assert.equal(vi.components.ceo.ops.debtNote, OPS_DEBT_NOTE);
});

test("AC3: khối Chờ CEO duyệt gọi đúng hàm nguồn của nút Chờ tôi duyệt (OGS-179), không tự đếm", () => {
  const src = readFileSync(join(process.cwd(), "src/lib/ceo/ceo-ops-server.ts"), "utf8");
  assert.match(src, /return await listMyApprovals\(session\);/);
  const page = readFileSync(join(process.cwd(), "src/app/(dashboard)/ceo/page.tsx"), "utf8");
  assert.match(page, /loadCeoApprovals\(session\)/);
});

// ---------- OGS-240: Tất cả tháng ----------

test("OGS-240 URL: ?month=all → Tất cả tháng, link giữ month=all; mở lần đầu vẫn là tháng hiện tại", () => {
  assert.equal(parseOpsQuery({ month: "all" }, TODAY).month, ALL_MONTHS);
  assert.equal(parseOpsQuery({}, TODAY).month, "2026-12");
  assert.equal(parseOpsQuery({ month: "ALL" }, TODAY).month, "2026-12", "chữ lạ → tháng hiện tại");
  assert.equal(opsHref({ month: ALL_MONTHS, status: "Đã ký", card: "value" }), "/ceo?tab=ops&month=all&status=SIGNED&card=value");
});

test("OGS-240 Tất cả tháng: Giá trị HĐ / Đã thu / Đã chi cộng mọi thời gian, Còn phải thu tới hôm nay, Ngân sách mọi kỳ", () => {
  const f = facts({
    contracts: [
      contract(),
      contract({ id: "c2", code: "CON002", signedYmd: "2025-03-01", valueExVat: 40_000_000 }),
      contract({ id: "c3", code: "CON003", signedYmd: "2027-02-01", valueExVat: 5 }),
      contract({ id: "c4", code: "CON004", signedYmd: null, valueExVat: 999 }), // chưa ký → không tính (như theo tháng)
    ],
    invoices: [
      invoice({
        id: "i1",
        issueYmd: "2026-10-01",
        dueYmd: "2026-11-01",
        legs: [leg({ id: "l1", amount: 11_000_000, bankYmd: "2026-10-15" }), leg({ id: "l2", amount: 5_500_000, bankYmd: "2026-12-20" })],
      }), // 22tr gồm VAT, đã thu 16,5tr → còn 5tr trước VAT, quá hạn
      invoice({ id: "i2", code: "INV-2", issueYmd: "2026-12-30", dueYmd: "2027-01-30" }), // xuất sau hôm nay → chưa tính
      invoice({ id: "i3", code: "INV-3", issueYmd: "2026-12-01", dueYmd: "2026-12-31", legs: [leg({ id: "l3", amount: 22_000_000, bankYmd: "2026-12-25" })] }), // thu sau hôm nay → còn đủ 20tr
    ],
    budgets: [
      budget({ spends: [{ id: "s1", item: "x", amount: 7, result: "APPROVED", decidedYmd: "2026-12-01", requesterName: null }] }),
      budget({ id: "b2", period: "2026-11", amountLimit: 20_000_000, spends: [{ id: "s2", item: "y", amount: 3, result: "APPROVED", decidedYmd: "2026-11-03", requesterName: null }] }),
      budget({ id: "b3", period: "2025-01", status: "DRAFT", amountLimit: 1 }),
    ],
  });
  const all: OpsQuery = { month: ALL_MONTHS, status: null, card: null };
  const s = buildOpsSummary(f, all, TODAY);
  assert.equal(s.value, 140_000_005);
  assert.equal(s.contractCount, 3);
  assert.equal(s.collected, 35_000_000, "l1 10tr + l2 5tr + l3 20tr trước VAT, mọi ngày giao dịch");
  assert.deepEqual(opsRows("receivable", f, all, TODAY).rows.map((r) => r.id), ["i1", "i3"]);
  assert.equal(s.receivable, 25_000_000);
  assert.deepEqual(s.overdue, { amount: 5_000_000, count: 1 }, "quá hạn = hạn trước hôm nay");
  assert.equal(s.budget, 70_000_000);
  assert.equal(s.spent, 10);
  // Chọn lại 1 tháng → số như trước (chỉ tháng đó).
  const dec = buildOpsSummary(f, DEC, TODAY);
  assert.equal(dec.value, 100_000_000);
  assert.equal(dec.budget, 50_000_000);
  // Không có ngân sách đã duyệt nào → Chưa có.
  assert.equal(buildOpsSummary(facts(), all, TODAY).budget, null);
});

test("OGS-240 Tất cả tháng: messages có chữ Tất cả tháng / Tất cả trạng thái và câu gợi ý riêng (vi + en)", () => {
  for (const lang of ["vi", "en"]) {
    const m = JSON.parse(readFileSync(join(process.cwd(), "messages", `${lang}.json`), "utf8")).components.ceo.ops;
    assert.ok(m.filter.tatCaThang, lang);
    for (const k of ["value", "receivable", "budget", "budgetMissing"]) assert.ok(m.hintAll[k], `${lang} hintAll.${k}`);
    for (const k of OPS_CARDS) assert.ok(m.list.nguonAll[k], `${lang} nguonAll.${k}`);
  }
  const vi = JSON.parse(readFileSync(join(process.cwd(), "messages", "vi.json"), "utf8")).components.ceo.ops.filter;
  assert.equal(vi.tatCaThang, "Tất cả tháng");
  assert.equal(vi.moiTrangThai, "Tất cả trạng thái");
});
