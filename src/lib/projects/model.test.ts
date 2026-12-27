// node:test — chạy: npx tsx --test src/lib/projects/model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canEditOwned,
  compareProjects,
  defaultTaskTypeId,
  diffTargets,
  groupLabel,
  countByType,
  groupProjectsByProduct,
  isProjectEnded,
  moveInOrder,
  nameWithoutCustomer,
  progressPct,
  projectAttentionRank,
  projectEpicTitle,
  renamedEpicTitle,
  targetPct,
  taskTypeLabel,
} from "@/lib/projects/model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";

test("projectEpicTitle ghép '<nhóm> – <dự án>' và gọn khoảng trắng", () => {
  assert.equal(projectEpicTitle("Trước sự kiện", "Giải Arena Open 2026"), "Trước sự kiện – Giải Arena Open 2026");
  assert.equal(projectEpicTitle("  Trong   sự kiện ", "  Giải  X "), "Trong sự kiện – Giải X");
});

test("projectEpicTitle thiếu 1 vế → dùng vế còn lại", () => {
  assert.equal(projectEpicTitle("", "Giải X"), "Giải X");
  assert.equal(projectEpicTitle("Chuẩn bị", "   "), "Chuẩn bị");
});

test("projectEpicTitle không vượt giới hạn tiêu đề work item — cắt tên dự án kèm '…'", () => {
  const project = "D".repeat(300);
  const title = projectEpicTitle("Chuẩn bị", project);
  assert.ok(title.length <= WORK_ITEM_TITLE_MAX);
  assert.ok(title.startsWith("Chuẩn bị – DDD"));
  assert.ok(title.endsWith("…"));
});

test("projectEpicTitle tên nhóm quá dài → chỉ giữ tên nhóm, cắt ở giới hạn", () => {
  const group = "G".repeat(250);
  const title = projectEpicTitle(group, "Giải X");
  assert.equal(title.length, WORK_ITEM_TITLE_MAX);
  assert.ok(!title.includes(" – "));
});

test("groupLabel bỏ đuôi ' – <dự án>' (cả gạch nối khác), giữ nguyên khi không có đuôi", () => {
  assert.equal(groupLabel("Trước sự kiện – Giải Arena Open 2026", "Giải Arena Open 2026"), "Trước sự kiện");
  assert.equal(groupLabel("Sau sự kiện - Giải X", "Giải X"), "Sau sự kiện");
  assert.equal(groupLabel("Sau sự kiện — Giải X", "Giải X"), "Sau sự kiện");
  assert.equal(groupLabel("Epic có sẵn của team", "Giải X"), "Epic có sẵn của team");
  // Chỉ có tên dự án (không có tên nhóm) → giữ nguyên.
  assert.equal(groupLabel("Giải X", "Giải X"), "Giải X");
  assert.equal(groupLabel("Chuẩn bị – Giải Y", "Giải X"), "Chuẩn bị – Giải Y");
});

test("groupLabel nhận ra đuôi đã bị cắt '…' của projectEpicTitle", () => {
  const project = `Chiến dịch ${"rất dài ".repeat(40)}`;
  const title = projectEpicTitle("Triển khai", project);
  assert.equal(groupLabel(title, project), "Triển khai");
});

test("renamedEpicTitle thay đuôi tên cũ bằng tên mới; epic đặt tên riêng giữ nguyên", () => {
  assert.equal(renamedEpicTitle("Chuẩn bị – Giải X", "Giải X", "Giải Y"), "Chuẩn bị – Giải Y");
  assert.equal(renamedEpicTitle("Epic riêng", "Giải X", "Giải Y"), null);
  assert.equal(renamedEpicTitle("Chuẩn bị – Giải X", "Giải X", "Giải X"), null);
});

test("progressPct làm tròn, chặn 0–100, chưa có việc → 0", () => {
  assert.equal(progressPct(0, 0), 0);
  assert.equal(progressPct(1, 3), 33);
  assert.equal(progressPct(2, 3), 67);
  assert.equal(progressPct(5, 5), 100);
  assert.equal(progressPct(7, 5), 100);
});

test("targetPct: null khi chưa nhập hoặc chỉ tiêu ≤ 0, vượt chỉ tiêu > 100", () => {
  assert.equal(targetPct(null, 300), null);
  assert.equal(targetPct(100, 0), null);
  assert.equal(targetPct(100, -5), null);
  assert.equal(targetPct(150, 300), 50);
  assert.equal(targetPct(0, 300), 0);
  assert.equal(targetPct(450, 300), 150);
});

const p = (name: string, startDate: string | null, endDate: string | null = null) => ({ name, startDate, endDate });
const TODAY = "2026-11-05";

