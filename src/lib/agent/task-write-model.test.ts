import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentRepoRow } from "./repo-model";
import {
  ADOPT_UPDATE_FIELDS,
  isEpicTypeName,
  parseAdoptCreate,
  parseAdoptUpdate,
  parseCreateDiscovery,
  parseCreateTask,
  parseRepoKeys,
  parseUpdateTask,
  repoPickerView,
  TaskInputError,
  unusableRepoKeys,
} from "./task-write-model";

test("parseCreateTask: chuẩn hoá space, trạng thái, độ ưu tiên, việc cha, sprint", () => {
  const r = parseCreateTask({
    space: "exc", title: "  Thêm nút xuất Excel  ", type: "Story", status: "in progress", priority: "high",
    assignee: "binh.lt", parent: "exc-12", sprint: "current", description: "## Mục tiêu\n- a", deadline: "2026-11-20", points: 3,
  });
  assert.deepEqual(r, {
    space: "EXC", title: "Thêm nút xuất Excel", type: "Story", status: "IN_PROGRESS", priority: "HIGH", assignee: "binh.lt",
    parent: "EXC-12", sprint: { current: true }, descriptionMarkdown: "## Mục tiêu\n- a", deadline: "2026-11-20", points: 3,
  });
});

test("parseCreateTask: thiếu space / title → lỗi", () => {
  assert.throws(() => parseCreateTask({ title: "x" }), TaskInputError);
  assert.throws(() => parseCreateTask({ space: "EXC" }), TaskInputError);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "   " }), TaskInputError);
});

test("parseUpdateTask: null / rỗng = xoá giá trị; sprint none → Backlog; tên sprint giữ nguyên", () => {
  assert.deepEqual(parseUpdateTask({ assignee: null, parent: "", sprint: "none", deadline: null }), {
    assignee: null, parent: null, sprint: null, deadline: null,
  });
  assert.deepEqual(parseUpdateTask({ sprint: "Sprint 45" }), { sprint: { name: "Sprint 45" } });
});

test("parseUpdateTask: không có trường nào / trường lạ / sai kiểu → lỗi", () => {
  assert.throws(() => parseUpdateTask({}), /Không có trường nào/);
  assert.throws(() => parseUpdateTask({ spaceId: "x" }), /Không nhận trường: spaceId/);
  assert.throws(() => parseUpdateTask({ status: "DOING" }), TaskInputError);
  assert.throws(() => parseUpdateTask({ points: 1.5 }), TaskInputError);
  assert.throws(() => parseUpdateTask({ deadline: "20/11/2026" }), TaskInputError);
  assert.throws(() => parseUpdateTask({ parent: "EXC 12" }), TaskInputError);
  assert.throws(() => parseUpdateTask(["x"]), TaskInputError);
});

test("parseCreateTask: project → loại mặc định Epic; targets + labels đi kèm", () => {
  const r = parseCreateTask({ space: "exc", title: "Tăng người đăng ký", project: " p_123 ", targets: ["t1", "t2"], labels: [" giao-dien "] });
  assert.deepEqual(r, {
    space: "EXC", title: "Tăng người đăng ký", type: "Epic", project: "p_123", targets: ["t1", "t2"], labels: ["giao-dien"],
  });
  assert.equal(parseCreateTask({ space: "EXC", title: "x", project: "p1", type: "epic" }).type, "epic");
});

test("parseCreateTask: project chỉ cho Epic; targets khi tạo phải có project", () => {
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", project: "p1", type: "Story" }), /chỉ dùng khi tạo Epic/);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", targets: ["t1"] }), /chỉ dùng cùng "project"/);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", project: "" }), /id dự án/);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", project: { id: "p1" } }), /id dự án/);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", project: "a b" }), /id dự án/);
});

test("parseCreateTask: không có project → không tự thêm type / project", () => {
  const r = parseCreateTask({ space: "EXC", title: "US con", parent: "EXC-1", labels: ["giao-dien", "web"] });
  assert.deepEqual(r, { space: "EXC", title: "US con", parent: "EXC-1", labels: ["giao-dien", "web"] });
});

test("parseUpdateTask: targets / labels là trường sửa được; [] = xoá hết; project không nhận khi sửa", () => {
  assert.deepEqual(parseUpdateTask({ targets: [] }), { targets: [] });
  assert.deepEqual(parseUpdateTask({ labels: [] }), { labels: [] });
  assert.deepEqual(parseUpdateTask({ targets: ["t1"], labels: ["web"] }), { targets: ["t1"], labels: ["web"] });
  assert.throws(() => parseUpdateTask({ project: "p1" }), /Không nhận trường: project/);
});

