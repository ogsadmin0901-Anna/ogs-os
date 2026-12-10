import { test } from "node:test";
import assert from "node:assert/strict";
import {
  idByNameKey,
  jobTitleChoices,
  missingSeedNames,
  SEED_DEPARTMENTS,
  SEED_EMPLOYEE_TYPES,
  SEED_JOB_TITLES,
  SEED_LEVELS,
} from "./hr-model";
import { employeeTypeLabel, HR_TEXT, hrText } from "./hr-i18n";

// OGS-89: danh mục chuẩn + ô Chức danh lọc theo phòng + chữ song ngữ phần mới.

test("danh mục chuẩn đúng spec mục 4", () => {
  assert.deepEqual([...SEED_DEPARTMENTS], [
    "BOD",
    "FIN",
    "HR & Admin",
    "Business Development",
    "Commercial Operation",
    "Growth Solution",
    "Global Commerce",
  ]);
  assert.deepEqual([...SEED_LEVELS], ["C-level", "Head", "Manager", "Lead", "Senior", "Executive", "Junior", "Intern"]);
  assert.deepEqual([...SEED_EMPLOYEE_TYPES], ["Full time", "Founder", "Freelancer", "Internship"]);
  assert.deepEqual(Object.keys(SEED_JOB_TITLES), [...SEED_DEPARTMENTS]);
  assert.equal(Object.values(SEED_JOB_TITLES).flat().length, 20);
  assert.deepEqual(SEED_JOB_TITLES["Growth Solution"], ["Performance Media Executive", "Content/Creative Executive", "Data Analyst"]);
  assert.deepEqual(SEED_JOB_TITLES["Global Commerce"], ["Cross-border Manager", "Cross-border Executive"]);
});

test("missingSeedNames: chỉ thêm giá trị còn thiếu, so tên không phân biệt hoa thường, giữ vị trí gốc", () => {
  assert.deepEqual(missingSeedNames([], ["A", "B"]), [
    { name: "A", index: 0 },
    { name: "B", index: 1 },
  ]);
  // HR đã tạo "fin" (chữ thường) và " Growth  solution " → không thêm lại.
  assert.deepEqual(
    missingSeedNames(["fin", " Growth  solution "], [...SEED_DEPARTMENTS]).map((x) => x.name),
    ["BOD", "HR & Admin", "Business Development", "Commercial Operation", "Global Commerce"],
  );
  // Chạy lần 2 sau khi đã thêm đủ → không còn gì.
  assert.deepEqual(missingSeedNames([...SEED_LEVELS], [...SEED_LEVELS]), []);
  // Trùng trong chính danh sách nạp → 1 lần.
  assert.deepEqual(missingSeedNames([], ["X", "x"]), [{ name: "X", index: 0 }]);
  assert.equal(missingSeedNames(["Founder"], ["CEO", "Founder"]).length, 1);
});

test("idByNameKey: ưu tiên mục đang dùng khi trùng tên", () => {
  const map = idByNameKey([
    { id: "old", name: "FIN", isActive: false },
    { id: "new", name: "fin", isActive: true },
    { id: "bod", name: "BOD" },
  ]);
  assert.equal(map.get("fin"), "new");
  assert.equal(map.get("bod"), "bod");
});

const titles = [
  { id: "pm", isActive: true, departmentId: "growth" },
  { id: "content", isActive: true, departmentId: "growth" },
  { id: "data", isActive: true, departmentId: "growth" },
  { id: "ceo", isActive: true, departmentId: "bod" },
  { id: "legacy", isActive: true, departmentId: null },
  { id: "stopped", isActive: false, departmentId: "growth" },
];

test("jobTitleChoices: chọn phòng Growth → 3 chức danh của phòng; Xem tất cả → mọi chức danh đang dùng (AC2)", () => {
  const filtered = jobTitleChoices(titles, { departmentId: "growth", showAll: false, keepId: null, selectedId: null });
  assert.deepEqual(filtered.items.map((t) => t.id), ["pm", "content", "data"]);
  assert.equal(filtered.filtered, true);
  assert.equal(filtered.hiddenCount, 2);
  const all = jobTitleChoices(titles, { departmentId: "growth", showAll: true, keepId: null, selectedId: null });
  assert.deepEqual(all.items.map((t) => t.id), ["pm", "content", "data", "ceo", "legacy"]);
  assert.equal(all.filtered, false);
});

test("jobTitleChoices: chưa chọn phòng → tất cả; chức danh đang chọn khác phòng vẫn hiện; mục ngừng chỉ hiện khi hồ sơ giữ", () => {
  assert.equal(jobTitleChoices(titles, { departmentId: null, showAll: false, keepId: null, selectedId: null }).items.length, 5);
  const keepOther = jobTitleChoices(titles, { departmentId: "growth", showAll: false, keepId: null, selectedId: "ceo" });
  assert.deepEqual(keepOther.items.map((t) => t.id), ["pm", "content", "data", "ceo"]);
  const keepStopped = jobTitleChoices(titles, { departmentId: "growth", showAll: false, keepId: "stopped", selectedId: "stopped" });
  assert.ok(keepStopped.items.some((t) => t.id === "stopped"));
  // Phòng mới chưa có chức danh (AC4 trước khi Admin thêm) → rỗng, chức danh chưa gắn phòng chỉ hiện ở "Xem tất cả".
  const empty = jobTitleChoices(titles, { departmentId: "fin", showAll: false, keepId: null, selectedId: null });
  assert.deepEqual(empty.items, []);
  // Admin thêm chức danh mới gắn phòng FIN → hiện ngay (AC4).
  const added = jobTitleChoices([...titles, { id: "acc", isActive: true, departmentId: "fin" }], {
    departmentId: "fin",
    showAll: false,
    keepId: null,
    selectedId: null,
  });
  assert.deepEqual(added.items.map((t) => t.id), ["acc"]);
});

test("hr-i18n: khoá VI / EN khớp; tên 4 loại nhân sự theo ngôn ngữ, tên tự đặt giữ nguyên", () => {
  assert.deepEqual(Object.keys(HR_TEXT.en).sort(), Object.keys(HR_TEXT.vi).sort());
  for (const name of SEED_EMPLOYEE_TYPES) {
    assert.equal(employeeTypeLabel(name, "en"), name);
    assert.notEqual(employeeTypeLabel(name, "vi"), "");
  }
  assert.equal(employeeTypeLabel("full TIME", "vi"), "Toàn thời gian");
  assert.equal(employeeTypeLabel("Part time", "vi"), "Part time");
  assert.equal(hrText("en")("showAllTitlesCount", { count: 3 }), "Show all job titles (3 more)");
  assert.equal(hrText("vi")("employeeType"), "Loại nhân sự");
});
