// node:test — chạy: node --import tsx --test src/lib/my-work-item/my-work-item-model.test.ts
// OGS-242: màn chi tiết việc gọn cho người làm — link mở việc, dòng ngữ cảnh, ngày dd/mm/yyyy, người duyệt hiện tại.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  approvalChain,
  contextTrail,
  currentReviewerOf,
  dmyOf,
  formatDmy,
  formatDmyTime,
  isWorkerDetailItem,
  maskDmyInput,
  myWorkItemHref,
  myWorkItemIdOfPath,
  needsApproval,
  parseDmy,
  parseHm,
  workItemOpenHref,
  workKindLabel,
  ymdOfDateOnly,
} from "./my-work-item-model";

const ID = "cm1abcdefghijklmnopqrstu";

test("AC1 / AC4: Task không giao Agent AI → màn gọn; Story / Bug / Epic / việc của Agent AI → trang việc trong không gian", () => {
  assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID, typeName: "Task" }), `/my-work/${ID}`);
  assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID, typeName: " task " }), `/my-work/${ID}`);
  for (const typeName of ["Story", "Bug", "Epic", "Deal", null]) {
    assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID, typeName }), `/spaces/s1/work-items/${ID}`, String(typeName));
  }
  assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID, typeName: "Task", assigneeIsAgent: true }), `/spaces/s1/work-items/${ID}`);
  // Chưa biết loại (việc cha của checklist) → màn gọn, màn gọn tự chuyển nếu không hợp.
  assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID }), `/my-work/${ID}`);
});

test("OGS-381 AC2: việc của space FIN (kể cả Task, chưa biết loại) → trang việc trong space (khung Báo cáo & Tài chính)", () => {
  for (const spaceKey of ["FIN", " fin "]) {
    assert.equal(workItemOpenHref({ spaceId: "f1", workItemId: ID, typeName: "Task", spaceKey }), `/spaces/f1/work-items/${ID}`, spaceKey);
    assert.equal(workItemOpenHref({ spaceId: "f1", workItemId: ID, spaceKey }), `/spaces/f1/work-items/${ID}`, spaceKey);
  }
  // Space khác / không biết mã → như cũ.
  for (const spaceKey of ["CRM", "OPS", "", null, undefined]) {
    assert.equal(workItemOpenHref({ spaceId: "s1", workItemId: ID, typeName: "Task", spaceKey }), `/my-work/${ID}`, String(spaceKey));
  }
});

test("màn gọn chỉ nhận Task của người (chưa giao ai cũng được)", () => {
  assert.equal(isWorkerDetailItem({ typeName: "Task", assigneeIsAgent: false }), true);
  assert.equal(isWorkerDetailItem({ typeName: "Task", assigneeIsAgent: true }), false);
  assert.equal(isWorkerDetailItem({ typeName: "Story", assigneeIsAgent: false }), false);
  assert.equal(isWorkerDetailItem({ typeName: null, assigneeIsAgent: false }), false);
});

test("đường dẫn màn gọn ↔ id việc", () => {
  assert.equal(myWorkItemHref(ID), `/my-work/${ID}`);
  assert.equal(myWorkItemIdOfPath(`/my-work/${ID}`), ID);
  assert.equal(myWorkItemIdOfPath(`/my-work/${ID}?x=1`), ID);
  assert.equal(myWorkItemIdOfPath("/my-work/"), null);
  assert.equal(myWorkItemIdOfPath("/my-work/a%2Fb"), null);
  assert.equal(myWorkItemIdOfPath(`/spaces/s1/work-items/${ID}`), null);
  assert.equal(myWorkItemIdOfPath(null), null);
});

test("AC2: dòng ngữ cảnh Khách → Nhãn → loại việc; thiếu khách / Nhãn → Dự án; thiếu Dự án → không gian", () => {
  assert.deepEqual(contextTrail({ customer: "Adiva", brand: "Adiva Deposit", project: "PRJ-1", space: "People", kind: "Báo giá" }), ["Adiva", "Adiva Deposit", "Báo giá"]);
  assert.deepEqual(contextTrail({ customer: null, brand: "Nhãn A", project: "PRJ-1", space: "People", kind: "Task" }), ["Nhãn A", "Task"]);
  assert.deepEqual(contextTrail({ customer: "", brand: " ", project: "PRJ-1", space: "People", kind: "Task" }), ["PRJ-1", "Task"]);
  assert.deepEqual(contextTrail({ customer: null, brand: null, project: null, space: "HR & FIN", kind: "Task" }), ["HR & FIN", "Task"]);
  assert.deepEqual(contextTrail({ customer: null, brand: null, project: null, space: null, kind: null }), []);
  assert.equal(workKindLabel({ service: "Livestream", taskGroup: "Nhóm", typeName: "Task" }), "Livestream");
  assert.equal(workKindLabel({ service: null, taskGroup: "Nhóm", typeName: "Task" }), "Nhóm");
  assert.equal(workKindLabel({ typeName: "Task" }), "Task");
  assert.equal(workKindLabel({}), null);
});

