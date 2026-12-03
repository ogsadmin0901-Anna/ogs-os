import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canDeleteChannel,
  channelDeleteDenial,
  DELETE_DM_ERROR,
  DELETE_FORBIDDEN_ERROR,
  DELETE_RETAIL_ERROR,
  isRetailNotifyChannel,
} from "./chat-channel-delete-model";

const group = { id: "ch1", type: "PUBLIC", name: "Team Retail", createdById: "u1" };

test("canDeleteChannel: người tạo / quản lý Chat được; người khác, DM thì không", () => {
  assert.equal(canDeleteChannel(group, "u1", false), true);
  assert.equal(canDeleteChannel(group, "u2", true), true);
  assert.equal(canDeleteChannel(group, "u2", false), false);
  assert.equal(canDeleteChannel({ ...group, type: "PRIVATE" }, "u1", false), true);
  assert.equal(canDeleteChannel({ ...group, type: "DM" }, "u1", true), false);
  // Kênh mất người tạo (tài khoản bị xoá) → chỉ quản lý Chat.
  assert.equal(canDeleteChannel({ ...group, createdById: null }, "u1", false), false);
});

test("isRetailNotifyChannel: khớp theo mã hoặc tên (không phân biệt hoa thường, bỏ khoảng trắng); trống bỏ qua", () => {
  assert.equal(isRetailNotifyChannel(group, ["ch1"]), true);
  assert.equal(isRetailNotifyChannel(group, ["  team retail "]), true);
  assert.equal(isRetailNotifyChannel(group, [undefined, "", "  ", null]), false);
  assert.equal(isRetailNotifyChannel(group, ["Dịch vụ"]), false);
  assert.equal(isRetailNotifyChannel({ id: "ch2", name: "Dịch Vụ" }, [undefined, "dịch vụ"]), true);
  assert.equal(isRetailNotifyChannel({ id: "ch3", name: null }, ["Team Retail"]), false);
});

test("channelDeleteDenial: DM → quyền → nhóm báo đơn / dịch vụ → được xoá", () => {
  const ok = { userId: "u1", moderator: false, retailRefs: [] as string[] };
  assert.equal(channelDeleteDenial({ ...group, type: "DM" }, { ...ok, moderator: true }), DELETE_DM_ERROR);
  assert.equal(channelDeleteDenial(group, { ...ok, userId: "u2" }), DELETE_FORBIDDEN_ERROR);
  assert.equal(channelDeleteDenial(group, { ...ok, retailRefs: ["TEAM RETAIL"] }), DELETE_RETAIL_ERROR);
  // ADMIN / quản lý Chat cũng bị chặn ở nhóm báo đơn.
  assert.equal(channelDeleteDenial(group, { userId: "u9", moderator: true, retailRefs: ["ch1"] }), DELETE_RETAIL_ERROR);
  assert.equal(channelDeleteDenial(group, ok), null);
  assert.equal(channelDeleteDenial({ ...group, type: "PRIVATE" }, { userId: "u9", moderator: true, retailRefs: ["x"] }), null);
});