test("groupProjectsByProduct: sản phẩm A→Z, chưa gắn sản phẩm cuối, trong nhóm chưa kết thúc trước rồi theo ngày", () => {
  const bd = { id: "bd", name: "Bảng điểm" };
  const arx = { id: "arx", name: "ARX" };
  const groups = groupProjectsByProduct(
    [
      { ...p("C", "2026-09-01", "2026-10-01"), product: bd },
      { ...p("N", "2026-12-01"), product: null },
      { ...p("B", "2026-12-01"), product: bd },
      { ...p("A", "2026-11-20"), product: bd },
      { ...p("X", "2026-11-01"), product: arx },
    ],
    TODAY,
  );
  assert.deepEqual(groups.map((g) => g.product?.name ?? null), ["ARX", "Bảng điểm", null]);
  assert.deepEqual(groups[1].items.map((x) => x.name), ["A", "B", "C"]);
});

test("compareProjects: chưa có ngày xếp cuối; đã kết thúc xếp sau, kết thúc gần nhất trước; cùng ngày theo tên", () => {
  const list = [p("Z", null), p("B", "2026-11-01"), p("A", "2026-11-01")].sort((a, b) => compareProjects(a, b, TODAY));
  assert.deepEqual(list.map((x) => x.name), ["A", "B", "Z"]);
  const done = [p("Cũ", null, "2026-01-01"), p("Đang", "2026-12-01"), p("Mới", null, "2026-10-01")].sort((a, b) => compareProjects(a, b, TODAY));
  assert.deepEqual(done.map((x) => x.name), ["Đang", "Mới", "Cũ"]);
});

test("compareProjects (OGS-274): trễ trước, rồi chờ duyệt / cần sửa, còn lại theo ngày như cũ", () => {
  const list = [
    p("Thường sớm", "2026-10-01"),
    { ...p("Chờ duyệt", "2026-11-20"), planPending: 2 },
    { ...p("Trễ muộn", "2026-12-01"), taskOverdue: 1 },
    { ...p("Cần sửa", "2026-11-01"), planNeedsChanges: 1 },
    { ...p("Trễ kèm chờ duyệt", "2026-11-01"), taskOverdue: 3, planPending: 1 },
    { ...p("Đã kết thúc", null, "2026-01-01"), taskOverdue: 0, planPending: 0 },
  ].sort((a, b) => compareProjects(a, b, TODAY));
  assert.deepEqual(list.map((x) => x.name), ["Trễ kèm chờ duyệt", "Trễ muộn", "Cần sửa", "Chờ duyệt", "Thường sớm", "Đã kết thúc"]);
});

test("projectAttentionRank: trễ = 0, chờ duyệt / cần sửa = 1, còn lại (kể cả thiếu trường) = 2", () => {
  assert.equal(projectAttentionRank({ taskOverdue: 2, planPending: 1 }), 0);
  assert.equal(projectAttentionRank({ taskOverdue: 0, planNeedsChanges: 1 }), 1);
  assert.equal(projectAttentionRank({}), 2);
});

test("nameWithoutCustomer: bỏ tên khách ở đầu tên, giữ tên gốc khi trùng hẳn / không khớp", () => {
  assert.equal(nameWithoutCustomer("Adiva – Livestream T12", "Adiva"), "Livestream T12");
  assert.equal(nameWithoutCustomer("adiva - Livestream", "Adiva"), "Livestream");
  assert.equal(nameWithoutCustomer("Bé Bé: Tết 2027", "Bé Bé"), "Tết 2027");
  assert.equal(nameWithoutCustomer("Bé Bé Tết 2027", "Bé Bé"), "Tết 2027");
  assert.equal(nameWithoutCustomer("Adiva", "Adiva"), "Adiva");
  assert.equal(nameWithoutCustomer("Adiva – ", "Adiva"), "Adiva – ");
  assert.equal(nameWithoutCustomer("Adivas Shop", "Adiva"), "Adivas Shop");
  assert.equal(nameWithoutCustomer("Livestream Adiva", "Adiva"), "Livestream Adiva");
  assert.equal(nameWithoutCustomer("Livestream", null), "Livestream");
});

test("isProjectEnded: chỉ khi ngày kết thúc trước hôm nay", () => {
  assert.equal(isProjectEnded({ endDate: "2026-11-04" }, TODAY), true);
  assert.equal(isProjectEnded({ endDate: TODAY }, TODAY), false);
  assert.equal(isProjectEnded({ endDate: null }, TODAY), false);
});

