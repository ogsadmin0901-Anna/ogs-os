import { test } from "node:test";
import assert from "node:assert/strict";
import {
  GENERAL_AREA,
  firstStudioError,
  hasStudioAdvanced,
  initialStudioDraft,
  initialStudioStatus,
  isStudioDirty,
  newTaskStudioKey,
  pruneStudioPeople,
  studioHasCustomerContext,
  studioServerErrorField,
  studioContextOfPlanKey,
  studioContextOfPath,
  TASK_STUDIO_MSG,
  studioAreaChips,
  studioErrors,
  studioPayload,
  studioQuickDay,
  withStudioArea,
  withStudioCustomer,
  withStudioPic,
  withStudioPrivate,
  withStudioRecipients,
  withStudioStartDate,
  withStudioAssignMode,
  withStudioTeam,
  withoutStudioRecipient,
  studioSubmission,
  studioTaskCount,
  BULK_ASSIGN_READY,
  type StudioAreaChoice,
  type TaskStudioDraft,
} from "./task-studio-model";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TASK_AREA_MSG, targetProblem, withoutClientsOnlyTargets } from "./task-area-model";
import { PRIVATE_ASSIGNEE_MSG } from "@/lib/private-work-model";

const ME = "me";
const AREAS: StudioAreaChoice[] = [
  { area: "CLIENTS", spaces: [{ id: "crm" }] },
  { area: "FINANCE", spaces: [{ id: "fin" }] },
  { area: "PEOPLE", spaces: [{ id: "pep" }] },
  { area: "INTERNAL", spaces: [{ id: "ogs" }] },
];

function clientDraft(): TaskStudioDraft {
  return initialStudioDraft(AREAS, { source: "clientStudio", area: "CLIENTS", spaceId: "crm", customerId: "c1", brandId: "b1", projectId: "p1", serviceId: "s1" }, ME);
}

test("chip Không gian: theo thứ tự mockup, General chỉ khi cờ bật", () => {
  const raw = [{ area: "INTERNAL" }, { area: GENERAL_AREA }, { area: "CLIENTS" }, { area: "FINANCE" }];
  assert.deepEqual(studioAreaChips(raw, false).map((a) => a.area), ["CLIENTS", "FINANCE", "INTERNAL"]);
  assert.deepEqual(studioAreaChips(raw, true).map((a) => a.area), ["CLIENTS", "FINANCE", "INTERNAL", GENERAL_AREA]);
});

test("AC4: mở không tự điền gì → PIC = tôi, P2, To-do, Riêng tư tắt, Việc chung", () => {
  const d = initialStudioDraft(AREAS, { source: "myWork" }, ME);
  assert.equal(d.area, "CLIENTS");
  assert.equal(d.spaceId, "crm");
  assert.equal(d.picId, ME);
  assert.deepEqual(d.recipientIds, [ME]);
  assert.equal(d.priority, "P2");
  assert.equal(d.status, "TODO");
  assert.equal(d.isPrivate, false);
  assert.equal(d.assignMode, "single");
  assert.equal(d.startDate, "");
  assert.equal(d.approvalFlow, "os");
  assert.equal(d.repeat, "none");
});

test("AC4: Lịch → Ngày làm = ngày đang chọn; Kanban → trạng thái cột nếu hợp lệ", () => {
  assert.equal(initialStudioDraft(AREAS, { source: "calendar", startDate: "2026-12-30" }, ME).startDate, "2026-12-30");
  assert.equal(initialStudioDraft(AREAS, { source: "kanban", status: "IN_PROGRESS" }, ME).status, "IN_PROGRESS");
  assert.equal(initialStudioStatus("IN_REVIEW"), "TODO");
  assert.equal(initialStudioStatus("DONE"), "TODO");
  assert.equal(initialStudioStatus("BLOCKED"), "TODO");
  assert.equal(initialStudioStatus(null), "TODO");
});

test("AC4: Project / Client Studio → điền Client / Brand / Project / Dịch vụ", () => {
  const d = clientDraft();
  assert.deepEqual([d.area, d.spaceId, d.customerId, d.brandId, d.projectId, d.serviceId], ["CLIENTS", "crm", "c1", "b1", "p1", "s1"]);
});

test("tự điền: Không gian nơi mở không được phép → chip đầu tiên; v3: vẫn giữ khách / nhãn của ngữ cảnh, bỏ Dự án / Dịch vụ", () => {
  const d = initialStudioDraft(AREAS.slice(1), { source: "clientStudio", area: "CLIENTS", customerId: "c1", brandId: "b1", projectId: "p1", serviceId: "s1" }, ME);
  assert.equal(d.area, "FINANCE");
  assert.deepEqual([d.customerId, d.brandId, d.projectId, d.serviceId], ["c1", "b1", "", ""]);
  // Không có ngữ cảnh khách → không có khách.
  const plain = initialStudioDraft(AREAS.slice(1), { source: "finance" }, ME);
  assert.deepEqual([plain.customerId, plain.brandId], ["", ""]);
});

