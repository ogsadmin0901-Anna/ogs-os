// node:test — chạy: node --import tsx --test src/lib/crm/customer-stage-model.test.ts (EXC-1953, EXC-2218, EXC-2237; OGS-16 bỏ Kanban)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CUSTOMER_STAGES,
  effectiveStageDateFieldId,
  effectiveStageId,
  fallbackStageAfterDelete,
  foldText,
  isDuplicateStageName,
  isStageDateField,
  reorderIds,
  stageAutoFillDate,
  STAGE_DATE_GROUP_CUSTOM,
  stageDateFieldOptions,
  showStageDateFieldHint,
} from "./customer-stage-model";
import { testTranslator } from "@/i18n/test-translator";

const stages = [
  { id: "s1", name: "Chưa tiếp cận" },
  { id: "s2", name: "Đã liên hệ" },
  { id: "s3", name: "Quan tâm" },
];

test("bộ stage mặc định: 7 stage đúng thứ tự spec", () => {
  assert.deepEqual([...DEFAULT_CUSTOMER_STAGES], ["Chưa tiếp cận", "Đã liên hệ", "Quan tâm", "Đang có deal", "Đã mua", "Chăm sóc", "Ngừng"]);
});

test("khách chưa có stage hoặc stage đã xoá → stage đầu tiên; đổi thứ tự thì theo stage đầu mới", () => {
  assert.equal(effectiveStageId(null, stages), "s1");
  assert.equal(effectiveStageId("da-xoa", stages), "s1");
  assert.equal(effectiveStageId("s3", stages), "s3");
  assert.equal(effectiveStageId(null, [stages[2], stages[0], stages[1]]), "s3");
  assert.equal(effectiveStageId(null, []), null);
});

test("sắp lại thứ tự stage bằng kéo tay nắm", () => {
  assert.deepEqual(reorderIds(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(reorderIds(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(reorderIds(["a", "b"], 0, 5), ["a", "b"]);
});

test("xoá stage: khách về stage đầu tiên còn lại; xoá stage đầu thì về stage kế tiếp; còn 1 stage → null", () => {
  assert.equal(fallbackStageAfterDelete(stages, "s2")?.id, "s1");
  assert.equal(fallbackStageAfterDelete(stages, "s1")?.id, "s2");
  assert.equal(fallbackStageAfterDelete([stages[0]], "s1"), null);
});

test("tên stage trùng không phân biệt hoa thường / dấu cách thừa; bỏ qua chính stage đang sửa", () => {
  assert.equal(isDuplicateStageName("  quan   TÂM ", stages), true);
  assert.equal(isDuplicateStageName("Quan tâm", stages, "s3"), false);
  assert.equal(isDuplicateStageName("Đã mua", stages), false);
});

test("lịch sử đổi thông tin hiện nhãn Giai đoạn khách hàng, giá trị là tên stage lúc đổi", async () => {
  const { changeFieldLabel, changeValueLabel } = await import("@/components/sales/customer/customer-change-format");
  const maps = { people: new Map<string, string>(), fields: new Map<string, string>() };
  const tc = testTranslator("components.sales.customer.customerChangeFormat");
  assert.equal(changeFieldLabel(tc, "customerStage", maps), "Giai đoạn khách hàng");
  assert.equal(changeValueLabel(tc, "customerStage", "Quan tâm", maps), "Quan tâm");
});

test("lịch sử / dòng thời gian: Nhóm khách, Dòng sản phẩm đã dùng hiện nhãn tiếng Việt, không lộ tên kỹ thuật", async () => {
  const { changeFieldLabel } = await import("@/components/sales/customer/customer-change-format");
  const maps = { people: new Map<string, string>(), fields: new Map<string, string>() };
  const tc = testTranslator("components.sales.customer.customerChangeFormat");
  assert.equal(changeFieldLabel(tc, "customerGroup", maps), "Nhóm khách");
  assert.equal(changeFieldLabel(tc, "productLines", maps), "Dòng sản phẩm đã dùng");
  assert.equal(changeFieldLabel(tc, "ownerId", maps), "PIC");
});

test("foldText: bỏ dấu, chữ thường, gộp khoảng trắng", () => {
  assert.equal(foldText("  Hà   Nội "), "ha noi");
  assert.equal(foldText("Đà Nẵng"), "da nang");
});

// ===== EXC-2218: tự điền ngày khi đổi khách sang stage =====

const SPACE = "sp1";
const NGAY_MUA = { id: "f-mua", spaceId: SPACE, entity: "customer", type: "DATE" };
const DRAG_AT = new Date("2026-12-03T03:00:00.000Z"); // 10:00 giờ VN ngày 03/12/2026

test("stageAutoFillDate: AC1 — stage gắn trường Ngày, khách chưa có ngày → điền ngày hôm nay", () => {
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, undefined, DRAG_AT), "2026-12-03");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, null, DRAG_AT), "2026-12-03");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, "  ", DRAG_AT), "2026-12-03");
});

