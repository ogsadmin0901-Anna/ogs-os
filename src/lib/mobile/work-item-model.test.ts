import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commentHtmlFromText,
  descriptionHtmlFromText,
  doneBlockedMessage,
  htmlToText,
  MANAGER_OWNERSHIP_LOCKED,
  pickWorkItemPatch,
  toMobileComments,
  toMobileManager,
  type CommentRow,
} from "./work-item-model";

const c = (id: string, iso: string): CommentRow => ({
  id,
  content: "<p>x</p>",
  createdAt: new Date(iso),
  author: { id: "u", name: "Lan", avatarUrl: null },
});

test("pickWorkItemPatch giữ whitelist, từ chối key lạ và body rỗng", () => {
  assert.deepEqual(pickWorkItemPatch({ status: "DONE", title: "A" }), { status: "DONE", title: "A" });
  assert.throws(() => pickWorkItemPatch({ points: 3 }), /Trường không được sửa từ app: points/);
  assert.throws(() => pickWorkItemPatch({ stageId: "s1" }), /Trường không được sửa từ app: stageId/);
  assert.throws(() => pickWorkItemPatch({}), /Không có gì để cập nhật/);
});
test("commentHtmlFromText escape + đoạn + xuống dòng (Review Focus #3)", () => {
  assert.equal(commentHtmlFromText("a < b & c\ndòng 2"), "<p>a &lt; b &amp; c<br>dòng 2</p>");
  assert.equal(commentHtmlFromText("  \n "), "");
});
test("htmlToText bỏ thẻ, giữ xuống dòng, giải mã entity", () => {
  assert.equal(htmlToText("<p>Xin <b>chào</b></p><ul><li>một</li><li>hai</li></ul><p>a &amp; b</p>"), "Xin chào\nmột\nhai\na & b");
});
test("toMobileComments đảo về cũ → mới", () => {
  const rows = [c("2", "2026-11-20T02:00:00Z"), c("1", "2026-11-20T01:00:00Z")];
  assert.deepEqual(toMobileComments(rows).map((x) => x.id), ["1", "2"]);
});
test("doneBlockedMessage", () => {
  assert.equal(doneBlockedMessage([]), null);
  assert.equal(doneBlockedMessage(["Môi trường", "Phiên bản"]), "Cần điền: Môi trường, Phiên bản");
});

test("htmlToText tuyến tính với nhiều dấu < không có >", () => {
  const t0 = Date.now();
  htmlToText("<".repeat(100000));
  assert.ok(Date.now() - t0 < 200);
  assert.equal(htmlToText("<p>a <b>b</b></p>"), "a b");
});

test("pickWorkItemPatch: description là CHỮ THƯỜNG → HTML an toàn; rỗng / null → null; sai kiểu → 400", () => {
  assert.deepEqual(pickWorkItemPatch({ description: "<b>x</b>" }), { description: "<p>&lt;b&gt;x&lt;/b&gt;</p>" });
  assert.deepEqual(pickWorkItemPatch({ description: "   \n " }), { description: null });
  assert.deepEqual(pickWorkItemPatch({ description: null }), { description: null });
  assert.throws(() => pickWorkItemPatch({ description: 3 }), /Mô tả phải là chữ/);
});

test("pickWorkItemPatch: managerId (Người phụ trách) được sửa; ownerId (chủ deal) thì không", () => {
  assert.deepEqual(pickWorkItemPatch({ managerId: "u2" }), { managerId: "u2" });
  assert.deepEqual(pickWorkItemPatch({ managerId: null }), { managerId: null });
  assert.throws(() => pickWorkItemPatch({ ownerId: "u2" }), /Trường không được sửa từ app: ownerId/);
});

test("descriptionHtmlFromText: escape mọi thứ, đoạn cách dòng trống → <p>, xuống dòng → <br>", () => {
  assert.equal(descriptionHtmlFromText(""), "");
  assert.equal(descriptionHtmlFromText(" \n\n "), "");
  assert.equal(descriptionHtmlFromText("a < b & \"c\" 'd'"), "<p>a &lt; b &amp; &quot;c&quot; &#39;d&#39;</p>");
  assert.equal(descriptionHtmlFromText("dòng 1\ndòng 2\n\n\nđoạn 2"), "<p>dòng 1<br>dòng 2</p><p>đoạn 2</p>");
  assert.equal(descriptionHtmlFromText("a\r\nb"), "<p>a<br>b</p>");
  assert.equal(descriptionHtmlFromText("<script>alert(1)</script>"), "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
});

test("descriptionHtmlFromText: dòng bắt đầu '- ' hoặc '• ' → <ul><li>, trộn với chữ trong cùng đoạn", () => {
  assert.equal(descriptionHtmlFromText("- một\n- hai"), "<ul><li>một</li><li>hai</li></ul>");
  assert.equal(descriptionHtmlFromText("• một\n•   hai <x>"), "<ul><li>một</li><li>hai &lt;x&gt;</li></ul>");
  assert.equal(
    descriptionHtmlFromText("Cần làm:\n- a\n- b\nGhi chú\n\n- c"),
    "<p>Cần làm:</p><ul><li>a</li><li>b</li></ul><p>Ghi chú</p><ul><li>c</li></ul>",
  );
  // "-x" (không dấu cách) và "-" trơn không phải gạch đầu dòng; mục rỗng bị bỏ.
  assert.equal(descriptionHtmlFromText("-x\n- \n-"), "<p>-x<br>-</p>");
});

test("descriptionHtmlFromText chạy tuyến tính với đầu vào lớn", () => {
  const t0 = Date.now();
  descriptionHtmlFromText("- a\n".repeat(20000) + "\n\n".repeat(20000));
  assert.ok(Date.now() - t0 < 500);
});

const lan = { id: "u1", name: "Lan", avatarUrl: null };
const binh = { id: "u2", name: "Bình", avatarUrl: null };

test("toMobileManager: Epic / Deal không có ô Người phụ trách → null", () => {
  const base = { current: lan, canEdit: true, ownershipOk: true, options: [lan, binh] };
  assert.equal(toMobileManager({ ...base, typeName: "Epic" }), null);
  assert.equal(toMobileManager({ ...base, typeName: "deal" }), null);
  assert.notEqual(toMobileManager({ ...base, typeName: "Story" }), null);
  assert.notEqual(toMobileManager({ ...base, typeName: null }), null);
});

test("toMobileManager: quyền đổi = quyền sửa việc + (ngoài dây chuyền AI hoặc là người duyệt code)", () => {
  const base = { typeName: "Task", current: lan, options: [binh] };
  assert.deepEqual(toMobileManager({ ...base, canEdit: true, ownershipOk: true }), {
    person: lan,
    canChange: true,
    lockedReason: null,
    // Người đang phụ trách vẫn có trong danh sách (dù đã rời space) — như withCurrentPerson của Web.
    options: [binh, lan],
  });
  assert.deepEqual(toMobileManager({ ...base, canEdit: false, ownershipOk: true })?.canChange, false);
  const locked = toMobileManager({ ...base, canEdit: true, ownershipOk: false });
  assert.equal(locked?.canChange, false);
  assert.equal(locked?.lockedReason, MANAGER_OWNERSHIP_LOCKED);
  assert.deepEqual(toMobileManager({ ...base, current: null, canEdit: true, ownershipOk: true })?.options, [binh]);
});
