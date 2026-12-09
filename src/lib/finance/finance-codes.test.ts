import { test } from "node:test";
import assert from "node:assert/strict";
import { bumpFinanceCounter, formatFinanceCode, nextFinanceCode, type CounterTx } from "./finance-codes";

// 00:30 ngày 01/01/2027 giờ VN = 17:30 ngày 31/12/2026 UTC — năm trong mã theo giờ VN.
const NEW_YEAR_VN = new Date("2026-12-31T17:30:00Z");
const LATE_2026_VN = new Date("2026-12-31T16:59:00Z");

/** Tx giả: bộ đếm trong bộ nhớ, tăng nguyên tử như UPSERT … RETURNING (mỗi lệnh chạy trọn rồi mới tới lệnh sau). */
function fakeTx(start: Record<string, number> = {}): CounterTx & { counters: Map<string, number>; calls: number } {
  const counters = new Map(Object.entries(start));
  const tx = {
    counters,
    calls: 0,
    async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
      tx.calls++;
      const key = String(values[0]);
      // nhường lượt để các lệnh "cùng lúc" xen nhau
      await new Promise((r) => setTimeout(r, Math.random() * 3));
      const value = (counters.get(key) ?? 0) + 1;
      counters.set(key, value);
      return [{ value }];
    },
  };
  return tx as unknown as CounterTx & { counters: Map<string, number>; calls: number };
}

test("formatFinanceCode: đệm 0 đúng độ dài, có năm với INV / EXP / BNK", () => {
  assert.equal(formatFinanceCode("CON", 7, NEW_YEAR_VN), "CON007");
  assert.equal(formatFinanceCode("VEN", 12, NEW_YEAR_VN), "VEN012");
  assert.equal(formatFinanceCode("INV", 42, NEW_YEAR_VN), "INV-2027-042");
  assert.equal(formatFinanceCode("EXP", 5, NEW_YEAR_VN), "EXP-2027-0005");
  assert.equal(formatFinanceCode("BNK", 123, NEW_YEAR_VN), "BNK-2027-0123");
});

test("formatFinanceCode: vượt độ dài thì in đủ số, không cắt", () => {
  assert.equal(formatFinanceCode("CON", 1234, NEW_YEAR_VN), "CON1234");
  assert.equal(formatFinanceCode("INV", 1000, NEW_YEAR_VN), "INV-2027-1000");
  assert.equal(formatFinanceCode("EXP", 12345, NEW_YEAR_VN), "EXP-2027-12345");
});

test("formatFinanceCode: năm theo giờ VN (23:59 UTC 31/12 đã là năm mới ở VN)", () => {
  assert.equal(formatFinanceCode("INV", 1, LATE_2026_VN), "INV-2026-001");
  assert.equal(formatFinanceCode("INV", 1, NEW_YEAR_VN), "INV-2027-001");
});

test("AC1: bộ đếm INV ở 41, sang năm 2027 → INV-2027-042 (không reset); EXP, BNK cũng vậy", async () => {
  const tx = fakeTx({ INV: 41, EXP: 41, BNK: 41 });
  assert.equal(await nextFinanceCode(tx, "INV", NEW_YEAR_VN), "INV-2027-042");
  assert.equal(await nextFinanceCode(tx, "EXP", NEW_YEAR_VN), "EXP-2027-0042");
  assert.equal(await nextFinanceCode(tx, "BNK", NEW_YEAR_VN), "BNK-2027-0042");
  assert.equal(await nextFinanceCode(tx, "INV", NEW_YEAR_VN), "INV-2027-043");
});

test("bộ đếm chưa có dòng → bắt đầu từ 1; các key đếm riêng", async () => {
  const tx = fakeTx();
  assert.equal(await nextFinanceCode(tx, "CON"), "CON001");
  assert.equal(await nextFinanceCode(tx, "VEN"), "VEN001");
  assert.equal(await nextFinanceCode(tx, "CON"), "CON002");
});

test("AC2: nhiều lần cấp cùng lúc → không trùng mã", async () => {
  const tx = fakeTx({ INV: 41 });
  const codes = await Promise.all(Array.from({ length: 30 }, () => nextFinanceCode(tx, "INV", NEW_YEAR_VN)));
  assert.equal(new Set(codes).size, 30);
  assert.equal(tx.counters.get("INV"), 71);
});

test("bumpFinanceCounter gửi key qua tham số (không nối chuỗi SQL)", async () => {
  const seen: unknown[] = [];
  const tx = {
    async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
      seen.push(strings.join("?"), ...values);
      return [{ value: 9 }];
    },
  } as unknown as CounterTx;
  assert.equal(await bumpFinanceCounter(tx, "INV"), 9);
  assert.match(String(seen[0]), /ON CONFLICT \("key"\) DO UPDATE SET "value" = "fin_code_counter"\."value" \+ 1/);
  assert.equal(seen[1], "INV");
});