test("stageAutoFillDate: AC2 — đã có ngày (đổi trước / nhập tay) thì giữ nguyên", () => {
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, "2026-11-01", DRAG_AT), null);
});

test("stageAutoFillDate: AC3 — stage không gắn trường thì không ghi gì", () => {
  assert.equal(stageAutoFillDate(null, SPACE, undefined, DRAG_AT), null);
  assert.equal(stageAutoFillDate(undefined, SPACE, undefined, DRAG_AT), null);
});

test("stageAutoFillDate: AC5 — 23:30 giờ VN (16:30 UTC) ghi ngày theo giờ VN, qua nửa đêm sang ngày mới", () => {
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, null, new Date("2026-12-03T16:30:00.000Z")), "2026-12-03");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, null, new Date("2026-12-03T17:00:00.000Z")), "2026-12-04");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, null, new Date("2026-12-02T17:00:00.000Z")), "2026-12-03");
});

test("stageAutoFillDate: trường bị đổi kiểu / của việc / khác space → coi như Không điền", () => {
  assert.equal(stageAutoFillDate({ ...NGAY_MUA, type: "TEXT" }, SPACE, null, DRAG_AT), null);
  assert.equal(stageAutoFillDate({ ...NGAY_MUA, entity: "work_item" }, SPACE, null, DRAG_AT), null);
  assert.equal(stageAutoFillDate(NGAY_MUA, "sp-khac", null, DRAG_AT), null);
});

test("isStageDateField: chỉ nhận trường Ngày của khách cùng space", () => {
  assert.equal(isStageDateField(NGAY_MUA, SPACE), true);
  assert.equal(isStageDateField({ ...NGAY_MUA, type: "DATE ", entity: "customer" }, SPACE), false);
  assert.equal(isStageDateField(null, SPACE), false);
});

test("effectiveStageDateFieldId: trường đã xoá / không còn dạng Ngày → Không điền", () => {
  assert.equal(effectiveStageDateFieldId("f-mua", ["f-mua", "f-lh"]), "f-mua");
  assert.equal(effectiveStageDateFieldId("f-da-xoa", ["f-mua"]), "");
  assert.equal(effectiveStageDateFieldId(null, ["f-mua"]), "");
  assert.equal(effectiveStageDateFieldId("f-mua", []), "");
});

test("stageDateFieldOptions: Không điền → trường tuỳ chỉnh dạng Ngày của khách", () => {
  const opts = stageDateFieldOptions([{ id: "f-mua", name: "Ngày mua" }]);
  assert.deepEqual(opts, [
    { value: "", label: "Không điền" },
    { value: "f-mua", label: "Ngày mua", group: STAGE_DATE_GROUP_CUSTOM },
  ]);
  assert.deepEqual(stageDateFieldOptions([]).map((o) => o.value), [""]);
});

test("showStageDateFieldHint: có trường Ngày để chọn thì không hiện câu gợi ý; chỉ còn 'Không điền' thì hiện", () => {
  assert.equal(showStageDateFieldHint(stageDateFieldOptions([])), true);
  assert.equal(showStageDateFieldHint(stageDateFieldOptions([{ id: "f-mua", name: "Ngày mua" }])), false);
  assert.equal(showStageDateFieldHint([{ value: "" }]), true);
  assert.equal(showStageDateFieldHint([]), true);
});

test("effectiveStageDateFieldId: mã mốc cố định cũ (milestone:…) không còn hợp lệ → Không điền", () => {
  assert.equal(effectiveStageDateFieldId("milestone:ranking", []), "");
});
