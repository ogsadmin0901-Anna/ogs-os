import { test } from "node:test";
import assert from "node:assert/strict";
import { dataFixCli, type DataFixCliDeps } from "./data-fix-cli";
import { MemoryDataFixStore, memoryInvoices } from "./data-fix-memory";
import { REVIEW_SHEET } from "./data-fix-model";
import { readXlsx, writeXlsx } from "./table-reader";

const DEV = { DATABASE_URL: "postgresql://u:p@localhost:5432/ogs_os_dev", USER: "kt" };
const PROD = { DATABASE_URL: "postgresql://u:p@db:5432/ogs_os", USER: "ops" };
const NOW = new Date("2026-12-20T03:00:00Z");

function deps(store: MemoryDataFixStore, env: Record<string, string>) {
  const files = new Map<string, Buffer>();
  const lines: string[] = [];
  let opened = 0;
  const d: DataFixCliDeps = {
    env,
    openStore: async () => {
      opened++;
      return { store, close: async () => {} };
    },
    readFile: async (f) => {
      const b = files.get(f);
      if (!b) throw new Error("ENOENT");
      return b;
    },
    writeFile: async (f, data) => void files.set(f, data),
    log: (l) => lines.push(l),
    now: () => NOW,
    cwd: "/w",
  };
  return { d, files, lines, opened: () => opened };
}

test("AC4: apply thiếu --approved-by → từ chối, không mở DB, không ghi gì", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const t = deps(store, DEV);
  assert.equal(await dataFixCli(["apply", "--file", "a.xlsx"], t.d), 2);
  assert.equal(t.opened(), 0);
  assert.match(t.lines[0], /Từ chối chạy: thiếu --approved-by/);
  assert.equal(await dataFixCli(["rollback", "--batch", "IMP-20261220-001"], t.d), 2);
  assert.equal(t.opened(), 0);
});

test("AC3 + AC5: preview trên DB production (chỉ đọc) → file Excel; Anna sửa; apply có người duyệt → lô; rollback có người duyệt", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const t = deps(store, PROD);
  assert.equal(await dataFixCli(["preview", "--out", "bao-cao"], t.d), 0);
  assert.equal(store.writeTransactions, 0);
  const file = "/w/bao-cao/DOI-CHIEU-V63-20261220-1000.xlsx";
  assert.ok(t.files.has(file), [...t.files.keys()].join(","));
  assert.ok(t.lines.some((l) => l.includes("DB PRODUCTION")));
  assert.ok(t.lines.some((l) => l.includes("không ghi gì vào DB. 4 dòng, 0 dòng đề xuất đổi giá trị")));

  // Anna đổi 1 hóa đơn sang Đặt cọc rồi gửi lại file.
  const sheets = readXlsx(t.files.get(file)!);
  const review = sheets.get(REVIEW_SHEET)!;
  review[1][5] = "Đặt cọc";
  t.files.set("/w/da-duyet.xlsx", writeXlsx(sheets));

  assert.equal(await dataFixCli(["apply", "--file", "da-duyet.xlsx", "--approved-by", "Anna", "--approved-at", "2026-12-20 09:30", "--by", "Vận hành"], t.d), 0, t.lines.join("\n"));
  assert.equal(store.data.tables.fin_invoice[0].revenue_type, "DEPOSIT");
  assert.ok(t.lines.some((l) => l.startsWith("✅ Lô IMP-20261220-001: đã áp 1 dòng (3 dòng giữ nguyên")));
  const audit = store.data.audit[0].after as Record<string, unknown>;
  assert.equal(audit.approvedBy, "Anna");
  assert.equal(audit.approvedAt, "2026-12-20T02:30:00.000Z");
  assert.equal(audit.runBy, "Vận hành");
  assert.equal(audit.file, "da-duyet.xlsx");
  assert.match(String(audit.fileSha256), /^[0-9a-f]{64}$/);

  // Áp lại cùng file: giá trị cũ (REVENUE) không còn khớp DB (DEPOSIT) → dừng, báo dòng lệch.
  assert.equal(await dataFixCli(["apply", "--file", "da-duyet.xlsx", "--approved-by", "Anna"], t.d), 1);
  assert.ok(t.lines.some((l) => /Dòng 2 · fin_invoice INV-2026-001: Giá trị cũ không khớp/.test(l)));
  assert.equal(store.data.batches.length, 1);

  assert.equal(await dataFixCli(["rollback", "--batch", "IMP-20261220-001", "--approved-by", "Anna"], t.d), 0);
  assert.equal(store.data.tables.fin_invoice[0].revenue_type, "REVENUE");
});

test("apply: thiếu --file / file không đọc được / giá trị mới sai / giờ duyệt sai → dừng, không ghi", async () => {
  const store = new MemoryDataFixStore(memoryInvoices());
  const t = deps(store, DEV);
  assert.equal(await dataFixCli(["apply", "--approved-by", "Anna"], t.d), 2);
  assert.equal(await dataFixCli(["apply", "--file", "khong-co.xlsx", "--approved-by", "Anna"], t.d), 2);
  assert.equal(await dataFixCli(["apply", "--file", "x.xlsx", "--approved-by", "Anna", "--approved-at", "hôm qua"], t.d), 2);
  t.files.set(
    "/w/sai.xlsx",
    writeXlsx(new Map([[REVIEW_SHEET, [["Bảng", "ID", "Mã", "Cột", "Giá trị cũ", "Giá trị mới", "Ghi chú"], ["fin_invoice", "inv1", "INV-2026-001", "revenue_type", "REVENUE", "Tiền lạ", ""]]]])),
  );
  assert.equal(await dataFixCli(["apply", "--file", "sai.xlsx", "--approved-by", "Anna"], t.d), 1);
  assert.ok(t.lines.some((l) => l.includes("File có 1 lỗi — dừng cả lô")));
  assert.equal(store.writeTransactions, 0);
  assert.equal(store.data.batches.length, 0);
});

test("preview --only OGS-180 trên DB production: chỉ xem trước, sheet riêng, nhắc Anna duyệt trước khi phát hành, không hướng dẫn áp", async () => {
  const data = memoryInvoices();
  data.previewOnly = { "ogs180-notification-category": [{ id: "n1", code: null, old: "system", new: "chat", note: "Loại mention" }] };
  const store = new MemoryDataFixStore(data);
  const t = deps(store, PROD);
  assert.equal(await dataFixCli(["preview", "--only", "OGS-180", "--out", "dc"], t.d), 0);
  assert.equal(store.writeTransactions, 0);
  const out = t.lines.join("\n");
  assert.match(out, /DB PRODUCTION/);
  assert.match(out, /ogs180-notification-category \(chỉ xem trước\): 1 dòng/);
  assert.match(out, /Sheet "Chỉ xem trước": 1 dòng file SQL sẽ tự đổi khi phát hành \(prisma\/sql\/2026-12-19-ogs180-notifications.sql\)/);
  assert.match(out, /Anna đồng ý thì phát hành, không đồng ý thì hoãn phát hành/);
  assert.doesNotMatch(out, /data:v63 -- apply/);
  const sheets = readXlsx(t.files.get("/w/dc/DOI-CHIEU-V63-20261220-1000.xlsx")!);
  assert.equal(sheets.get(REVIEW_SHEET)!.length, 1);
  assert.deepEqual(sheets.get("Chỉ xem trước")![1].slice(0, 6), ["notification", "n1", "", "category", "system", "chat"]);
});