test("tự điền: dự án nội bộ (trang Project ở OS) giữ Project, không có khách", () => {
  const d = initialStudioDraft(AREAS, { source: "project", area: "INTERNAL", spaceId: "ogs", projectId: "p9" }, ME);
  assert.equal(d.area, "INTERNAL");
  assert.equal(d.projectId, "p9");
  assert.equal(d.customerId, "");
});

test("tự điền: PIC gợi ý (cảnh báo CEO) thay cho tôi", () => {
  const d = initialStudioDraft(AREAS, { source: "ceoAlert", assigneeId: "u2", title: "Gọi khách" }, ME);
  assert.equal(d.picId, "u2");
  assert.deepEqual(d.recipientIds, ["u2"]);
  assert.equal(d.title, "Gọi khách");
});

test("AC2 (v3): không có ngữ cảnh khách — đổi sang Tài chính / Others → xoá Client, Brand, Project, Dịch vụ; ô khác giữ", () => {
  const d = { ...clientDraft(), title: "Việc A", startDate: "2026-12-30" };
  const fin = withStudioArea(d, "FINANCE", AREAS, { keepCustomer: false });
  assert.deepEqual([fin.customerId, fin.brandId, fin.projectId, fin.serviceId], ["", "", "", ""]);
  assert.equal(fin.spaceId, "fin");
  assert.equal(fin.title, "Việc A");
  assert.equal(fin.startDate, "2026-12-30");
  const others = withStudioArea(d, GENERAL_AREA, [...AREAS, { area: GENERAL_AREA, spaces: [{ id: "oth" }] }]);
  assert.deepEqual([others.customerId, others.brandId, others.projectId, others.serviceId], ["", "", "", ""]);
  // Gửi đi không có khách.
  const payload = studioPayload(fin, { idempotencyKey: "task:k" });
  assert.equal(payload.customerId, undefined);
  assert.equal(payload.brandId, undefined);
});

test("AC2 / AC11 (v3): có ngữ cảnh khách (Client Studio · Nexhub) — sang Tài chính giữ Client + Brand, xoá Project + Dịch vụ", () => {
  const ctx = { source: "clientStudio" as const, area: "CLIENTS" as const, spaceId: "crm", customerId: "c1", brandId: "b1", projectId: "p1", serviceId: "s1" };
  assert.equal(studioHasCustomerContext(ctx), true);
  assert.equal(studioHasCustomerContext({ customerId: null }), false);
  const d = { ...initialStudioDraft(AREAS, ctx, ME), title: "Thu hồi công nợ" };
  const fin = withStudioArea(d, "FINANCE", AREAS, { keepCustomer: true, spaceId: ctx.spaceId });
  assert.deepEqual([fin.area, fin.spaceId, fin.customerId, fin.brandId, fin.projectId, fin.serviceId], ["FINANCE", "fin", "c1", "b1", "", ""]);
  // Client / Brand tuỳ chọn ngoài Khách hàng: không bắt lỗi.
  assert.equal(studioErrors({ ...fin, brandId: "" }, { viewerId: ME, hasSpace: true }).brand, undefined);
  // Gửi đi: Khách + Nhãn, không Dự án / Dịch vụ.
  const payload = studioPayload({ ...fin, projectId: "p1", serviceId: "s1" }, { idempotencyKey: "task:k" });
  assert.deepEqual([payload.area, payload.customerId, payload.brandId, payload.projectId, payload.serviceId], ["FINANCE", "c1", "b1", undefined, undefined]);
  // Bỏ gắn khách → Brand cũng trống, không gửi khách.
  const unlinked = withStudioCustomer(fin, "");
  assert.deepEqual([unlinked.customerId, unlinked.brandId], ["", ""]);
  const p2 = studioPayload(unlinked, { idempotencyKey: "task:k" });
  assert.equal(p2.customerId, undefined);
  assert.equal(p2.brandId, undefined);
  // Về lại Khách hàng: dùng tiếp Client + Brand, nơi lưu = space Clients nơi mở; Brand lại bắt buộc.
  const back = withStudioArea(fin, "CLIENTS", AREAS, { keepCustomer: true, spaceId: ctx.spaceId });
  assert.deepEqual([back.spaceId, back.customerId, back.brandId], ["crm", "c1", "b1"]);
  assert.equal(studioErrors({ ...back, brandId: "" }, { viewerId: ME, hasSpace: true }).brand, "brandRequired");
  // OS / Nhân sự cũng giữ.
  for (const area of ["INTERNAL", "PEOPLE"] as const) {
    const x = withStudioArea(d, area, AREAS, { keepCustomer: true });
    assert.deepEqual([x.customerId, x.brandId, x.projectId, x.serviceId], ["c1", "b1", "", ""]);
  }
});