test("moveInOrder đổi chỗ với nhóm kề, đầu / cuối / không có → null, không sửa mảng gốc", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(moveInOrder(ids, "b", "up"), ["b", "a", "c"]);
  assert.deepEqual(moveInOrder(ids, "b", "down"), ["a", "c", "b"]);
  assert.equal(moveInOrder(ids, "a", "up"), null);
  assert.equal(moveInOrder(ids, "c", "down"), null);
  assert.equal(moveInOrder(ids, "x", "up"), null);
  assert.deepEqual(ids, ["a", "b", "c"]);
});

test("diffTargets: có id = sửa, không id = thêm, id cũ không gửi = xoá, id lạ báo riêng", () => {
  const changes = diffTargets(
    ["t1", "t2", "t3"],
    [
      { id: "t2", name: " Doanh thu ", unit: "đ", target: 200 },
      { name: "Người đăng ký", unit: "người", target: 300 },
      { id: "ghost", name: "X", unit: "", target: 1 },
    ],
  );
  assert.deepEqual(changes.updates, [{ id: "t2", name: "Doanh thu", unit: "đ", target: 200, sortOrder: 0 }]);
  assert.deepEqual(changes.creates, [{ name: "Người đăng ký", unit: "người", target: 300, sortOrder: 1 }]);
  assert.deepEqual(changes.deleteIds, ["t1", "t3"]);
  assert.deepEqual(changes.unknownIds, ["ghost"]);
});

test("canEditOwned: quyền sửa của người khác, hoặc 'của mình' và là chủ", () => {
  assert.equal(canEditOwned({ canEdit: true, canEditOwn: true }, "me", []), true);
  assert.equal(canEditOwned({ canEdit: false, canEditOwn: true }, "me", ["x", "me"]), true);
  assert.equal(canEditOwned({ canEdit: false, canEditOwn: true }, "me", [null, "x"]), false);
  assert.equal(canEditOwned({ canEdit: false, canEditOwn: false }, "me", ["me"]), false);
});

test("defaultTaskTypeId: Task trước, bỏ Epic / Subtask, không có → null", () => {
  assert.equal(defaultTaskTypeId([{ id: "e", name: "Epic" }, { id: "s", name: "Story" }, { id: "t", name: "Task" }]), "t");
  assert.equal(defaultTaskTypeId([{ id: "e", name: "Epic" }, { id: "st", name: "Subtask" }, { id: "s", name: "Story" }]), "s");
  assert.equal(defaultTaskTypeId([{ id: "e", name: "Epic" }]), null);
});

test("renamedEpicTitle chỉ đổi đuôi ' – <dự án>' do hệ thống ghép, giữ tên tự đặt có gạch nối khác", () => {
  assert.equal(renamedEpicTitle("Trước giải – Arena Open", "Arena Open", "Arena Open 2027"), "Trước giải – Arena Open 2027");
  assert.equal(renamedEpicTitle("Truyền thông - Arena Open", "Arena Open", "Arena Open 2027"), null);
  assert.equal(renamedEpicTitle("Truyền thông — Arena Open", "Arena Open", "Arena Open 2027"), null);
});

test("diffTargets giữ chỉ tiêu người khác vừa thêm (không có trong baseIds)", () => {
  const changes = diffTargets(["a", "b", "c"], [{ id: "a", name: "Doanh thu", unit: "đ", target: 100 }], ["a", "b"]);
  assert.deepEqual(changes.deleteIds, ["b"]);
});

test("taskTypeLabel + countByType: Story gọi là US, US đứng đầu rồi nhiều → ít", () => {
  assert.equal(taskTypeLabel("Story"), "US");
  assert.equal(taskTypeLabel("Task"), "Task");
  assert.equal(taskTypeLabel(null), "Việc");
  const t = (name: string) => ({ type: { name } });
  assert.deepEqual(countByType([t("Task"), t("Story"), t("Task"), t("Bug"), t("Task")]), [
    { label: "US", count: 1 },
    { label: "Task", count: 3 },
    { label: "Bug", count: 1 },
  ]);
});

test("EXC-1828 AC4 — diffTargets: không gửi trạng thái (Agent lên plan) → không đụng trạng thái; có chọn → ghi", () => {
  const changes = diffTargets(
    ["t1", "t2"],
    [
      { id: "t1", name: "Doanh thu", unit: "đ", target: 200 },
      { id: "t2", name: "Người đăng ký", unit: "người", target: 300, status: "DONE" },
      { name: "Lượt chia sẻ", unit: "", target: 50, status: null },
    ],
  );
  assert.equal("status" in changes.updates[0], false);
  assert.equal(changes.updates[1].status, "DONE");
  assert.equal("status" in changes.creates[0], false);
});
