// node:test — chạy: npx tsx --test src/lib/chat/chat-channel-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PURPOSE_MAX,
  RETENTION_NOTE_MAX,
  channelNoteError,
  cleanNote,
  effectiveKind,
  groupChatChannels,
  isPublicCompanyChannel,
  type GroupableChannel,
} from "@/lib/chat/chat-channel-model";

test("effectiveKind: có dự án → project (kể cả dữ liệu cũ kind company)", () => {
  assert.equal(effectiveKind({ kind: "company", projectId: "p1" }), "project");
  assert.equal(effectiveKind({ kind: "project", projectId: null }), "project");
  assert.equal(effectiveKind({ kind: null, projectId: null }), "company");
  assert.equal(effectiveKind({ kind: "lạ" }), "company");
});

test("isPublicCompanyChannel: kênh dự án PUBLIC cũ không còn công khai", () => {
  assert.equal(isPublicCompanyChannel({ type: "PUBLIC", projectId: null }), true);
  assert.equal(isPublicCompanyChannel({ type: "PUBLIC", projectId: "p1" }), false);
  assert.equal(isPublicCompanyChannel({ type: "PRIVATE", projectId: null }), false);
  assert.equal(isPublicCompanyChannel({ type: "DM" }), false);
});

test("cleanNote / channelNoteError", () => {
  assert.equal(cleanNote("  Lưu 1 năm "), "Lưu 1 năm");
  assert.equal(cleanNote("   "), null);
  assert.equal(cleanNote(undefined), null);
  assert.equal(channelNoteError("a".repeat(PURPOSE_MAX), "b".repeat(RETENTION_NOTE_MAX)), null);
  assert.equal(channelNoteError(`  ${"a".repeat(PURPOSE_MAX)}  `, null), null);
  assert.equal(channelNoteError("a".repeat(PURPOSE_MAX + 1), null), "purposeTooLong");
  assert.equal(channelNoteError(null, "b".repeat(RETENTION_NOTE_MAX + 1)), "retentionTooLong");
});

const ch = (id: string, extra: Partial<GroupableChannel> = {}): GroupableChannel => ({ id, type: "PRIVATE", kind: "company", ...extra });

test("groupChatChannels: Công ty trước, rồi từng dự án theo tên; bỏ DM", () => {
  const groups = groupChatChannels([
    ch("c1", { type: "PUBLIC" }),
    ch("p-b", { kind: "project", projectId: "pb", project: { id: "pb", name: "Beta", spaceId: "s1" } }),
    ch("dm", { type: "DM" }),
    ch("p-a", { kind: "project", projectId: "pa", project: { id: "pa", name: "alpha", spaceId: "s1" } }),
    ch("c2"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.key, g.kind === "project" ? g.label : "Công ty", g.channels.map((c) => c.id)]),
    [
      ["company", "Công ty", ["c1", "c2"]],
      ["p:pa", "alpha", ["p-a"]],
      ["p:pb", "Beta", ["p-b"]],
    ],
  );
  const alpha = groups[1];
  assert.ok(alpha.kind === "project" && alpha.project?.id === "pa" && !alpha.deleted);
});

test("groupChatChannels: Công ty luôn có (trống), dự án không xem được không lộ tên, dự án đã xoá dùng tên chụp lại", () => {
  const groups = groupChatChannels([
    // Thành viên kênh nhưng không xem được dự án Riêng tư → project null.
    ch("hidden", { kind: "project", projectId: "px", project: null }),
    // Dự án đã xoá → projectId null, kind project, tên chụp lại.
    ch("gone", { kind: "project", projectId: null, projectName: "Dự án cũ" }),
    ch("gone2", { kind: "project", projectId: null, projectName: null }),
    // Dữ liệu cũ: có projectId nhưng kind còn company → vẫn là kênh dự án.
    ch("legacy", { kind: "company", projectId: "pl", project: { id: "pl", name: "Legacy", spaceId: "s2" } }),
  ]);
  assert.equal(groups[0].key, "company");
  assert.deepEqual(groups[0].channels, []);
  const rest = groups.slice(1).map((g) => (g.kind === "project" ? [g.label, g.deleted, g.project?.id ?? null, g.channels[0].id] : []));
  assert.deepEqual(rest, [
    ["Dự án cũ", true, null, "gone"],
    ["Legacy", false, "pl", "legacy"],
    [null, true, null, "gone2"],
    [null, false, null, "hidden"],
  ]);
});