test("AC11 (v3): Client Studio · Nexhub → tạo \"Thu hồi công nợ\" ở Tài chính → gửi + máy chủ giữ khách, ghi crm_customer_work_item", () => {
  const ctx = { source: "clientStudio" as const, area: "CLIENTS" as const, spaceId: "crm", customerId: "nexhub" };
  const d = { ...withStudioArea(initialStudioDraft(AREAS, ctx, ME), "FINANCE", AREAS, { keepCustomer: true, spaceId: ctx.spaceId }), title: "Thu hồi công nợ" };
  assert.deepEqual(studioErrors(d, { viewerId: ME, hasSpace: true }), {});
  const payload = studioPayload(d, { idempotencyKey: "task:k" });
  assert.equal(payload.area, "FINANCE");
  assert.equal(payload.spaceId, "fin");
  assert.equal(payload.customerId, "nexhub");
  // Máy chủ: bước lọc đầu vào giữ khách; luật Khách → Nhãn cho qua.
  const kept = withoutClientsOnlyTargets({ ...payload, area: payload.area as "FINANCE" });
  assert.equal(kept.customerId, "nexhub");
  assert.equal(targetProblem({ area: kept.area as "FINANCE", customerId: kept.customerId }), null);
  // Hàm tạo lõi: khách vào plan ở mọi Không gian (khách không xem được → "không tìm thấy khách"), writeTaskCore ghi bảng gắn khách.
  const core = readFileSync(join(__dirname, "create-task-core.ts"), "utf8");
  assert.match(core, /if \(customerId && !opts\.customer && !\(await findViewableCustomer\(session, customerId\)\)\) throw new ActionError\(TASK_AREA_MSG\.customerNotFound\)/);
  assert.match(core, /\n    customerId,\n/);
  assert.match(core, /if \(plan\.customerId\) \{\n\s+await tx\.crmCustomerWorkItem\.create\(\{ data: \{ customerId: plan\.customerId, workItemId: item\.id/);
  // Tab Công việc của khách đọc theo bảng gắn khách, không lọc space (chỉ theo quyền xem việc + khối việc của vai).
  const tree = readFileSync(join(__dirname, "../crm/clients-work-tree-server.ts"), "utf8");
  assert.match(tree, /crmCustomerLinks: \{ some: \{ customerId: \{ in: ids \} \} \}/);
});

test("AC2 máy chủ (v3): Không gian khác Khách hàng → bỏ Dịch vụ / Deal, giữ Khách / Nhãn", () => {
  const input = { area: "FINANCE" as const, title: "x", customerId: "c1", brandId: "b1", serviceId: "s1", dealId: "d1" };
  assert.deepEqual(withoutClientsOnlyTargets(input), { area: "FINANCE", title: "x", customerId: "c1", brandId: "b1" });
  const keep = { area: "CLIENTS" as const, title: "x", customerId: "c1", brandId: "b1", serviceId: "s1" };
  assert.deepEqual(withoutClientsOnlyTargets(keep), keep);
});

test("đổi Khách → xoá Nhãn, Dự án, Dịch vụ", () => {
  const d = withStudioCustomer(clientDraft(), "c2");
  assert.deepEqual([d.customerId, d.brandId, d.projectId, d.serviceId], ["c2", "", "", ""]);
});

test("AC3: Khách hàng thiếu Client / Brand → lỗi tại ô; có Client + Brand, không Project → hợp lệ", () => {
  const base = { ...clientDraft(), title: "Việc" };
  assert.equal(studioErrors({ ...base, customerId: "", brandId: "" }, { viewerId: ME, hasSpace: true }).customer, "customerRequired");
  assert.equal(studioErrors({ ...base, brandId: "" }, { viewerId: ME, hasSpace: true }).brand, "brandRequired");
  assert.deepEqual(studioErrors({ ...base, projectId: "", serviceId: "" }, { viewerId: ME, hasSpace: true }), {});
});

test("lỗi: tên, nơi lưu, người nhận, PIC, giờ hạn, link, người duyệt, nhắc lúc", () => {
  const d = initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME);
  const e = studioErrors(
    { ...d, recipientIds: [], picId: "", deadlineTime: "09:00", inputLink: "abc", approvalFlow: "managerCeo", remindAt: "x" },
    { viewerId: ME, hasSpace: false },
  );
  assert.equal(e.title, "titleRequired");
  assert.equal(e.area, "noSpace");
  assert.equal(e.recipients, "recipientsRequired");
  assert.equal(e.pic, "picRequired");
  assert.equal(e.deadlineTime, "deadlineTimeNeedsDate");
  assert.equal(e.inputLink, "linkInvalid");
  assert.equal(e.reviewer, "reviewerRequired");
  assert.equal(e.remindAt, "remindAtInvalid");
  assert.equal(firstStudioError(e), "title");
  assert.equal(studioErrors({ ...d, title: "x", approvalFlow: "managerCeo", reviewerId: ME }, { viewerId: ME, hasSpace: true }).reviewer, "reviewerIsPic");
});

test("AC5: dời Ngày làm (kể cả Hôm nay / Mai) → Deadline gốc giữ nguyên", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "myWork" }, ME), deadline: "2027-01-05", deadlineTime: "17:00" };
  const now = new Date("2026-12-29T03:00:00Z");
  const today = withStudioStartDate(d, studioQuickDay("today", now));
  const tomorrow = withStudioStartDate(today, studioQuickDay("tomorrow", now));
  assert.equal(today.startDate, "2026-12-29");
  assert.equal(tomorrow.startDate, "2026-12-30");
  assert.equal(tomorrow.deadline, "2027-01-05");
  assert.equal(tomorrow.deadlineTime, "17:00");
});

