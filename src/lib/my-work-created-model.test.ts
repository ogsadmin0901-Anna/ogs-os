import { test } from "node:test";
import assert from "node:assert/strict";
import { createdForOthersWhere, isCreatedForOthers, myPlanPeopleWhere } from "./my-work-created-model";
import { entryTags } from "./my-work-space-model";

// OGS-235 — "Việc của tôi": việc mình tạo, chưa xong, đang giao người khác vẫn hiện (nhãn "Mình tạo").

test("AC4: phạm vi Của tôi thêm việc mình tạo chưa xong đang giao người khác; Team / Toàn công ty giữ nguyên", () => {
  const mine = { assigneeId: { in: ["sang"] } };
  assert.deepEqual(myPlanPeopleWhere("mine", "sang", mine), {
    OR: [
      mine,
      {
        reporterId: "sang",
        status: { notIn: ["DONE", "CANCELLED"] },
        AND: [{ assigneeId: { not: null } }, { assigneeId: { not: "sang" } }],
      },
    ],
  });
  assert.deepEqual(myPlanPeopleWhere("team", "sang", { assigneeId: { in: ["a", "b"] } }), { assigneeId: { in: ["a", "b"] } });
  assert.deepEqual(myPlanPeopleWhere("company", "sang", {}), {});
  assert.deepEqual(createdForOthersWhere("u").reporterId, "u");
});

test("AC4: nhãn Mình tạo chỉ khi mình tạo + Người làm là người khác, ở phạm vi Của tôi", () => {
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: "an.thien" }), true);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: "sang" }), false);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "sang", assigneeId: null }), false);
  assert.equal(isCreatedForOthers("mine", "sang", { reporterId: "an.thien", assigneeId: "sang" }), false);
  assert.equal(isCreatedForOthers("team", "sang", { reporterId: "sang", assigneeId: "an.thien" }), false);
});

test("AC4: dòng việc có nhãn Mình tạo, đứng sau Riêng tư, trước Quá hạn", () => {
  const tags = entryTags(
    { workspace: "business", customer: null, status: "TODO", priority: "LOW", isPrivate: true, createdByMe: true },
    { isAgent: false, overdue: true },
  );
  assert.deepEqual(tags.map((t) => t.kind), ["private", "created", "overdue"]);
  const plain = entryTags({ workspace: "business", customer: null, status: "TODO", priority: "LOW" }, { isAgent: false, overdue: false });
  assert.equal(plain.some((t) => t.kind === "created"), false);
});
