import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SHARING_LEVEL,
  canAssignSharingLevel,
  canSeeSharingLevel,
  sharingLevelWhere,
  visibleSharingLevels,
} from "./sharing-level";

const core = { canViewCore: true };
const normal = { canViewCore: false };

test("mặc định là Nội bộ", () => {
  assert.equal(DEFAULT_SHARING_LEVEL, "INTERNAL");
});

test("người không có quyền cốt lõi không thấy CORE_INTERNAL, vẫn thấy Nội bộ / Có thể chia sẻ", () => {
  assert.equal(canSeeSharingLevel(normal, "CORE_INTERNAL"), false);
  assert.equal(canSeeSharingLevel(normal, "INTERNAL"), true);
  assert.equal(canSeeSharingLevel(normal, "SHAREABLE"), true);
  assert.deepEqual(visibleSharingLevels(normal), ["INTERNAL", "SHAREABLE"]);
  assert.deepEqual(sharingLevelWhere(normal), { sharingLevel: { in: ["INTERNAL", "SHAREABLE"] } });
});

test("người có quyền cốt lõi thấy cả 3 mức", () => {
  assert.deepEqual(visibleSharingLevels(core), ["CORE_INTERNAL", "INTERNAL", "SHAREABLE"]);
  assert.equal(canSeeSharingLevel(core, "CORE_INTERNAL"), true);
});

test("mức lạ / trống → không thấy, không chọn được", () => {
  assert.equal(canSeeSharingLevel(core, "PUBLIC"), false);
  assert.equal(canSeeSharingLevel(core, null), false);
  assert.equal(canAssignSharingLevel(core, ""), false);
});

test("không có quyền cốt lõi thì không chọn được Nội bộ cốt lõi", () => {
  assert.equal(canAssignSharingLevel(normal, "CORE_INTERNAL"), false);
  assert.equal(canAssignSharingLevel(normal, "SHAREABLE"), true);
  assert.equal(canAssignSharingLevel(core, "CORE_INTERNAL"), true);
});