test("AC6: bật Riêng tư → chỉ còn người tạo, bỏ phối hợp, về Việc chung; tắt → mở lại", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "myWork" }, ME), recipientIds: [ME, "u2", "u3"], picId: "u2", collaboratorIds: ["u4"] };
  const on = withStudioPrivate(d, true, ME);
  assert.deepEqual(on.recipientIds, [ME]);
  assert.equal(on.picId, ME);
  assert.deepEqual(on.collaboratorIds, []);
  assert.equal(on.assignMode, "single");
  // Bộ chọn người khoá: đổi người nhận / PIC không có tác dụng.
  assert.equal(withStudioRecipients(on, [ME, "u2"]), on);
  assert.equal(withStudioPic(on, "u2"), on);
  const off = withStudioPrivate(on, false, ME);
  assert.equal(off.isPrivate, false);
  assert.deepEqual(withStudioRecipients(off, [ME, "u2"]).recipientIds, [ME, "u2"]);
  // Riêng tư mà PIC khác tôi → lỗi.
  assert.equal(studioErrors({ ...on, title: "x", picId: "u2", recipientIds: ["u2"] }, { viewerId: ME, hasSpace: true }).pic, "privateOnlyMe");
  const payload = studioPayload({ ...on, title: "x" }, { idempotencyKey: "task:k" });
  assert.equal(payload.isPrivate, true);
  assert.equal(payload.assigneeId, ME);
  assert.equal(payload.collaboratorIds, undefined);
});

test("người nhận / PIC: PIC luôn trong người nhận", () => {
  const d = initialStudioDraft(AREAS, { source: "myWork" }, ME);
  const r = withStudioRecipients(d, [ME, "u2"]);
  assert.equal(r.picId, ME);
  const dropMe = withStudioRecipients(r, ["u2"]);
  assert.equal(dropMe.picId, "u2");
  const pic = withStudioPic(d, "u3");
  assert.deepEqual(pic.recipientIds, [ME, "u3"]);
  assert.equal(pic.picId, "u3");
});

test("đổi nơi lưu: bỏ người không còn trong danh sách", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "myWork" }, ME), recipientIds: ["u2", "u3"], picId: "u2", reviewerId: "u2", collaboratorIds: ["u3"] };
  const p = pruneStudioPeople(d, new Set([ME, "u3"]), ME);
  assert.deepEqual(p.recipientIds, ["u3"]);
  assert.equal(p.picId, "u3");
  assert.equal(p.reviewerId, "");
  const empty = pruneStudioPeople(d, new Set([ME]), ME);
  assert.deepEqual(empty.recipientIds, [ME]);
  assert.equal(empty.picId, ME);
  const same = pruneStudioPeople(empty, new Set([ME]), ME);
  assert.equal(same, empty);
});

