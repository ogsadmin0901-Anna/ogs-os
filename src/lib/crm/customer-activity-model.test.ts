import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activityTypeLabel,
  canSeeRestrictedDocuments,
  dedupeParticipants,
  documentDisplayName,
  documentUrlError,
  formActivityTypes,
  hiddenDocumentsLabel,
  maskDocuments,
  parseInteractionFilter,
  parseStoredDocuments,
  parseStoredParticipants,
  participantUserIds,
  PARTICIPANTS_MAX,
  timelineQueryPlan,
  timelineSource,
  URL_INVALID,
  URL_REQUIRED,
  type ActivityDocument,
} from "@/lib/crm/customer-activity-model";

test("form mới chỉ 4 loại; sửa tương tác cũ giữ loại cũ", () => {
  assert.deepEqual(formActivityTypes(), ["MEETING", "CALL", "EMAIL", "NOTE"]);
  assert.deepEqual(formActivityTypes("CALL"), ["MEETING", "CALL", "EMAIL", "NOTE"]);
  assert.deepEqual(formActivityTypes("VISIT"), ["MEETING", "CALL", "EMAIL", "NOTE", "VISIT"]);
  assert.deepEqual(formActivityTypes("XYZ"), ["MEETING", "CALL", "EMAIL", "NOTE"]);
  assert.equal(activityTypeLabel("MEETING"), "Họp");
  assert.equal(activityTypeLabel("MESSAGE"), "Nhắn tin");
});

test("bộ lọc: giá trị lạ → Tất cả", () => {
  assert.equal(parseInteractionFilter("CALL"), "CALL");
  assert.equal(parseInteractionFilter("system"), "system");
  assert.equal(parseInteractionFilter("VISIT"), "all");
  assert.equal(parseInteractionFilter(undefined), "all");
  assert.equal(parseInteractionFilter({ type: "CALL" }), "all");
});

test("lọc Gọi: chỉ tương tác loại Gọi, không bình luận / deal / lịch sử (AC2)", () => {
  assert.deepEqual(timelineQueryPlan("CALL"), { activityTypes: ["CALL"], comments: false, dealComments: false, deals: false, changes: false });
});

test("lọc Hệ thống: chỉ lịch sử hệ thống (deal, đổi thông tin), không tương tác / bình luận (AC2)", () => {
  assert.deepEqual(timelineQueryPlan("system"), { activityTypes: null, comments: false, dealComments: false, deals: true, changes: true });
  assert.deepEqual(timelineQueryPlan("all"), { activityTypes: [], comments: true, dealComments: true, deals: true, changes: true });
});

test("nhãn nguồn: Ghi tay / Hệ thống", () => {
  assert.equal(timelineSource("activity"), "manual");
  assert.equal(timelineSource("comment"), "manual");
  assert.equal(timelineSource("deal_comment"), "manual");
  assert.equal(timelineSource("deal_created"), "system");
  assert.equal(timelineSource("deal_change"), "system");
  assert.equal(timelineSource("change"), "system");
});

test("kiểm link tài liệu", () => {
  assert.equal(documentUrlError(""), URL_REQUIRED);
  assert.equal(documentUrlError("   "), URL_REQUIRED);
  assert.equal(documentUrlError("https://docs.google.com/document/d/abc/edit"), null);
  assert.equal(documentUrlError("  http://drive.google.com/x  "), null);
  assert.equal(documentUrlError("docs.google.com/abc"), URL_INVALID);
  assert.equal(documentUrlError("javascript:alert(1)"), URL_INVALID);
  assert.equal(documentUrlError("data:text/html,hi"), URL_INVALID);
  assert.equal(documentUrlError("ftp://a.b/c"), URL_INVALID);
  assert.equal(documentUrlError("https://abc"), URL_INVALID);
  assert.equal(documentUrlError("https://a b.com"), URL_INVALID);
  assert.notEqual(documentUrlError(`https://a.com/${"x".repeat(2100)}`), null);
});

