import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TREE_FILTER,
  PRE_CONTRACT_KEY,
  UNBRANDED_KEY,
  buildWorkTree,
  cleanTreeFilter,
  countBySource,
  countWork,
  filterTreeTasks,
  isTreeFiltered,
  monthRange,
  treePeople,
  type TreeTask,
  type WorkTreeData,
} from "./clients-work-tree-model";

// OGS-247 — cây việc tab Danh mục việc / Vận hành thương mại: nhãn → dự án → việc → việc con, lọc (việc chính mờ khi chỉ việc con khớp),
// đếm theo nguồn, "Việc trước hợp đồng", "Chưa gắn nhãn".

const an = { id: "u1", name: "An" };
const binh = { id: "u2", name: "Bình" };

function task(id: string, over: Partial<TreeTask> = {}): TreeTask {
  return {
    id,
    code: `OGS-${id}`,
    title: `Việc ${id}`,
    spaceId: "s1",
    status: "TODO",
    assignee: an,
    due: "2026-12-10",
    customerId: "c1",
    projectId: null,
    brandId: null,
    source: null,
    subtasks: [],
    ...over,
  };
}

const data: WorkTreeData = {
  brands: [
    { id: "b2", name: "Nhãn Z", customerId: "c2", customerName: "Khách B" },
    { id: "b1", name: "Nhãn A", customerId: "c1", customerName: "Khách A" },
  ],
  projects: [
    { id: "p2", code: "PRJ002", name: "Livestream", brandId: "b1" },
    { id: "p1", code: "PRJ001", name: "Vận hành sàn", brandId: "b1" },
  ],
  tasks: [
    task("1", { projectId: "p1", source: "ecommerce", subtasks: [{ id: "s1", code: "OGS-1.1", title: "Banner", status: "DONE", assignee: binh, due: "2026-12-05" }] }),
    task("2", { brandId: "b1", source: "livestream", status: "IN_PROGRESS" }),
    task("3", { projectId: "p2", brandId: "b2" }),
    task("4", { brandId: "b2", customerId: "c2", source: "ecommerce", due: "2027-01-03" }),
    task("5", { brandId: "khac", customerId: null }),
  ],
  truncated: false,
};

test("cây: nhãn theo tên khách → nhãn; dự án theo mã PRJ; việc chưa có dự án → Việc trước hợp đồng; không nhãn → Chưa gắn nhãn cuối", () => {
  const tree = buildWorkTree(data, filterTreeTasks(data, EMPTY_TREE_FILTER));
  assert.deepEqual(
    tree.map((n) => n.key),
    ["b1", "b2", UNBRANDED_KEY],
  );
  const a = tree[0];
  assert.deepEqual(
    a.groups.map((g) => g.project?.id ?? PRE_CONTRACT_KEY),
    ["p1", "p2", PRE_CONTRACT_KEY],
  );
  // Dự án p2 có nhãn b1 → việc 3 nằm dưới b1 dù việc lưu nhãn b2.
  assert.deepEqual(a.groups[1].tasks.map((s) => s.task.id), ["3"]);
  // Đếm việc chính + việc con: 1 (+1 con) + 1 + 1 = 4.
  assert.equal(a.count, 4);
  assert.deepEqual(tree[2].groups[0].tasks.map((s) => s.task.id), ["5"]);
});

test("lọc: việc chính không khớp nhưng việc con khớp → hiện mờ, chỉ việc con khớp; khớp chính → giữ đủ việc con", () => {
  const byPic = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, pic: "u2" });
  assert.deepEqual(byPic.map((s) => [s.task.id, s.dimmed, s.task.subtasks.length]), [["1", true, 1]]);
  const byQ = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, q: "viec 1" });
  assert.deepEqual(byQ.map((s) => [s.task.id, s.dimmed, s.task.subtasks.length]), [["1", false, 1]]);
  const byCode = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, q: "ogs-1.1" });
  assert.deepEqual(byCode.map((s) => [s.task.id, s.dimmed]), [["1", true]]);
  assert.equal(filterTreeTasks(data, { ...EMPTY_TREE_FILTER, status: "CANCELLED" }).length, 0);
});

test("lọc phạm vi: nguồn, nhãn hàng (theo nhãn của dự án), khoảng hạn; tab Tất cả của Vận hành thương mại chỉ việc đã gắn nguồn", () => {
  assert.deepEqual(filterTreeTasks(data, { ...EMPTY_TREE_FILTER, source: "ecommerce" }).map((s) => s.task.id), ["1", "4"]);
  assert.deepEqual(filterTreeTasks(data, { ...EMPTY_TREE_FILTER, brandId: "b1" }).map((s) => s.task.id), ["1", "2", "3"]);
  assert.deepEqual(filterTreeTasks(data, EMPTY_TREE_FILTER, true).map((s) => s.task.id), ["1", "2", "4"]);
  const dec = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, ...monthRange("2026-12-24") }, true);
  assert.deepEqual(dec.map((s) => s.task.id), ["1", "2"]);
});

test("đếm theo nguồn: việc chính + việc con; Tất cả = tổng 7 nguồn; việc chưa gắn nguồn không tính", () => {
  const c = countBySource(data.tasks);
  assert.equal(c.ecommerce, 3);
  assert.equal(c.livestream, 1);
  assert.equal(c.media, 0);
  assert.equal(c.all, 4);
  assert.equal(countWork(filterTreeTasks(data, EMPTY_TREE_FILTER)), 6);
});

test("Xóa lọc / mặc định; tháng hiện tại; người ở ô PIC gồm cả PIC việc con; bộ lọc lạ bị bỏ", () => {
  assert.equal(isTreeFiltered(EMPTY_TREE_FILTER), false);
  const defaults = { ...EMPTY_TREE_FILTER, ...monthRange("2026-02-10") };
  assert.deepEqual(monthRange("2026-02-10"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(isTreeFiltered(defaults, defaults), false);
  assert.equal(isTreeFiltered({ ...defaults, q: "x" }, defaults), true);
  assert.deepEqual(treePeople(data.tasks).map((p) => p.name), ["An", "Bình"]);
  assert.deepEqual(cleanTreeFilter({ status: "XX", source: "abc", from: "2026-13-40", q: 5 }), EMPTY_TREE_FILTER);
});