test("dữ liệu gửi: Việc chung = 1 việc, PIC → assigneeId, người nhận còn lại → collaboratorIds; ưu tiên / hạn / link / duyệt / nhắc", () => {
  const d: TaskStudioDraft = {
    ...clientDraft(),
    title: "  Review proposal  ",
    recipientIds: [ME, "u2"],
    picId: ME,
    collaboratorIds: ["u3", "u2"],
    priority: "P1",
    startDate: "2026-12-31",
    deadline: "2027-01-04",
    deadlineTime: "17:30",
    inputLink: " https://a.vn/x ",
    resultLink: "https://b.vn",
    approvalFlow: "managerCeo",
    reviewerId: "u9",
    repeat: "weekly",
    remindBefore: "30m",
    waiting: { userId: null, name: "Khách", what: "Duyệt", followUpDate: "2027-01-02" },
  };
  const p = studioPayload(d, { idempotencyKey: "task:k1", sourceOfGrowth: "Livestream" });
  assert.equal(p.title, "Review proposal");
  assert.equal(p.assigneeId, ME);
  assert.deepEqual(p.collaboratorIds, ["u2", "u3"]);
  assert.equal(p.priority, "HIGH");
  assert.equal(p.status, "TODO");
  assert.equal(p.startDate, "2026-12-31");
  assert.equal(p.deadline, "2027-01-04");
  assert.equal(p.deadlineAt, "2027-01-04T17:30:00+07:00");
  assert.deepEqual(p.inputLinks, ["https://a.vn/x"]);
  assert.deepEqual(p.resultLinks, ["https://b.vn"]);
  assert.equal(p.reviewerId, "u9");
  // 31/12/2026 là thứ Năm → 4.
  assert.deepEqual(p.recurrence, { kind: "weekly", weekdays: [4] });
  assert.equal(p.remindBefore, "30m");
  assert.deepEqual(p.remindUserIds, [ME]);
  assert.deepEqual(p.waiting, { userId: null, name: "Khách", what: "Duyệt", followUpDate: "2027-01-02" });
  assert.equal(p.sourceOfGrowth, "Livestream");
  assert.equal(p.customerId, "c1");
  assert.equal(p.brandId, "b1");
  assert.equal(p.projectId, "p1");
  assert.equal(p.serviceId, "s1");
  assert.equal(p.idempotencyKey, "task:k1");
  // Theo quy tắc OS → không gửi Người duyệt; P2 / P3.
  const os = studioPayload({ ...d, approvalFlow: "os", priority: "P3", remindBefore: "none", repeat: "none" }, { idempotencyKey: "k" });
  assert.equal(os.reviewerId, undefined);
  assert.equal(os.priority, "LOW");
  assert.equal(os.remindUserIds, undefined);
  assert.equal(os.recurrence, undefined);
  assert.equal(studioPayload({ ...d, priority: "P2" }, { idempotencyKey: "k" }).priority, "MEDIUM");
});

test("dữ liệu gửi: nhắc ai chọn riêng, nhắc lúc GMT+7, mô tả trống không gửi", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME), title: "x", remindUserId: "u5", remindAt: "2027-01-03T08:15", description: "<p></p>" };
  const p = studioPayload(d, { idempotencyKey: "k" });
  assert.deepEqual(p.remindUserIds, ["u5"]);
  assert.equal(p.remindAt, "2027-01-03T08:15:00+07:00");
  assert.equal(p.description, undefined);
  assert.equal(p.sourceOfGrowth, undefined);
});

test("bản nháp đổi → dirty; khoá chống trùng có tiền tố task:", () => {
  const d = initialStudioDraft(AREAS, { source: "myWork" }, ME);
  assert.equal(isStudioDirty(d, d), false);
  assert.equal(isStudioDirty({ ...d, title: "a" }, d), true);
  assert.equal(newTaskStudioKey(() => "abc"), "task:abc");
  assert.match(newTaskStudioKey(), /^task:[A-Za-z0-9\-_:.]{1,95}$/);
});

test("lỗi máy chủ → đúng ô (Client, Brand, Không gian, PIC); câu khác → vùng lỗi chung", () => {
  assert.equal(studioServerErrorField(TASK_AREA_MSG.customerRequired), "customer");
  assert.equal(studioServerErrorField(TASK_AREA_MSG.brandRequired), "brand");
  assert.equal(studioServerErrorField(TASK_AREA_MSG.brandNotOfCustomer), "brand");
  assert.equal(studioServerErrorField(TASK_AREA_MSG.areaDenied), "area");
  assert.equal(studioServerErrorField(PRIVATE_ASSIGNEE_MSG), "pic");
  assert.equal(studioServerErrorField(TASK_STUDIO_MSG.privateOnlyMe), "pic");
  assert.equal(studioServerErrorField("Lỗi lạ"), null);
});

test("tự điền: dự án ở space khác OGS OS → không giữ Project (tránh lỗi lệch space)", () => {
  const d = initialStudioDraft(AREAS, { source: "project", area: "INTERNAL", spaceId: "scrum-khac", projectId: "p9" }, ME);
  assert.equal(d.area, "INTERNAL");
  assert.equal(d.spaceId, "ogs");
  assert.equal(d.projectId, "");
});