test("parse labels: tối đa 10, 1–50 ký tự, không trùng, không phải nhãn ai:*", () => {
  assert.throws(() => parseUpdateTask({ labels: "giao-dien" }), /mảng/);
  assert.throws(() => parseUpdateTask({ labels: Array.from({ length: 11 }, (_, i) => `n${i}`) }), /tối đa 10/);
  assert.throws(() => parseUpdateTask({ labels: [""] }), /1–50/);
  assert.throws(() => parseUpdateTask({ labels: ["x".repeat(51)] }), /1–50/);
  assert.throws(() => parseUpdateTask({ labels: [3] }), /1–50/);
  assert.throws(() => parseUpdateTask({ labels: ["web", " web "] }), /lặp lại/);
  assert.throws(() => parseUpdateTask({ labels: ["ai:dang-code"] }), /POST \/tasks\/KEY-12\/state/);
  assert.throws(() => parseUpdateTask({ labels: ["AI:xong"] }), /nhãn dây chuyền/);
  assert.deepEqual(parseUpdateTask({ labels: ["x".repeat(50)] }), { labels: ["x".repeat(50)] });
});

test("parse targets: mảng id, tối đa 10, không trùng", () => {
  assert.throws(() => parseUpdateTask({ targets: "t1" }), /mảng/);
  assert.throws(() => parseUpdateTask({ targets: Array.from({ length: 11 }, (_, i) => `t${i}`) }), /tối đa 10/);
  assert.throws(() => parseUpdateTask({ targets: ["t1", "t1"] }), /lặp lại/);
  assert.throws(() => parseUpdateTask({ targets: [""] }), /id chỉ tiêu/);
  assert.throws(() => parseUpdateTask({ targets: [{ id: "t1" }] }), /id chỉ tiêu/);
});

test("isEpicTypeName: không phân biệt hoa thường", () => {
  assert.equal(isEpicTypeName("Epic"), true);
  assert.equal(isEpicTypeName(" EPIC "), true);
  assert.equal(isEpicTypeName("Story"), false);
});

test("parseRepoKeys: bỏ khoảng trắng, chữ thường, bỏ trùng (giữ thứ tự); [] = bỏ hết", () => {
  assert.deepEqual(parseRepoKeys([" Arena-BE ", "arena-qms", "arena-be"]), ["arena-be", "arena-qms"]);
  assert.deepEqual(parseRepoKeys([]), []);
  // trùng không tính vào giới hạn
  assert.deepEqual(parseRepoKeys(Array.from({ length: 25 }, () => "arena-qms")), ["arena-qms"]);
});

test("parseRepoKeys: không phải mảng / key sai dạng / quá 20 repo → lỗi nêu đúng key sai", () => {
  assert.throws(() => parseRepoKeys("arena-qms"), /mảng key repo/);
  assert.throws(() => parseRepoKeys(null), /mảng key repo/);
  assert.throws(() => parseRepoKeys(["arena-qms", "owner/repo", 3]), (err: unknown) => {
    assert.ok(err instanceof TaskInputError);
    assert.match(err.message, /"owner\/repo", number/);
    assert.doesNotMatch(err.message, /arena-qms/);
    return true;
  });
  assert.throws(() => parseRepoKeys([""]), /không hợp lệ/);
  assert.throws(() => parseRepoKeys(["-bad"]), /không hợp lệ/);
  assert.throws(() => parseRepoKeys(["x".repeat(61)]), /không hợp lệ/);
  assert.throws(() => parseRepoKeys(Array.from({ length: 21 }, (_, i) => `r${i}`)), /tối đa 20/);
  assert.deepEqual(parseRepoKeys(Array.from({ length: 20 }, (_, i) => `r${i}`)).length, 20);
});

test("parse repos: trường sửa / tạo được; key lạ vẫn bị chặn", () => {
  assert.deepEqual(parseUpdateTask({ repos: [] }), { repos: [] });
  assert.deepEqual(parseUpdateTask({ repos: ["Arena-QMS"], priority: "low" }), { repos: ["arena-qms"], priority: "LOW" });
  assert.deepEqual(parseCreateTask({ space: "exc", title: "x", repos: ["arena-be", "arena-qms"] }), {
    space: "EXC", title: "x", repos: ["arena-be", "arena-qms"],
  });
  assert.throws(() => parseUpdateTask({ repos: "arena-qms" }), TaskInputError);
  assert.throws(() => parseUpdateTask({ repoKeys: ["arena-qms"] }), /Không nhận trường: repoKeys/);
});

