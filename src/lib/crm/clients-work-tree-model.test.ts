import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TREE_FILTER,
  buildWorkList,
  cleanTreeFilter,
  countBySource,
  countMatched,
  countWork,
  filterTreeTasks,
  hidesClosed,
  isOverdue,
  isTreeFiltered,
  monthRange,
  treePeople,
  type TreeTask,
  type WorkTreeData,
} from "./clients-work-tree-model";

// OGS-247 / OGS-277 — danh sách việc tab Danh mục việc / Vận hành thương mại: lọc (việc chính mờ khi chỉ việc con khớp), ẩn việc đã xong /
// đã huỷ mặc định, danh sách phẳng xếp theo hạn, đếm theo nguồn.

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

const TODAY = "2026-12-08";

test("danh sách phẳng: trễ hạn → hạn gần → không có hạn, không nhóm theo nhãn; kèm Nhãn · Dự án (nhãn theo dự án trước)", () => {
  const extra: WorkTreeData = {
    ...data,
    tasks: [
      ...data.tasks,
      task("6", { brandId: "b2", due: "2026-12-01" }),
      task("7", { brandId: "b1", due: null }),
      task("8", { brandId: "b1", due: "2026-12-08" }),
    ],
  };
  const list = buildWorkList(extra, filterTreeTasks(extra, EMPTY_TREE_FILTER), TODAY);
  // Trễ: 6 (01/12, nhãn Z) trước 1 (10/12 chưa trễ)… — việc trễ của nhãn khác vẫn lên đầu.
  assert.deepEqual(
    list.map((r) => [r.task.id, r.overdue]),
    [
      ["6", true],
      ["8", false],
      ["1", false],
      ["2", false],
      ["3", false],
      ["5", false],
      ["4", false],
      ["7", false],
    ],
  );
  const r3 = list.find((r) => r.task.id === "3")!;
  // Dự án p2 có nhãn b1 → việc 3 thuộc Nhãn A dù việc lưu nhãn b2.
  assert.deepEqual([r3.brand?.name, r3.project?.code], ["Nhãn A", "PRJ002"]);
  const r5 = list.find((r) => r.task.id === "5")!;
  assert.deepEqual([r5.brand, r5.project], [null, null]);
});

test("hạn trễ: hạn trước hôm nay và chưa xong / chưa huỷ; đúng hôm nay chưa trễ", () => {
  assert.equal(isOverdue({ due: "2026-12-07", status: "IN_PROGRESS" }, TODAY), true);
  assert.equal(isOverdue({ due: TODAY, status: "TODO" }, TODAY), false);
  assert.equal(isOverdue({ due: "2026-12-01", status: "DONE" }, TODAY), false);
  assert.equal(isOverdue({ due: "2026-12-01", status: "CANCELLED" }, TODAY), false);
  assert.equal(isOverdue({ due: null, status: "TODO" }, TODAY), false);
});

test("ẩn việc Hoàn thành / Đã hủy mặc định, kể cả việc con; công tắc hoặc chọn hẳn trạng thái thì hiện", () => {
  const d: WorkTreeData = {
    ...data,
    tasks: [
      task("1", {
        subtasks: [
          { id: "s1", code: "OGS-1.1", title: "Xong", status: "DONE", assignee: an, due: null },
          { id: "s2", code: "OGS-1.2", title: "Đang", status: "TODO", assignee: an, due: "2026-12-03" },
        ],
      }),
      task("2", { status: "CANCELLED" }),
      task("3", { status: "DONE", subtasks: [{ id: "s3", code: "OGS-3.1", title: "Còn", status: "IN_PROGRESS", assignee: binh, due: "2026-12-04" }] }),
      task("4", { status: "DONE" }),
    ],
  };
  assert.equal(hidesClosed(EMPTY_TREE_FILTER), true);
  const def = filterTreeTasks(d, EMPTY_TREE_FILTER);
  // Việc chính đã xong mà còn việc con đang làm → hiện mờ kèm việc con đó.
  assert.deepEqual(def.map((s) => [s.task.id, s.dimmed, s.task.subtasks.map((x) => x.id)]), [
    ["1", false, ["s2"]],
    ["3", true, ["s3"]],
  ]);
  // Việc mờ xếp theo hạn sớm nhất của việc con đang hiện (04/12 trễ) — trước việc 1 (10/12).
  assert.deepEqual(buildWorkList(d, def, TODAY).map((r) => r.task.id), ["3", "1"]);
  const all = filterTreeTasks(d, { ...EMPTY_TREE_FILTER, showClosed: true });
  assert.deepEqual(all.map((s) => [s.task.id, s.dimmed, s.task.subtasks.length]), [
    ["1", false, 2],
    ["2", false, 0],
    ["3", false, 1],
    ["4", false, 0],
  ]);
  // Bật hiện: việc đã xong / huỷ xếp cuối.
  assert.deepEqual(buildWorkList(d, all, TODAY).map((r) => r.task.id), ["1", "2", "3", "4"]);
  const done = filterTreeTasks(d, { ...EMPTY_TREE_FILTER, status: "DONE" });
  assert.equal(hidesClosed({ showClosed: false, status: "DONE" }), false);
  assert.deepEqual(done.map((s) => [s.task.id, s.dimmed]), [
    ["1", true],
    ["3", false],
    ["4", false],
  ]);
  assert.deepEqual(filterTreeTasks(d, { ...EMPTY_TREE_FILTER, status: "CANCELLED" }).map((s) => s.task.id), ["2"]);
  // Lọc PIC: việc con đã xong của người đó vẫn ẩn.
  assert.deepEqual(filterTreeTasks(d, { ...EMPTY_TREE_FILTER, pic: "u2" }).map((s) => [s.task.id, s.dimmed]), [["3", true]]);
});