test("My Work: ô lọc Không gian → Không gian tự điền; chưa lọc → OS", () => {
  assert.deepEqual(studioContextOfPlanKey(null), { area: "INTERNAL" });
  assert.deepEqual(studioContextOfPlanKey("client:abc"), { area: "CLIENTS", customerId: "abc" });
  assert.deepEqual(studioContextOfPlanKey("client"), { area: "CLIENTS" });
  assert.deepEqual(studioContextOfPlanKey("finance_legal"), { area: "FINANCE" });
  assert.deepEqual(studioContextOfPlanKey("people"), { area: "PEOPLE" });
  assert.deepEqual(studioContextOfPlanKey("business"), { area: "INTERNAL" });
  // OGS-355: lọc General → chip General.
  assert.deepEqual(studioContextOfPlanKey("general"), { area: "GENERAL" });
});

test("+ Tạo nhanh: trang đang mở → nơi mở + Không gian / nơi lưu tự điền", () => {
  assert.deepEqual(studioContextOfPath("/finance/cashflow"), { source: "finance", area: "FINANCE" });
  assert.deepEqual(studioContextOfPath("/hr"), { source: "people", area: "PEOPLE" });
  assert.deepEqual(studioContextOfPath("/"), { source: "dashboard" });
  assert.deepEqual(studioContextOfPath("/ceo?tab=radar"), { source: "dashboard" });
  assert.deepEqual(studioContextOfPath("/my-work"), { source: "myWork" });
  assert.deepEqual(studioContextOfPath("/spaces/s1/customers"), { source: "clientStudio", spaceId: "s1" });
  assert.deepEqual(studioContextOfPath("/spaces/s1/projects/p1"), { source: "project", spaceId: "s1" });
  assert.deepEqual(studioContextOfPath("/spaces/s1/board"), { source: "kanban", spaceId: "s1" });
  assert.deepEqual(studioContextOfPath("/spaces/s1"), { source: "os", spaceId: "s1" });
  assert.deepEqual(studioContextOfPath("/chat"), { source: "quickCreate" });
});

// ---------- Rework sau review lượt 1 ----------

test("Kanban: mở từ cột Đang làm của space dự án → nơi lưu = space đó, trạng thái = cột", () => {
  // Máy chủ đã thay nơi lưu của OS bằng space của trang (getTaskCreateSetup pageSpaceId).
  const areas: StudioAreaChoice[] = [
    { area: "CLIENTS", spaces: [{ id: "crm" }] },
    { area: "INTERNAL", spaces: [{ id: "prj-space" }] },
  ];
  const d = initialStudioDraft(areas, { source: "kanban", spaceId: "prj-space", status: "IN_PROGRESS" }, ME);
  assert.equal(d.area, "INTERNAL");
  assert.equal(d.spaceId, "prj-space");
  assert.equal(d.status, "IN_PROGRESS");
  assert.equal(studioPayload(d, { idempotencyKey: "task:k" }).status, "IN_PROGRESS");
});

test("nơi mở: sprint / Epic cha chỉ gửi khi còn lưu đúng space; nhóm dự án chỉ khi Project vẫn là dự án nơi mở", () => {
  const ctx = { source: "kanban" as const, spaceId: "ogs", sprintId: "sp1", parentId: "ep1" };
  const d = { ...initialStudioDraft(AREAS, ctx, ME), title: "Việc" };
  assert.equal(d.area, "INTERNAL");
  const p = studioPayload(d, { idempotencyKey: "task:k", context: ctx });
  assert.equal(p.sprintId, "sp1");
  assert.equal(p.parentId, "ep1");
  // Đổi Không gian → nơi lưu khác → bỏ sprint / Epic cha.
  const moved = studioPayload(withStudioArea(d, "FINANCE", AREAS), { idempotencyKey: "task:k", context: ctx });
  assert.equal(moved.sprintId, undefined);
  assert.equal(moved.parentId, undefined);

  const pctx = { source: "project" as const, area: "CLIENTS" as const, spaceId: "crm", customerId: "c1", brandId: "b1", projectId: "p1", epicId: "g1" };
  const pd = { ...initialStudioDraft(AREAS, pctx, ME), title: "Việc" };
  assert.equal(studioPayload(pd, { idempotencyKey: "task:k", context: pctx }).epicId, "g1");
  assert.equal(studioPayload({ ...pd, projectId: "" }, { idempotencyKey: "task:k", context: pctx }).epicId, undefined);
});