const repoRow = (key: string, over: Partial<AgentRepoRow> = {}): AgentRepoRow => ({
  key,
  githubRepo: `arena/${key}`,
  name: key.toUpperCase(),
  kind: "web",
  description: "",
  baseBranch: "develop",
  installCommands: "npm ci",
  checkCommands: "npm test",
  allowedDomains: [],
  preview: null,
  active: true,
  ...over,
});

test("unusableRepoKeys: key không có hoặc repo đã tắt, giữ thứ tự gửi lên", () => {
  const rows = [repoRow("arena-qms"), repoRow("arena-be", { active: false })];
  assert.deepEqual(unusableRepoKeys(["arena-x", "arena-qms", "arena-be"], rows), ["arena-x", "arena-be"]);
  assert.deepEqual(unusableRepoKeys(["arena-qms"], rows), []);
  assert.deepEqual(unusableRepoKeys([], []), []);
});

test("repoPickerView: chỉ repo đang dùng (key + tên + loại), bỏ repo đã chọn mà đã tắt", () => {
  const rows = [
    repoRow("arena-qms"),
    repoRow("arena-be", { kind: "backend" }),
    repoRow("arena-app", { kind: "flutter" }),
    repoRow("old", { active: false }),
  ];
  const view = repoPickerView(rows, ["old", "arena-app", "gone", "arena-app"]);
  assert.deepEqual(view.options, [
    { key: "arena-qms", name: "ARENA-QMS", kind: "web" },
    { key: "arena-be", name: "ARENA-BE", kind: "backend" },
    { key: "arena-app", name: "ARENA-APP", kind: "other" },
  ]);
  assert.deepEqual(view.selected, ["arena-app"]);
  // không lộ lệnh / GitHub cho người không phải ADMIN
  assert.ok(view.options.every((o) => Object.keys(o).join() === "key,name,kind"));
  // repo dùng chung: việc chưa chọn → không có gì được chọn sẵn
  assert.deepEqual(repoPickerView(rows, []).selected, []);
});

test("repoPickerView: không có repo đang dùng → rỗng hết (ẩn ô Repo)", () => {
  assert.deepEqual(repoPickerView([repoRow("old", { active: false })], ["old"]), { options: [], selected: [] });
  assert.deepEqual(repoPickerView([], []), { options: [], selected: [] });
});

// ---------- Mục Discovery do Agent PO tạo (discovery: true) ----------

test("parseCreateDiscovery: space + tiêu đề + mô tả + dự án tuỳ chọn", () => {
  const r = parseCreateDiscovery({ space: "exc", title: " Xuất báo cáo tuần ", description: "Khách hỏi", discovery: true, project: "proj_1" });
  assert.deepEqual(r, { space: "EXC", title: "Xuất báo cáo tuần", descriptionMarkdown: "Khách hỏi", project: "proj_1" });
  assert.deepEqual(parseCreateDiscovery({ space: "EXC", title: "x", discovery: true }), { space: "EXC", title: "x" });
});

test("parseCreateDiscovery: từ chối status / assignee / sprint / parent… (mục Discovery chưa vào làm, PO không tự quyết)", () => {
  for (const key of ["status", "assignee", "sprint", "parent", "points", "targets"]) {
    assert.throws(
      () => parseCreateDiscovery({ space: "EXC", title: "x", discovery: true, [key]: key === "targets" ? [] : "a" }),
      (err: unknown) => err instanceof TaskInputError && err.message.includes(key),
      key,
    );
  }
});

test("parseCreateDiscovery: loại Epic / thiếu tiêu đề / dự án sai dạng → lỗi", () => {
  assert.throws(() => parseCreateDiscovery({ space: "EXC", title: "x", discovery: true, type: "Epic" }), TaskInputError);
  assert.throws(() => parseCreateDiscovery({ space: "EXC", discovery: true }), TaskInputError);
  assert.throws(() => parseCreateDiscovery({ space: "EXC", title: "x", discovery: true, project: "có dấu cách" }), TaskInputError);
});

// ---------- adoptFor (đưa mục Discovery "Làm ngay" vào dự án) ----------

