// node:test — chạy: node --import tsx --test src/lib/import/cli.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { legacyImportCli, rollbackCli, type CliDeps } from "@/lib/import/cli";
import { readXlsx } from "@/lib/import/table-reader";
import { fakeStore, FIXTURE_DIR } from "@/lib/import/test-fixtures";
import { REPORT_SHEETS } from "@/lib/import/report";
import type { MemoryImportStore } from "@/lib/import/memory-store";

const FAKE_ENV = { DATABASE_URL: "postgresql://u:p@localhost:5432/ogs_fake_import", USER: "kt" };

function deps(store: MemoryImportStore | null, env: Record<string, string | undefined> = FAKE_ENV) {
  const lines: string[] = [];
  const files = new Map<string, Buffer>();
  let opened = 0;
  const d: CliDeps = {
    env,
    openStore: async () => {
      opened++;
      if (!store) throw new Error("không được mở DB");
      return { store, close: async () => {} };
    },
    writeFile: async (f, data) => { files.set(f, data); },
    log: (l) => lines.push(l),
  };
  return { d, lines, files, opened: () => opened };
}

const ARGS = ["--dir", FIXTURE_DIR, "--sources", "sales,hr", "--out", "/tmp/out"];

test("AC8: thiếu --confirm-fake-db → dừng, không mở DB, không ghi gì", async () => {
  const store = fakeStore();
  const x = deps(store);
  assert.equal(await legacyImportCli(ARGS, x.d), 2);
  assert.equal(x.opened(), 0);
  assert.match(x.lines.join("\n"), /thiếu cờ --confirm-fake-db/);
  assert.equal(store.batches.length, 0);
  assert.equal(store.data.customers.size, 1);
  const y = deps(store);
  assert.equal(await rollbackCli(["--batch", "IMP-20261209-001"], y.d), 2);
  assert.equal(y.opened(), 0);
});

test("NODE_ENV=production hoặc DB production → từ chối, không mở DB", async () => {
  const a = deps(null, { ...FAKE_ENV, NODE_ENV: "production" });
  assert.equal(await legacyImportCli([...ARGS, "--confirm-fake-db"], a.d), 2);
  const b = deps(null, { DATABASE_URL: "postgresql://u:p@db:5432/ogs_os" });
  assert.equal(await rollbackCli(["--batch", "IMP-1", "--confirm-fake-db"], b.d), 2);
  assert.equal(a.opened() + b.opened(), 0);
});

test("chạy đủ: xuất <mã lô>.xlsx đủ 7 sheet, in số liệu; hoàn tác theo mã lô", async () => {
  const store = fakeStore();
  const x = deps(store);
  assert.equal(await legacyImportCli([...ARGS, "--confirm-fake-db", "--by", "Thiên An"], x.d), 0);
  const code = store.batches[0].code;
  assert.equal(store.batches[0].createdBy, "Thiên An");
  const file = x.files.get(`/tmp/out/${code}.xlsx`);
  assert.ok(file);
  const book = readXlsx(file);
  assert.deepEqual([...book.keys()], Object.values(REPORT_SHEETS));
  assert.equal(book.get(REPORT_SHEETS.overview)![0][1], code);
  const out = x.lines.join("\n");
  assert.match(out, /SALES \/ Deal: đọc 17 · nhập 6 · đã có từ lô trước 0 · bị loại 9 · chờ duyệt 2/);
  assert.match(out, /tổng tiền theo tháng: khớp/);

  const y = deps(store);
  assert.equal(await rollbackCli(["--batch", code, "--confirm-fake-db"], y.d), 0);
  assert.match(y.lines.join("\n"), /Đã hoàn tác lô/);
  assert.equal(store.data.customers.size, 1);
});

test("thiếu tham số → báo cách dùng", async () => {
  const x = deps(fakeStore());
  assert.equal(await legacyImportCli(["--confirm-fake-db", "--sources", "sales"], x.d), 2);
  assert.match(x.lines[0], /Thiếu --dir/);
  assert.equal(await legacyImportCli(["--confirm-fake-db", "--dir", FIXTURE_DIR], x.d), 2);
  assert.equal(x.opened(), 0);
});