test("Tạo nhanh: không gửi 3 khối thu gọn dù đã nhập; Đầy đủ thì gửi", () => {
  const d: TaskStudioDraft = {
    ...clientDraft(),
    title: "Việc",
    recipientIds: [ME, "u2"],
    collaboratorIds: ["u3"],
    approvalFlow: "managerCeo",
    reviewerId: "u4",
    resultLink: "https://kq",
    repeat: "daily",
    remindBefore: "1d",
    waiting: { userId: null, name: "Khách", what: "", followUpDate: "" },
  };
  assert.equal(hasStudioAdvanced(d), true);
  const quick = studioPayload(d, { idempotencyKey: "task:k", mode: "quick" });
  assert.deepEqual(quick.collaboratorIds, ["u2"]);
  assert.equal(quick.reviewerId, undefined);
  assert.equal(quick.resultLinks, undefined);
  assert.equal(quick.recurrence, undefined);
  assert.equal(quick.remindBefore, undefined);
  assert.equal(quick.waiting, undefined);
  const full = studioPayload(d, { idempotencyKey: "task:k", mode: "full" });
  assert.deepEqual(full.collaboratorIds, ["u2", "u3"]);
  assert.equal(full.reviewerId, "u4");
  assert.deepEqual(full.recurrence, { kind: "daily" });
  // Lỗi ở khối ẩn không chặn Tạo nhanh.
  const bad = { ...d, reviewerId: "" };
  assert.equal(studioErrors(bad, { viewerId: ME, hasSpace: true, mode: "quick" }).reviewer, undefined);
  assert.equal(studioErrors(bad, { viewerId: ME, hasSpace: true, mode: "full" }).reviewer, "reviewerRequired");
  assert.equal(hasStudioAdvanced(clientDraft()), false);
});

test("Riêng tư: bỏ Người duyệt + Nhắc ai về PIC; dữ liệu gửi không có người khác", () => {
  const d: TaskStudioDraft = { ...clientDraft(), title: "Việc", approvalFlow: "managerCeo", reviewerId: "u4", remindUserId: "u5", remindBefore: "1d" };
  const p = withStudioPrivate(d, true, ME);
  assert.equal(p.approvalFlow, "os");
  assert.equal(p.reviewerId, "");
  assert.equal(p.remindUserId, "");
  const payload = studioPayload(p, { idempotencyKey: "task:k", mode: "full" });
  assert.equal(payload.reviewerId, undefined);
  assert.deepEqual(payload.remindUserIds, [ME]);
  // Gửi thẳng bản nháp sai (Riêng tư + Manager → CEO) → báo ở ô Người duyệt.
  assert.equal(studioErrors({ ...p, approvalFlow: "managerCeo", reviewerId: "u4" }, { viewerId: ME, hasSpace: true, mode: "full" }).reviewer, "privateNoReviewer");
  assert.equal(studioServerErrorField(TASK_STUDIO_MSG.privateNoReviewer), "reviewer");
});

// ---------- OGS-370: Việc chung / Giao đồng loạt ----------

test("OGS-370 AC2: Việc chung — bỏ PIC khi còn nhiều người nhận → PIC trống, báo lỗi ngay ô PIC, không gửi", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME), title: "x" };
  const three = withStudioRecipients(d, [ME, "a", "b"]);
  assert.equal(three.picId, ME);
  const noPic = withoutStudioRecipient(three, ME);
  assert.deepEqual(noPic.recipientIds, ["a", "b"]);
  assert.equal(noPic.picId, "");
  assert.equal(studioErrors(noPic, { viewerId: ME, hasSpace: true }).pic, "picRequired");
  // Còn đúng 1 người → người đó là PIC.
  assert.equal(withoutStudioRecipient(noPic, "a").picId, "b");
});

test("OGS-370 AC1: Việc chung 3 người, PIC = A → 1 việc, PIC A, B + C phối hợp", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME), title: "x" };
  const picked = withStudioPic(withStudioRecipients(d, ["A", "B", "C"]), "A");
  const sub = studioSubmission(picked, { idempotencyKey: "task:k" });
  assert.equal(sub.kind, "single");
  assert.equal(sub.payload.assigneeId, "A");
  assert.deepEqual(sub.kind === "single" ? sub.payload.collaboratorIds : null, ["B", "C"]);
  assert.equal(studioTaskCount(picked), 1);
});