test("parseAdoptUpdate: chỉ nhận mô tả, Epic cha, người làm, hạn, repo + adoptFor là mã của chính việc", () => {
  const r = parseAdoptUpdate({ description: "## Spec", parent: "exc-3", assignee: "dev-bot", deadline: "2026-12-01", adoptFor: "exc-9" }, "EXC-9");
  assert.equal(r?.adoptFor, "EXC-9");
  assert.deepEqual(r?.fields, { descriptionMarkdown: "## Spec", parent: "EXC-3", assignee: "dev-bot", deadline: "2026-12-01" });
  assert.deepEqual([...ADOPT_UPDATE_FIELDS].sort(), ["assignee", "deadline", "description", "parent", "repos"]);
});

test("parseAdoptUpdate: adoptFor khác mã việc đang sửa → lỗi; trường ngoài danh sách → lỗi nêu tên", () => {
  assert.throws(() => parseAdoptUpdate({ parent: "EXC-3", adoptFor: "EXC-10" }, "EXC-9"), TaskInputError);
  assert.throws(
    () => parseAdoptUpdate({ parent: "EXC-3", sprint: "current", adoptFor: "EXC-9" }, "EXC-9"),
    (err: unknown) => err instanceof TaskInputError && err.message.includes("sprint"),
  );
  assert.throws(() => parseAdoptUpdate({ parent: null, adoptFor: "EXC-9" }, "EXC-9"), TaskInputError, "bỏ Epic cha không phải là nhận");
  assert.throws(() => parseAdoptUpdate({ assignee: null, adoptFor: "EXC-9" }, "EXC-9"), TaskInputError);
});

test("parseAdoptUpdate: không có adoptFor → null (đường sửa thường)", () => {
  assert.equal(parseAdoptUpdate({ title: "x" }, "EXC-9"), null);
});

test("parseAdoptCreate: Epic mới gắn dự án kèm adoptFor; thiếu project / loại khác Epic / có parent → lỗi", () => {
  const r = parseAdoptCreate({ space: "exc", title: "Báo cáo", type: "Epic", project: "p1", targets: ["t1"], adoptFor: "exc-9" });
  assert.equal(r?.adoptFor, "EXC-9");
  assert.equal(r?.input.project, "p1");
  assert.deepEqual(r?.input.targets, ["t1"]);
  assert.equal(parseAdoptCreate({ space: "EXC", title: "x" }), null);
  assert.throws(() => parseAdoptCreate({ space: "EXC", title: "x", adoptFor: "EXC-9" }), TaskInputError);
  assert.throws(() => parseAdoptCreate({ space: "EXC", title: "x", type: "Story", project: "p1", adoptFor: "EXC-9" }), TaskInputError);
  assert.throws(() => parseAdoptCreate({ space: "EXC", title: "x", project: "p1", sprint: "current", adoptFor: "EXC-9" }), TaskInputError);
  assert.throws(() => parseAdoptCreate({ space: "EXC", title: "x", project: "p1", adoptFor: "không phải mã" }), TaskInputError);
});

test("parseCreateTask / parseUpdateTask vẫn từ chối adoptFor / discovery (chỉ đường riêng nhận)", () => {
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", adoptFor: "EXC-9" }), TaskInputError);
  assert.throws(() => parseUpdateTask({ title: "x", adoptFor: "EXC-9" }), TaskInputError);
  assert.throws(() => parseCreateTask({ space: "EXC", title: "x", discovery: true }), TaskInputError);
});

test("manager (Người phụ trách): username / null nhận được ở tạo + sửa; sai kiểu → lỗi", () => {
  assert.equal(parseUpdateTask({ manager: "lan.nt" }).manager, "lan.nt");
  assert.equal(parseUpdateTask({ manager: null }).manager, null);
  assert.equal(parseCreateTask({ space: "exc", title: "T", manager: "lan.nt" }).manager, "lan.nt");
  assert.throws(() => parseUpdateTask({ manager: 3 }), TaskInputError);
});

test("planState: PATCH chỉ nhận \"da-bo\" (PO bỏ việc mình đề xuất); tạo việc không nhận", () => {
  assert.deepEqual(parseUpdateTask({ planState: "da-bo" }), { planState: "da-bo" });
  assert.deepEqual(parseUpdateTask({ planState: " da-bo ", title: "X" }), { planState: "da-bo", title: "X" });
  for (const v of ["da-duyet", "de-xuat", "can-sua", "", null, 1]) {
    assert.throws(() => parseUpdateTask({ planState: v }), /da-bo/, String(v));
  }
  assert.throws(() => parseCreateTask({ space: "EXC", title: "A", planState: "da-bo" }), /planState/);
});
