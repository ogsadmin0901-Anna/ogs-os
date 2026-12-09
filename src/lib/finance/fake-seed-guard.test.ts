import { test } from "node:test";
import assert from "node:assert/strict";
import { FAKE_DB_FLAG, fakeFinanceSeedRefusal } from "./fake-seed-guard";

const URL = "postgresql://u:p@127.0.0.1:5432/agt_fake";

test("script dữ liệu giả: bắt buộc cờ --confirm-fake-db", () => {
  assert.match(fakeFinanceSeedRefusal([], { DATABASE_URL: URL }) ?? "", /--confirm-fake-db/);
  assert.equal(fakeFinanceSeedRefusal([FAKE_DB_FLAG], { DATABASE_URL: URL }), null);
});

test("script dữ liệu giả: từ chối NODE_ENV=production, DB trống, DB production", () => {
  assert.match(fakeFinanceSeedRefusal([FAKE_DB_FLAG], { DATABASE_URL: URL, NODE_ENV: "production" }) ?? "", /production/);
  assert.match(fakeFinanceSeedRefusal([FAKE_DB_FLAG], {}) ?? "", /DATABASE_URL trống/);
  assert.match(fakeFinanceSeedRefusal([FAKE_DB_FLAG], { DATABASE_URL: "postgresql://u:p@h:5432/ogs_os" }) ?? "", /production/);
  assert.equal(fakeFinanceSeedRefusal([FAKE_DB_FLAG], { DATABASE_URL: URL, NODE_ENV: "development" }), null);
});
