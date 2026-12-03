import { test } from "node:test";
import assert from "node:assert/strict";
import { demoSeedRefusal } from "./db-guard";

const ON = { ALLOW_DEMO_SEED: "true" };
const url = (db: string) => `postgresql://u:p@127.0.0.1:5432/${db}`;

test("demoSeedRefusal cho chạy trên DB thử khi bật cờ", () => {
  assert.equal(demoSeedRefusal(url("agt_qmsdev_70"), ON), null);
});

test("demoSeedRefusal từ chối khi thiếu cờ hoặc cờ khác true", () => {
  assert.match(demoSeedRefusal(url("agt_x"), {}) ?? "", /ALLOW_DEMO_SEED/);
  assert.match(demoSeedRefusal(url("agt_x"), { ALLOW_DEMO_SEED: "1" }) ?? "", /ALLOW_DEMO_SEED/);
});

test("demoSeedRefusal từ chối DB prod, dev và bản sao ogs_os*", () => {
  for (const name of ["ogs_os", "ogs_os_dev", "ogs_os_backup", "OGS_OS"]) {
    assert.match(demoSeedRefusal(url(name), ON) ?? "", /DB thật/, name);
  }
});

test("demoSeedRefusal từ chối khi DATABASE_URL trống hoặc không parse được", () => {
  assert.match(demoSeedRefusal(undefined, ON) ?? "", /DATABASE_URL trống/);
  assert.match(demoSeedRefusal("not a url", ON) ?? "", /tên DB/);
  assert.match(demoSeedRefusal("postgresql://u:p@h:5432/", ON) ?? "", /tên DB/);
});