test("đọc tài liệu từ DB: bỏ link hỏng, loại lạ → Khác, restricted chỉ true khi đúng true", () => {
  const docs = parseStoredDocuments([
    { kind: "QUOTE", name: " Báo giá v2 ", url: "https://a.com/q", restricted: true },
    { kind: "??", name: "", url: "https://a.com/x", restricted: "yes" },
    { kind: "BRIEF", name: "x", url: "javascript:alert(1)" },
    null,
    "rác",
  ]);
  assert.deepEqual(docs, [
    { kind: "QUOTE", name: "Báo giá v2", url: "https://a.com/q", restricted: true },
    { kind: "OTHER", name: "", url: "https://a.com/x", restricted: false },
  ]);
  assert.deepEqual(parseStoredDocuments(null), []);
  assert.equal(documentDisplayName(docs[1]), "Khác");
});

test("che tài liệu hạn chế: người không có quyền không nhận tên / url (AC4)", () => {
  const docs: ActivityDocument[] = [
    { kind: "MINUTES", name: "Biên bản họp", url: "https://a.com/1", restricted: true },
    { kind: "QUOTE", name: "Báo giá", url: "https://a.com/2", restricted: false },
  ];
  const masked = maskDocuments(docs, false);
  assert.equal(masked.hiddenCount, 1);
  assert.deepEqual(masked.items, [docs[1]]);
  assert.ok(!JSON.stringify(masked).includes("Biên bản họp"));
  assert.ok(!JSON.stringify(masked).includes("https://a.com/1"));
  assert.equal(hiddenDocumentsLabel(masked.hiddenCount), "1 tài liệu hạn chế");
  assert.deepEqual(maskDocuments(docs, true), { items: docs, hiddenCount: 0 });
});

test("ai xem được tài liệu hạn chế: người nhập, người tham gia nhân viên OS, PIC, quản trị space", () => {
  const row = { createdById: "u1", participantUserIds: ["u2"], customerOwnerId: "u3" };
  const viewer = (userId: string, isSpaceAdmin = false) => ({ userId, isSpaceAdmin });
  assert.equal(canSeeRestrictedDocuments(viewer("u1"), row), true);
  assert.equal(canSeeRestrictedDocuments(viewer("u2"), row), true);
  assert.equal(canSeeRestrictedDocuments(viewer("u3"), row), true);
  assert.equal(canSeeRestrictedDocuments(viewer("u9", true), row), true);
  assert.equal(canSeeRestrictedDocuments(viewer("u9"), row), false);
  assert.equal(canSeeRestrictedDocuments(viewer("u9"), { ...row, customerOwnerId: null }), false);
});

test("người tham gia: đọc từ DB, bỏ trùng, lấy id nhân viên", () => {
  const list = parseStoredParticipants([
    { kind: "user", id: "u1", name: "An" },
    { kind: "contact", id: "c1", name: "Chị Lan" },
    { kind: "text", name: "  Anh   Bình " },
    { kind: "user", name: "thiếu id" },
    { kind: "text", name: "" },
    { kind: "robot", id: "x" },
  ]);
  assert.deepEqual(list, [
    { kind: "user", id: "u1", name: "An" },
    { kind: "contact", id: "c1", name: "Chị Lan" },
    { kind: "text", name: "Anh Bình" },
  ]);
  assert.deepEqual(participantUserIds(list), ["u1"]);
  const dup = dedupeParticipants([...list, { kind: "user", id: "u1", name: "An" }, { kind: "text", name: "anh bình" }]);
  assert.equal(dup.length, 3);
  const many = Array.from({ length: PARTICIPANTS_MAX + 5 }, (_, i) => ({ kind: "text" as const, name: `Người ${i}` }));
  assert.equal(dedupeParticipants(many).length, PARTICIPANTS_MAX);
});