test("OGS-370 AC3: Giao đồng loạt 3 người → 'Sẽ tạo 3 task', gửi assigneeIds, không PIC / phối hợp chung, chép mọi ô", () => {
  assert.equal(BULK_ASSIGN_READY, true);
  const base: TaskStudioDraft = {
    ...clientDraft(),
    title: "Báo cáo tuần",
    recipientIds: ["A", "B", "C"],
    picId: "A",
    collaboratorIds: ["Z"],
    startDate: "2026-12-31",
    deadline: "2027-01-04",
    approvalFlow: "managerCeo",
    reviewerId: "R",
    remindBefore: "1d",
    remindUserId: "Z",
    status: "TODO",
  };
  const bulk = withStudioAssignMode(base, "bulk");
  assert.equal(bulk.assignMode, "bulk");
  assert.equal(studioTaskCount(bulk), 3);
  // Không có ô PIC → không bắt PIC.
  assert.equal(studioErrors({ ...bulk, picId: "" }, { viewerId: ME, hasSpace: true, mode: "full" }).pic, undefined);
  const sub = studioSubmission(bulk, { idempotencyKey: "task:k", sourceOfGrowth: "Livestream", mode: "full" });
  assert.equal(sub.kind, "bulk");
  if (sub.kind !== "bulk") return;
  const p = sub.payload as Record<string, unknown>;
  assert.deepEqual(sub.payload.assigneeIds, ["A", "B", "C"]);
  assert.equal(p.assigneeId, undefined);
  assert.equal(p.collaboratorIds, undefined);
  assert.equal(p.remindUserIds, undefined);
  assert.equal(sub.payload.title, "Báo cáo tuần");
  assert.equal(sub.payload.customerId, "c1");
  assert.equal(sub.payload.brandId, "b1");
  assert.equal(sub.payload.startDate, "2026-12-31");
  assert.equal(sub.payload.deadline, "2027-01-04");
  assert.equal(sub.payload.reviewerId, "R");
  assert.equal(sub.payload.remindBefore, "1d");
  assert.equal(sub.payload.status, "TODO");
  assert.equal(sub.payload.sourceOfGrowth, "Livestream");
  assert.equal(sub.payload.idempotencyKey, "task:k");
});

test("OGS-370 mục 9: Giao đồng loạt 1 người → 1 task như thường; quá 50 người → chặn tại ô Người nhận", () => {
  const d = { ...initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME), title: "x", assignMode: "bulk" as const };
  const one = studioSubmission({ ...d, recipientIds: ["A"], picId: "" }, { idempotencyKey: "task:k" });
  assert.equal(one.kind, "single");
  assert.equal(one.payload.assigneeId, "A");
  assert.equal(one.kind === "single" ? one.payload.collaboratorIds : "x", undefined);
  const many = Array.from({ length: 51 }, (_, i) => `u${i}`);
  assert.equal(studioErrors({ ...d, recipientIds: many }, { viewerId: ME, hasSpace: true }).recipients, "bulkTooMany");
  assert.equal(studioErrors({ ...d, recipientIds: many.slice(0, 50) }, { viewerId: ME, hasSpace: true }).recipients, undefined);
  // Việc chung không giới hạn 50 ở form (máy chủ giới hạn Người phối hợp riêng).
  assert.equal(studioErrors({ ...d, assignMode: "single", recipientIds: many, picId: "u0" }, { viewerId: ME, hasSpace: true }).recipients, undefined);
});

test("OGS-370: Giao đồng loạt — người duyệt không được là người nhận", () => {
  const d = { ...clientDraft(), title: "x", assignMode: "bulk" as const, recipientIds: ["A", "B"], approvalFlow: "managerCeo" as const, reviewerId: "B" };
  assert.equal(studioErrors(d, { viewerId: ME, hasSpace: true, mode: "full" }).reviewer, "reviewerIsRecipient");
  assert.equal(studioErrors({ ...d, reviewerId: "R" }, { viewerId: ME, hasSpace: true, mode: "full" }).reviewer, undefined);
});

test("OGS-370 AC8: Riêng tư không chọn nhiều người, không Giao đồng loạt", () => {
  const d = withStudioPrivate(withStudioAssignMode(clientDraft(), "bulk"), true, ME);
  assert.equal(d.assignMode, "single");
  assert.equal(withStudioAssignMode(d, "bulk"), d);
  assert.equal(withStudioRecipients(d, [ME, "A"]), d);
  assert.equal(studioTaskCount({ ...d, assignMode: "bulk", recipientIds: [ME, "A"] }), 1);
  assert.equal(studioSubmission({ ...d, assignMode: "bulk" }, { idempotencyKey: "task:k" }).kind, "single");
});

test("OGS-370: Chọn cả team — chỉ thêm người giao được, giữ người đã chọn, đếm đúng", () => {
  const d = withStudioRecipients({ ...initialStudioDraft(AREAS, { source: "os", area: "INTERNAL" }, ME), title: "x" }, [ME]);
  const team = withStudioTeam(d, ["A", "B", "X", ME], new Set([ME, "A", "B"]));
  assert.deepEqual(team.recipientIds, [ME, "A", "B"]);
  assert.equal(team.picId, ME);
  assert.equal(withStudioTeam(team, ["A"], new Set(["A"])), team);
});