test("ngày dd/mm/yyyy: hiện, nhập, tự chèn dấu /", () => {
  assert.equal(dmyOf("2026-12-24"), "24/12/2026");
  assert.equal(dmyOf(""), "");
  assert.equal(dmyOf("24/12/2026"), "");
  assert.equal(parseDmy("24/12/2026"), "2026-12-24");
  assert.equal(parseDmy("4/1/2027"), "2027-01-04");
  assert.equal(parseDmy("04-01-2027"), "2027-01-04");
  assert.equal(parseDmy("24122026"), "2026-12-24");
  assert.equal(parseDmy(""), "");
  assert.equal(parseDmy("31/02/2026"), null);
  assert.equal(parseDmy("12/24/2026"), null); // kiểu mm/dd không nhận
  assert.equal(parseDmy("2026-12-24"), null);
  assert.equal(parseDmy("29/02/2028"), "2028-02-29");
  assert.equal(maskDmyInput("2"), "2");
  assert.equal(maskDmyInput("2412"), "24/12");
  assert.equal(maskDmyInput("24122026"), "24/12/2026");
  assert.equal(maskDmyInput("241220269"), "24/12/2026");
  assert.equal(maskDmyInput("4/1/2027"), "4/1/2027");
});

test("giờ HH:mm", () => {
  assert.equal(parseHm("9:05"), "09:05");
  assert.equal(parseHm("14:30"), "14:30");
  assert.equal(parseHm("14h30"), "14:30");
  assert.equal(parseHm(""), "");
  assert.equal(parseHm("25:00"), null);
  assert.equal(parseHm("9:5"), null);
});

test("định dạng ngày giờ theo giờ Việt Nam", () => {
  assert.equal(formatDmyTime("2026-12-24T07:03:00Z"), "24/12/2026 14:03");
  assert.equal(formatDmyTime("2026-12-24T18:30:00Z"), "25/12/2026 01:30");
  assert.equal(formatDmy("2026-12-24T18:30:00Z"), "25/12/2026");
  assert.equal(formatDmy(null), "");
  assert.equal(ymdOfDateOnly(new Date("2026-12-24T00:00:00Z")), "2026-12-24");
  assert.equal(ymdOfDateOnly("2026-12-24"), "2026-12-24");
  assert.equal(ymdOfDateOnly(null), "");
});

test("người duyệt hiện tại + khối Duyệt (mục 9: việc không cần duyệt → '—', không có khối)", () => {
  const reviewer = { id: "u1", name: "Lan" };
  assert.deepEqual(currentReviewerOf({ status: "IN_PROGRESS", pendingLevel: null, reviewer, hrFin: false }), { kind: "person", id: "u1", name: "Lan" });
  assert.deepEqual(currentReviewerOf({ status: "IN_REVIEW", pendingLevel: 1, reviewer, hrFin: false }), { kind: "person", id: "u1", name: "Lan" });
  assert.deepEqual(currentReviewerOf({ status: "IN_REVIEW", pendingLevel: 2, reviewer, hrFin: false }), { kind: "ceo" });
  assert.deepEqual(currentReviewerOf({ status: "TODO", pendingLevel: null, reviewer: null, hrFin: true }), { kind: "ceo" });
  assert.equal(currentReviewerOf({ status: "TODO", pendingLevel: null, reviewer: null, hrFin: false }), null);
  assert.equal(needsApproval({ reviewFlow: false, status: "TODO" }), false);
  assert.equal(needsApproval({ reviewFlow: true, status: "TODO" }), true);
  assert.equal(needsApproval({ reviewFlow: false, status: "IN_REVIEW" }), true);
  assert.deepEqual(approvalChain({ status: "TODO", hrFin: false }), ["waiting", "waiting", "waiting"]);
  assert.deepEqual(approvalChain({ status: "TODO", hrFin: true }), ["skipped", "waiting", "waiting"]);
  assert.deepEqual(approvalChain({ status: "DONE", hrFin: false }), ["done", "done", "done"]);
});
