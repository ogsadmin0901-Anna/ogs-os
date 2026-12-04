// node:test — chạy: node --import tsx --test src/lib/crm/customer-stage-model.test.ts (EXC-1953, EXC-2048, EXC-2176, EXC-2193, EXC-2218, EXC-2237)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CUSTOMER_STAGES,
  FILTER_ALL,
  FILTER_NONE,
  attachLatestComments,
  attachProductLines,
  buildCustomerKanban,
  commentPreviewText,
  countKanbanFilterOptions,
  effectiveStageDateFieldId,
  effectiveStageId,
  fallbackStageAfterDelete,
  fkFilterWhere,
  formatInteractionDate,
  isDuplicateStageName,
  isStageDateField,
  kanbanPanelSavePlan,
  kanbanTotal,
  labelWithCount,
  matchesCustomerSearch,
  moveCard,
  provinceKey,
  reorderIds,
  resolveOwnerFilter,
  visibleCardIds,
  type KanbanCustomerInput,
  stageAutoFillDate,
  STAGE_DATE_GROUP_CUSTOM,
  stageDateFieldOptions,
  showStageDateFieldHint,
} from "./customer-stage-model";

const stages = [
  { id: "s1", name: "Chưa tiếp cận" },
  { id: "s2", name: "Đã liên hệ" },
  { id: "s3", name: "Quan tâm" },
];
// 2026-11-30 10:00 giờ VN
const NOW = new Date("2026-11-30T03:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 24 * 3600_000);

function cust(id: string, over: Partial<KanbanCustomerInput> = {}): KanbanCustomerInput {
  return {
    id,
    name: `Khách ${id}`,
    code: null,
    ownerId: null,
    ownerName: null,
    leadSourceId: null,
    province: null,
    stageId: null,
    createdAt: daysAgo(1),
    lastInteractionAt: daysAgo(1).toISOString(),
    openDeals: 0,
    canMove: true,
    ...over,
  };
}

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

test("Kanban: chia cột theo stage, khách cũ chưa có stage vào cột đầu", () => {
  const k = buildCustomerKanban(stages, [cust("a"), cust("b", { stageId: "s2" }), cust("c", { stageId: "s2" })], {});
  assert.deepEqual(k.columns.map((c) => [c.name, c.count]), [["Chưa tiếp cận", 1], ["Đã liên hệ", 2], ["Quan tâm", 0]]);
  assert.equal(k.columns[0].cards[0].id, "a");
});

test("lọc theo sale / nguồn / tỉnh: số đếm các cột khớp tập đã lọc", () => {
  const list = [
    cust("a", { ownerId: "u1", leadSourceId: "fb", province: "Hà Nội" }),
    cust("b", { ownerId: "u1", leadSourceId: "web", province: "ha noi", stageId: "s2" }),
    cust("c", { ownerId: "u2", leadSourceId: "fb", province: "Đà Nẵng", stageId: "s3", createdAt: daysAgo(60), lastInteractionAt: null }),
    cust("d", { stageId: "s3", createdAt: daysAgo(40), lastInteractionAt: daysAgo(20).toISOString() }),
  ];
  const all = buildCustomerKanban(stages, list, {});
  assert.equal(kanbanTotal(all.columns), 4);

  const u1 = buildCustomerKanban(stages, list, { ownerId: "u1" });
  assert.deepEqual(u1.columns.map((c) => c.count), [1, 1, 0]);

  const noOwner = buildCustomerKanban(stages, list, { ownerId: FILTER_NONE });
  assert.deepEqual(noOwner.columns.map((c) => c.count), [0, 0, 1]);

  const fb = buildCustomerKanban(stages, list, { leadSourceId: "fb" });
  assert.equal(kanbanTotal(fb.columns), 2);

  // Tỉnh nhập tay: không phân biệt dấu / hoa thường.
  const hn = buildCustomerKanban(stages, list, { province: "Hà Nội" });
  assert.deepEqual(hn.columns.map((c) => c.count), [1, 1, 0]);
  const noProvince = buildCustomerKanban(stages, list, { province: FILTER_NONE });
  assert.equal(kanbanTotal(noProvince.columns), 1);
});

test("mỗi cột giữ tối đa N thẻ nhưng số đếm vẫn đúng tổng; thẻ mới tạo lên trước", () => {
  const list = Array.from({ length: 5 }, (_, i) => cust(`k${i}`, { createdAt: daysAgo(i) }));
  const k = buildCustomerKanban(stages, list, {}, 3);
  assert.equal(k.columns[0].count, 5);
  assert.deepEqual(k.columns[0].cards.map((c) => c.id), ["k0", "k1", "k2"]);
});

test("thẻ không mang số tiền (không hiện doanh thu)", () => {
  const k = buildCustomerKanban(stages, [cust("a", { openDeals: 2 })], {});
  assert.deepEqual(Object.keys(k.columns[0].cards[0]).sort(), ["canMove", "code", "groupName", "id", "lastInteractionAt", "latestComment", "name", "openDeals", "ownerName", "productLines"]);
});

test("kéo thẻ: đổi cột + số đếm; cùng cột / không thấy thẻ → null", () => {
  const k = buildCustomerKanban(stages, [cust("a"), cust("b", { stageId: "s2" })], {});
  const moved = moveCard(k.columns, "a", "s3");
  assert.ok(moved);
  assert.deepEqual(moved.map((c) => [c.count, c.cards.map((x) => x.id)]), [[0, []], [1, ["b"]], [1, ["a"]]]);
  assert.equal(moveCard(k.columns, "a", "s1"), null);
  assert.equal(moveCard(k.columns, "x", "s2"), null);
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

test("ngày tương tác trên thẻ dd/mm/yyyy giờ VN, chưa có → Chưa có", () => {
  assert.equal(formatInteractionDate("2026-11-29T18:00:00Z"), "30/11/2026");
  assert.equal(formatInteractionDate(null), "Chưa có");
  assert.equal(formatInteractionDate("sai"), "Chưa có");
});

test("lịch sử đổi thông tin hiện nhãn Stage khách hàng, giá trị là tên stage lúc đổi", async () => {
  const { changeFieldLabel, changeValueLabel } = await import("@/components/sales/customer/customer-change-format");
  const maps = { people: new Map<string, string>(), fields: new Map<string, string>() };
  assert.equal(changeFieldLabel("customerStage", maps), "Stage khách hàng");
  assert.equal(changeValueLabel("customerStage", "Quan tâm", maps), "Quan tâm");
});

test("lịch sử / dòng thời gian: Nhóm khách, Product line đã dùng hiện nhãn tiếng Việt, không lộ tên kỹ thuật", async () => {
  const { changeFieldLabel } = await import("@/components/sales/customer/customer-change-format");
  const maps = { people: new Map<string, string>(), fields: new Map<string, string>() };
  assert.equal(changeFieldLabel("customerGroup", maps), "Nhóm khách");
  assert.equal(changeFieldLabel("productLines", maps), "Product line đã dùng");
  assert.equal(changeFieldLabel("ownerId", maps), "Người phụ trách");
});

test("fkFilterWhere: rỗng = không lọc, \"chưa có\" = null, còn lại giữ id", () => {
  assert.equal(fkFilterWhere(undefined), undefined);
  assert.equal(fkFilterWhere(null), undefined);
  assert.equal(fkFilterWhere(""), undefined);
  assert.equal(fkFilterWhere(FILTER_NONE), null);
  assert.equal(fkFilterWhere("u1"), "u1");
});

test("ô Sale phụ trách: đường dẫn chưa có lọc → người đang đăng nhập nếu có trong danh sách sale", () => {
  assert.deepEqual(resolveOwnerFilter("", "u1", ["u1", "u2"]), { value: "u1", ownerId: "u1" });
  // Không có trong danh sách sale (vd quản lý / admin) → Tất cả.
  assert.deepEqual(resolveOwnerFilter("", "boss", ["u1", "u2"]), { value: FILTER_ALL, ownerId: null });
  assert.deepEqual(resolveOwnerFilter("   ", "u1", []), { value: FILTER_ALL, ownerId: null });
});

test("ô Sale phụ trách: đường dẫn đã có lọc (kể cả Tất cả / Chưa có người phụ trách) thì giữ nguyên", () => {
  assert.deepEqual(resolveOwnerFilter(FILTER_ALL, "u1", ["u1"]), { value: FILTER_ALL, ownerId: null });
  assert.deepEqual(resolveOwnerFilter("u2", "u1", ["u1", "u2"]), { value: "u2", ownerId: "u2" });
  assert.deepEqual(resolveOwnerFilter(FILTER_NONE, "u1", ["u1"]), { value: FILTER_NONE, ownerId: FILTER_NONE });
});

test("bình luận mới nhất: chỉ gắn cho thẻ đang hiện, khách chưa có bình luận → null", () => {
  const list = Array.from({ length: 4 }, (_, i) => cust(`k${i}`, { createdAt: daysAgo(i) }));
  const k = buildCustomerKanban(stages, list, {}, 2);
  assert.deepEqual(visibleCardIds(k.columns), ["k0", "k1"]);
  const preview = { text: "Đã gọi, hẹn tuần sau", authorName: "Bình", createdAt: daysAgo(0).toISOString() };
  const cols = attachLatestComments(k.columns, new Map([["k0", preview]]));
  assert.deepEqual(cols[0].cards[0].latestComment, preview);
  assert.equal(cols[0].cards[1].latestComment, null);
  assert.equal(cols[0].count, 4);
});

test("đoạn bình luận trên thẻ: bỏ định dạng, gộp khoảng trắng, cắt bằng …, chỉ có ảnh vẫn báo", () => {
  assert.equal(commentPreviewText("<p>Khách hẹn&nbsp;<b>thứ 2</b></p><p>gọi lại &amp; báo giá</p>"), "Khách hẹn thứ 2 gọi lại & báo giá");
  assert.equal(commentPreviewText("<p>" + "a".repeat(50) + "</p>", 10), "aaaaaaaaa…");
  assert.equal(commentPreviewText('<p><img src="https://x/y.png"></p>'), "[Hình ảnh / tệp đính kèm]");
  assert.equal(commentPreviewText("<p>  </p>"), "");
});

test("lọc theo nhóm khách: nhóm A chỉ còn khách nhóm A; Chưa có nhóm chỉ còn khách trống (AC4)", () => {
  const list = [
    cust("a1", { customerGroupId: "gA", groupName: "Nhóm A" }),
    cust("a2", { customerGroupId: "gA", groupName: "Nhóm A", stageId: "s2" }),
    cust("b1", { customerGroupId: "gB", groupName: "Nhóm B" }),
    cust("n1"),
  ];
  const ids = (f: string | null) =>
    buildCustomerKanban(stages, list, { customerGroupId: f }).columns.flatMap((c) => c.cards.map((x) => x.id)).sort();
  assert.deepEqual(ids("gA"), ["a1", "a2"]);
  assert.deepEqual(ids(FILTER_NONE), ["n1"]);
  assert.deepEqual(ids(null), ["a1", "a2", "b1", "n1"]);
});

test("thẻ mang nhãn nhóm; khách chưa có nhóm → null, chưa có Product line → rỗng", () => {
  const board = buildCustomerKanban(stages, [cust("a", { customerGroupId: "g", groupName: "VIP" }), cust("b")], {});
  const cards = board.columns[0].cards;
  assert.equal(cards.find((c) => c.id === "a")?.groupName, "VIP");
  assert.equal(cards.find((c) => c.id === "b")?.groupName, null);
  assert.deepEqual(cards.find((c) => c.id === "b")?.productLines, []);
});

test("gắn Product line vào thẻ: khách có line → danh sách tên, không có → rỗng", () => {
  const board = buildCustomerKanban(stages, [cust("a"), cust("b")], {});
  const out = attachProductLines(board.columns, new Map([["a", ["Bàn", "Vải"]]]));
  const cards = out[0].cards;
  assert.deepEqual(cards.find((c) => c.id === "a")?.productLines, ["Bàn", "Vải"]);
  assert.deepEqual(cards.find((c) => c.id === "b")?.productLines, []);
});

test("ô tìm tên khách: khớp một phần, không phân biệt dấu / hoa thường, khớp cả mã khách", () => {
  assert.equal(matchesCustomerSearch({ name: "Club Nguyễn Văn Đức" }, "nguyen van duc"), true);
  assert.equal(matchesCustomerSearch({ name: "Club Nguyễn Văn Đức" }, "  ĐỨC "), true);
  assert.equal(matchesCustomerSearch({ name: "Club Hà Nội", code: "KH-0012" }, "kh-0012"), true);
  assert.equal(matchesCustomerSearch({ name: "Club Hà Nội", code: null }, "sài gòn"), false);
  // Ô trống / toàn dấu cách = không lọc.
  assert.equal(matchesCustomerSearch({ name: "Bất kỳ" }, ""), true);
  assert.equal(matchesCustomerSearch({ name: "Bất kỳ" }, "   "), true);
  assert.equal(matchesCustomerSearch({ name: "Bất kỳ" }, null), true);
});

test("ô tìm dùng chung với ô lọc khác: số đếm cột chỉ còn khách khớp cả hai", () => {
  const list = [
    cust("a", { name: "Billiard Nguyễn", customerGroupId: "g1" }),
    cust("b", { name: "Billiard Trần", customerGroupId: "g1", stageId: "s2" }),
    cust("c", { name: "Nguyên Club", stageId: "s2" }),
  ];
  const q = buildCustomerKanban(stages, list, { q: "nguyen" });
  assert.deepEqual(q.columns.map((c) => c.count), [1, 1, 0]);
  const qGroup = buildCustomerKanban(stages, list, { q: "nguyen", customerGroupId: "g1" });
  assert.deepEqual(qGroup.columns.flatMap((c) => c.cards.map((x) => x.id)), ["a"]);
  assert.equal(kanbanTotal(buildCustomerKanban(stages, list, { q: "không có ai" }).columns), 0);
});

test("panel Kanban: chỉ đổi stage → không gửi thông tin khách, chỉ đổi stage", () => {
  const base = { ownerId: "u1", groupId: "", lineIds: ["p1"], stageId: "s1" };
  assert.deepEqual(kanbanPanelSavePlan({ ...base, stageId: "s2" }, base, true), { patch: null, stageId: "s2" });
});

test("panel Kanban: không đổi gì → không gửi gì; stage rỗng không coi là đổi", () => {
  const base = { ownerId: "u1", groupId: "g1", lineIds: ["p1", "p2"], stageId: "s1" };
  assert.deepEqual(kanbanPanelSavePlan({ ...base, lineIds: ["p2", "p1"] }, base, true), { patch: null, stageId: null });
  assert.deepEqual(kanbanPanelSavePlan({ ...base, stageId: "" }, base, true), { patch: null, stageId: null });
});

test("panel Kanban: đổi nhóm + stage → gửi cả hai; không có quyền đổi PIC thì không gửi PIC", () => {
  const base = { ownerId: "u1", groupId: "", lineIds: [], stageId: "s1" };
  const draft = { ownerId: "u2", groupId: "g1", lineIds: ["p1"], stageId: "s3" };
  assert.deepEqual(kanbanPanelSavePlan(draft, base, false), {
    patch: { customerGroupId: "g1", productLineIds: ["p1"] },
    stageId: "s3",
  });
  assert.deepEqual(kanbanPanelSavePlan(draft, base, true).patch, { ownerId: "u2", customerGroupId: "g1", productLineIds: ["p1"] });
  assert.deepEqual(kanbanPanelSavePlan({ ...base, ownerId: "" }, base, true).patch, { ownerId: null, customerGroupId: null, productLineIds: [] });
});

// ===== EXC-2193: số khách trên ô lọc Kanban =====

const countList = [
  cust("a", { ownerId: "u1", leadSourceId: "fb", province: "Hà Nội", customerGroupId: "g1" }),
  cust("b", { ownerId: "u1", leadSourceId: "fb", province: "ha noi ", customerGroupId: "g1" }),
  cust("c", { ownerId: "u2", leadSourceId: "zalo", province: "HÀ NỘI" }),
  cust("d", { province: "  " }),
  cust("e", { ownerId: "u2", province: "Đà Nẵng", customerGroupId: "g2" }),
];

test("đếm ô lọc: theo sale / nguồn / nhóm, mục chưa có tính riêng, Tất cả = tổng khách", () => {
  const n = countKanbanFilterOptions(countList);
  assert.equal(n.total, 5);
  assert.deepEqual(n.owner, { u1: 2, u2: 2, [FILTER_NONE]: 1 });
  assert.deepEqual(n.source, { fb: 2, zalo: 1, [FILTER_NONE]: 2 });
  assert.deepEqual(n.group, { g1: 2, g2: 1, [FILTER_NONE]: 2 });
});

test("đếm ô lọc: tỉnh gộp cách viết khác dấu / hoa thường, tỉnh trống tính vào Chưa có tỉnh", () => {
  const n = countKanbanFilterOptions(countList);
  assert.equal(n.province[provinceKey("Hà Nội")], 3);
  assert.equal(n.province[provinceKey("da nang")], 1);
  assert.equal(n.province[FILTER_NONE], 1);
  assert.equal(provinceKey(null), FILTER_NONE);
  assert.equal(provinceKey("   "), FILTER_NONE);
});

test("đếm ô lọc: đếm trên cả tập đưa vào, không theo lọc đang chọn (số của ô Nguồn giữ nguyên khi lọc Sale)", () => {
  const n = countKanbanFilterOptions(countList);
  const filtered = buildCustomerKanban(stages, countList, { ownerId: "u1", q: "khach a" });
  assert.equal(kanbanTotal(filtered.columns), 1);
  assert.equal(n.source.fb, 2);
  assert.equal(n.source.zalo, 1);
});

test("đếm ô lọc: danh sách rỗng → mọi số là 0", () => {
  const n = countKanbanFilterOptions([]);
  assert.equal(n.total, 0);
  assert.equal(labelWithCount("Tất cả", n.total), "Tất cả (0)");
  assert.equal(labelWithCount("Chưa có nguồn", n.source[FILTER_NONE]), "Chưa có nguồn (0)");
});

test("nhãn kèm số: lựa chọn không có khách ghi (0), số lớn có dấu chấm nghìn", () => {
  assert.equal(labelWithCount("Facebook", 30), "Facebook (30)");
  assert.equal(labelWithCount("Zalo", undefined), "Zalo (0)");
  assert.equal(labelWithCount("Tất cả", 12345), "Tất cả (12.345)");
});

// ===== EXC-2218: tự điền ngày khi kéo khách vào stage =====

const SPACE = "sp1";
const NGAY_MUA = { id: "f-mua", spaceId: SPACE, entity: "customer", type: "DATE" };
const DRAG_AT = new Date("2026-12-03T03:00:00.000Z"); // 10:00 giờ VN ngày 03/12/2026

test("stageAutoFillDate: AC1 — stage gắn trường Ngày, khách chưa có ngày → điền ngày hôm nay", () => {
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, undefined, DRAG_AT), "2026-12-03");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, null, DRAG_AT), "2026-12-03");
  assert.equal(stageAutoFillDate(NGAY_MUA, SPACE, "  ", DRAG_AT), "2026-12-03");
});

test("stageAutoFillDate: AC2 — đã có ngày (kéo trước / nhập tay) thì giữ nguyên", () => {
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