test("lọc: việc chính không khớp nhưng việc con khớp → hiện mờ, chỉ việc con khớp; khớp chính → giữ đủ việc con", () => {
  const byPic = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, pic: "u2", showClosed: true });
  assert.deepEqual(byPic.map((s) => [s.task.id, s.dimmed, s.task.subtasks.length]), [["1", true, 1]]);
  const byQ = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, q: "viec 1", showClosed: true });
  assert.deepEqual(byQ.map((s) => [s.task.id, s.dimmed, s.task.subtasks.length]), [["1", false, 1]]);
  const byCode = filterTreeTasks(data, { ...EMPTY_TREE_FILTER, q: "ogs-1.1", showClosed: true });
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
  assert.equal(countWork(filterTreeTasks(data, { ...EMPTY_TREE_FILTER, showClosed: true })), 6);
  // Mặc định ẩn việc con đã xong (Banner) → 5.
  assert.equal(countWork(filterTreeTasks(data, EMPTY_TREE_FILTER)), 5);
});

test("Xóa lọc / mặc định; tháng hiện tại; người ở ô PIC gồm cả PIC việc con; bộ lọc lạ bị bỏ", () => {
  assert.equal(isTreeFiltered(EMPTY_TREE_FILTER), false);
  const defaults = { ...EMPTY_TREE_FILTER, ...monthRange("2026-02-10") };
  assert.deepEqual(monthRange("2026-02-10"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(isTreeFiltered(defaults, defaults), false);
  assert.equal(isTreeFiltered({ ...defaults, q: "x" }, defaults), true);
  assert.equal(isTreeFiltered({ ...defaults, showClosed: true }, defaults), true);
  assert.deepEqual(treePeople(data.tasks).map((p) => p.name), ["An", "Bình"]);
  assert.deepEqual(cleanTreeFilter({ status: "XX", source: "abc", from: "2026-13-40", q: 5, showClosed: "1" }), EMPTY_TREE_FILTER);
  assert.equal(cleanTreeFilter({ showClosed: true }).showClosed, true);
});

test("OGS-306: mặc định ẩn việc / việc con người xem đã lưu trữ; bật \"Hiện việc đã lưu trữ\" thì hiện lại", () => {
  const d: WorkTreeData = {
    ...data,
    tasks: [
      task("1", { archived: true }),
      task("2", {
        subtasks: [
          { id: "s1", code: "OGS-2.1", title: "Con 1", status: "TODO", assignee: an, due: null, archived: true },
          { id: "s2", code: "OGS-2.2", title: "Con 2", status: "TODO", assignee: an, due: null },
        ],
      }),
    ],
  };
  const def = filterTreeTasks(d, EMPTY_TREE_FILTER);
  assert.deepEqual(def.map((s) => [s.task.id, s.task.subtasks.map((x) => x.id)]), [["2", ["s2"]]]);
  const all = filterTreeTasks(d, { ...EMPTY_TREE_FILTER, showArchived: true });
  assert.deepEqual(all.map((s) => [s.task.id, s.task.subtasks.map((x) => x.id)]), [["1", []], ["2", ["s1", "s2"]]]);
  assert.equal(isTreeFiltered({ ...EMPTY_TREE_FILTER, showArchived: true }), true);
  assert.equal(cleanTreeFilter({ showArchived: true }).showArchived, true);
  assert.equal(cleanTreeFilter({ showArchived: "1" }).showArchived, false);
});

test("OGS-358: lọc Trạng thái (?status= từ Client 360) áp cả việc con; số việc khớp = việc chính khớp + việc con khớp", () => {
  const d: WorkTreeData = {
    ...data,
    tasks: [
      task("1", {
        status: "IN_PROGRESS",
        subtasks: [
          { id: "s1", code: "OGS-1.1", title: "Con làm", status: "IN_PROGRESS", assignee: an, due: null },
          { id: "s2", code: "OGS-1.2", title: "Con chưa", status: "TODO", assignee: an, due: null },
        ],
      }),
      task("2", { status: "TODO", subtasks: [{ id: "s3", code: "OGS-2.1", title: "Con làm", status: "IN_PROGRESS", assignee: binh, due: null }] }),
      task("3", { status: "IN_PROGRESS", archived: true }),
      task("4", { status: "DONE", subtasks: [{ id: "s4", code: "OGS-4.1", title: "Xong", status: "DONE", assignee: an, due: null }] }),
    ],
  };
  const shown = filterTreeTasks(d, { ...EMPTY_TREE_FILTER, status: "IN_PROGRESS" });
  assert.deepEqual(
    shown.map((s) => [s.task.id, s.dimmed, s.task.subtasks.map((x) => x.id)]),
    [
      ["1", false, ["s1"]],
      ["2", true, ["s3"]],
    ],
  );
  assert.equal(countMatched(shown), 3);
  const done = filterTreeTasks(d, { ...EMPTY_TREE_FILTER, status: "DONE" });
  assert.equal(countMatched(done), 2);
  // Lọc khác (PIC) vẫn giữ đủ việc con của việc chính khớp.
  assert.deepEqual(filterTreeTasks(d, { ...EMPTY_TREE_FILTER, pic: "u1" })[0].task.subtasks.map((x) => x.id), ["s1", "s2"]);
});
