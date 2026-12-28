import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_TASK_TARGET, targetDraftProblem, type TaskTargetDraft } from "@/lib/tasks/task-area-model";
import {
  quickCreateBlockingField,
  quickCreateClientsInput,
  quickCreateProblems,
  shouldAutoSaveBrand,
  type QuickCreateSubmitCheck,
} from "./quick-create-submit-model";

const CLIENT: TaskTargetDraft = { ...EMPTY_TASK_TARGET, area: "CLIENTS", spaceId: "s1", customerId: "c1", brandId: "b1" };
const OK: QuickCreateSubmitCheck = {
  target: CLIENT,
  needsType: false,
  typeId: "",
  title: "Tạo thêm listing cho chị Diệp",
  privateBlocked: false,
  recurrenceBlocked: false,
  extraBlocked: false,
  waitingInvalid: false,
};

test("đủ thông tin → không ô nào sai; Dự án không bắt buộc (khách chưa có dự án vẫn tạo được)", () => {
  assert.deepEqual(quickCreateProblems(OK), []);
  assert.deepEqual(quickCreateProblems({ ...OK, target: { ...CLIENT, projectId: "" } }), []);
  assert.equal(quickCreateBlockingField([], ""), null);
});

test("OGS-354: chỉ chọn Khách, để trống Nhãn → không chặn; tên trống chỉ là dấu cách → báo ô Tên", () => {
  assert.deepEqual(quickCreateProblems({ ...OK, target: { ...CLIENT, brandId: "" } }), []);
  assert.deepEqual(quickCreateProblems({ ...OK, title: "   " }), ["title"]);
});

test("liệt kê đúng thứ tự trên màn để cuộn tới ô sai đầu tiên", () => {
  const all = quickCreateProblems({
    target: { ...CLIENT, brandId: "" },
    needsType: true,
    typeId: "",
    title: "",
    privateBlocked: true,
    recurrenceBlocked: true,
    extraBlocked: true,
    waitingInvalid: true,
  });
  assert.deepEqual(all, ["type", "title", "private", "recurrence", "extra", "waiting"]);
});

test("chưa chọn khách → chỉ báo ô Khách (ô Nhãn còn khoá); chưa chọn Không gian / Nơi lưu → báo đúng ô", () => {
  assert.deepEqual(quickCreateProblems({ ...OK, target: { ...CLIENT, customerId: "", brandId: "" } }), ["customer"]);
  assert.deepEqual(quickCreateProblems({ ...OK, target: EMPTY_TASK_TARGET }), ["area"]);
  assert.deepEqual(quickCreateProblems({ ...OK, target: { ...EMPTY_TASK_TARGET, area: "CLIENTS" } }), ["space"]);
  // Nội bộ không cần khách / nhãn.
  assert.deepEqual(quickCreateProblems({ ...OK, target: { ...EMPTY_TASK_TARGET, area: "INTERNAL", spaceId: "s2" } }), []);
});

test("ô sai đầu tiên khớp luật máy chủ (targetDraftProblem)", () => {
  const cases: TaskTargetDraft[] = [
    EMPTY_TASK_TARGET,
    { ...EMPTY_TASK_TARGET, area: "CLIENTS" },
    { ...CLIENT, customerId: "", brandId: "" },
    { ...CLIENT, brandId: "" },
    CLIENT,
    { ...EMPTY_TASK_TARGET, area: "INTERNAL", spaceId: "s2" },
  ];
  for (const target of cases) {
    const first = quickCreateProblems({ ...OK, target })[0] ?? null;
    assert.equal(first === null, targetDraftProblem(target) === null, JSON.stringify(target));
  }
});

test("ô Nhãn có chữ gõ dở chưa Lưu → không chặn (sẽ tự lưu); ô khác vẫn chặn", () => {
  assert.equal(quickCreateBlockingField(["brand"], "Shopee"), null);
  assert.equal(quickCreateBlockingField(["brand"], "   "), "brand");
  assert.equal(quickCreateBlockingField(["brand"], ""), "brand");
  assert.equal(quickCreateBlockingField(["brand", "title"], "Shopee"), "title");
  assert.equal(quickCreateBlockingField(["customer"], "Shopee"), "customer");
});

test("tự lưu nhãn chỉ khi ở Khách hàng, đã chọn khách và có chữ", () => {
  assert.equal(shouldAutoSaveBrand({ ...CLIENT, brandId: "" }, "Shopee"), true);
  // Đã có nhãn chọn trước nhưng đang mở ô thêm nhãn và gõ chữ → vẫn lưu nhãn mới (người dùng chỉ thấy ô đang gõ).
  assert.equal(shouldAutoSaveBrand(CLIENT, "Shopee"), true);
  assert.equal(shouldAutoSaveBrand({ ...CLIENT, brandId: "" }, " "), false);
  assert.equal(shouldAutoSaveBrand({ ...CLIENT, customerId: "", brandId: "" }, "Shopee"), false);
  assert.equal(shouldAutoSaveBrand({ ...EMPTY_TASK_TARGET, area: "INTERNAL", spaceId: "s2" }, "Shopee"), false);
});

test("OGS-354: việc Clients để trống Nhãn → không gửi brandId (không gửi chuỗi rỗng)", () => {
  const noBrand = { ...CLIENT, brandId: "" };
  assert.deepEqual(quickCreateClientsInput(noBrand, ""), { customerId: "c1", brandId: undefined, serviceId: undefined, projectId: undefined });
  assert.notEqual(quickCreateClientsInput(noBrand, "").brandId, "");
});

test("OGS-354: có Nhãn / Dịch vụ / Dự án → gửi đúng; nhãn vừa tự lưu thay nhãn trong ô", () => {
  const full = { ...CLIENT, serviceId: "sv1", projectId: "p1" };
  assert.deepEqual(quickCreateClientsInput(full, "b1"), { customerId: "c1", brandId: "b1", serviceId: "sv1", projectId: "p1" });
  assert.equal(quickCreateClientsInput({ ...CLIENT, brandId: "" }, "b-moi").brandId, "b-moi");
});

test("OGS-354: không phải Không gian Khách hàng → không gửi ô nào của khách", () => {
  assert.deepEqual(quickCreateClientsInput({ ...CLIENT, area: "INTERNAL" }, "b1"), {});
});
