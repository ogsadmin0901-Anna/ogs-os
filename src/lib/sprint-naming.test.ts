// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/sprint-naming.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  incrementSprintName,
  sprintStartState,
  latestSprint,
  nextSprintDates,
  shiftEndDate,
  sprintYmd,
  suggestNextSprint,
  type SprintLike,
} from "./sprint-naming";

/** Sprint lưu như createSprint: Date UTC-midnight của ngày lịch. */
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const sprint = (name: string, start: string | null, end: string | null, createdAt = "2026-11-01T03:00:00Z"): SprintLike => ({
  name,
  startDate: start ? day(start) : null,
  endDate: end ? day(end) : null,
  createdAt: new Date(createdAt),
});

// Dữ liệu thật của owner: T2 → T7 hằng tuần, tên T.<tháng>-<số>.
const OWNER_SPRINTS = [
  sprint("T.12-01", "2026-11-30", "2026-12-05", "2026-11-20T02:00:00Z"),
  sprint("T.12-2", "2026-12-07", "2026-12-12", "2026-11-20T02:01:00Z"),
  sprint("T.12-3", "2026-12-14", "2026-12-19", "2026-11-20T02:02:00Z"),
  sprint("T.12-4", "2026-12-21", "2026-12-26", "2026-11-20T02:03:00Z"),
];

test("incrementSprintName tăng số cuối, giữ số 0 đứng đầu", () => {
  assert.equal(incrementSprintName("T.12-01"), "T.12-02");
  assert.equal(incrementSprintName("T.12-09"), "T.12-10");
  assert.equal(incrementSprintName("T.12-4"), "T.12-5");
  assert.equal(incrementSprintName("Sprint 9"), "Sprint 10");
  assert.equal(incrementSprintName("Sprint 99"), "Sprint 100");
  assert.equal(incrementSprintName("S-007"), "S-008");
  assert.equal(incrementSprintName("Sprint 3 — Feature X"), "Sprint 4 — Feature X");
  assert.equal(incrementSprintName("v1.2.3"), "v1.2.4");
  assert.equal(incrementSprintName("Sprint 12345678901234567899"), "Sprint 12345678901234567900");
});

test("incrementSprintName: không có số → thêm ' 2'; rỗng → ''", () => {
  assert.equal(incrementSprintName("Sprint"), "Sprint 2");
  assert.equal(incrementSprintName("  Khởi động  "), "Khởi động 2");
  assert.equal(incrementSprintName("   "), "");
});

test("sprintYmd đọc Date UTC-midnight / chuỗi ISO, bỏ giá trị hỏng", () => {
  assert.equal(sprintYmd(day("2026-12-21")), "2026-12-21");
  assert.equal(sprintYmd("2026-12-21T00:00:00.000Z"), "2026-12-21");
  assert.equal(sprintYmd("2026-12-21"), "2026-12-21");
  assert.equal(sprintYmd(null), null);
  assert.equal(sprintYmd("không phải ngày"), null);
});

test("latestSprint: ngày bắt đầu muộn nhất, không có ngày → theo createdAt", () => {
  const shuffled = [OWNER_SPRINTS[2], OWNER_SPRINTS[3], OWNER_SPRINTS[0], OWNER_SPRINTS[1]];
  assert.equal(latestSprint(shuffled)?.name, "T.12-4");
  assert.equal(latestSprint<SprintLike>([]), null);

  const undated = [sprint("Sprint 1", null, null, "2026-10-01T00:00:00Z"), sprint("Sprint 2", null, null, "2026-10-02T00:00:00Z")];
  assert.equal(latestSprint(undated)?.name, "Sprint 2");
  // Sprint chưa có ngày nhưng tạo SAU ngày bắt đầu của sprint có ngày → là sprint cuối.
  assert.equal(latestSprint([sprint("A 1", "2026-10-05", "2026-10-10"), sprint("B 7", null, null, "2026-10-20T00:00:00Z")])?.name, "B 7");
});

test("latestSprint: hoà ngày bắt đầu → createdAt muộn hơn, rồi tới sprint đứng sau", () => {
  const early = sprint("X 1", "2026-12-07", "2026-12-12", "2026-11-01T00:00:00Z");
  const late = sprint("X 2", "2026-12-07", "2026-12-12", "2026-11-02T00:00:00Z");
  assert.equal(latestSprint([late, early])?.name, "X 2");
  const noCreated = [{ name: "Y 1", startDate: null, endDate: null }, { name: "Y 2", startDate: null, endDate: null }];
  assert.equal(latestSprint(noCreated)?.name, "Y 2");
});

test("nextSprintDates: cùng thứ bắt đầu, ngay sau ngày kết thúc, giữ số ngày", () => {
  assert.deepEqual(nextSprintDates("2026-12-21", "2026-12-26"), { startDate: "2026-12-28", endDate: "2027-01-02" });
  assert.deepEqual(nextSprintDates("2026-11-30", "2026-12-05"), { startDate: "2026-12-07", endDate: "2026-12-12" });
  // 2 tuần: T2 7/12 → T6 18/12 → T2 21/12 → T6 1/1.
  assert.deepEqual(nextSprintDates("2026-12-07", "2026-12-18"), { startDate: "2026-12-21", endDate: "2027-01-01" });
  // Sprint 1 ngày → cùng thứ tuần sau.
  assert.deepEqual(nextSprintDates("2026-12-07", "2026-12-07"), { startDate: "2026-12-14", endDate: "2026-12-14" });
  // T2 → CN (7 ngày) → nối liền T2 kế.
  assert.deepEqual(nextSprintDates("2026-12-07", "2026-12-13"), { startDate: "2026-12-14", endDate: "2026-12-20" });
  // Dữ liệu ngược (kết thúc trước bắt đầu) → coi như 1 ngày.
  assert.deepEqual(nextSprintDates("2026-12-07", "2026-12-01"), { startDate: "2026-12-14", endDate: "2026-12-14" });
});

test("suggestNextSprint với dữ liệu owner: T.12-4 → T.12-5, 28/12 → 2/1", () => {
  assert.deepEqual(suggestNextSprint(OWNER_SPRINTS), { name: "T.12-5", startDate: "2026-12-28", endDate: "2027-01-02" });
  assert.deepEqual(suggestNextSprint([OWNER_SPRINTS[0]]), { name: "T.12-02", startDate: "2026-12-07", endDate: "2026-12-12" });
});

test("suggestNextSprint: chưa có sprint → null; sprint cuối chưa có ngày → không gợi ý ngày", () => {
  assert.equal(suggestNextSprint([]), null);
  assert.deepEqual(suggestNextSprint([sprint("Sprint 3", null, null)]), { name: "Sprint 4", startDate: null, endDate: null });
  assert.deepEqual(suggestNextSprint([sprint("Sprint 3", "2026-12-07", null)]), { name: "Sprint 4", startDate: null, endDate: null });
});

test("suggestNextSprint bỏ qua tên đã có (không phân biệt hoa thường)", () => {
  // T.12-5 tạo trước (chưa có ngày) → sprint cuối theo ngày là T.12-4, gợi ý nhảy qua T.12-5.
  const withUndated = [...OWNER_SPRINTS, sprint("t.12-5", null, null, "2026-11-25T00:00:00Z")];
  assert.deepEqual(suggestNextSprint(withUndated), { name: "T.12-6", startDate: "2026-12-28", endDate: "2027-01-02" });
  assert.equal(suggestNextSprint([sprint("Sprint", null, null), sprint("Sprint 2", null, null, "2026-10-01T00:00:00Z")])?.name, "Sprint 3");
});

test("suggestNextSprint nhận ngày dạng chuỗi ISO (dữ liệu qua JSON)", () => {
  const fromJson: SprintLike[] = [{ name: "Sprint 7", startDate: "2026-12-14T00:00:00.000Z", endDate: "2026-12-25T00:00:00.000Z", createdAt: "2026-12-01T00:00:00.000Z" }];
  assert.deepEqual(suggestNextSprint(fromJson), { name: "Sprint 8", startDate: "2026-12-28", endDate: "2027-01-08" });
});

test("shiftEndDate dời ngày kết thúc theo ngày bắt đầu, giữ số ngày", () => {
  assert.equal(shiftEndDate("2026-12-28", "2027-01-02", "2027-01-04"), "2027-01-09");
  assert.equal(shiftEndDate("2026-12-28", "2027-01-02", "2026-12-21"), "2026-12-26");
  assert.equal(shiftEndDate("", "2027-01-02", "2027-01-04"), "2027-01-02");
  assert.equal(shiftEndDate("2026-12-28", "", "2027-01-04"), "");
  assert.equal(shiftEndDate("2026-12-28", "2027-01-02", ""), "2027-01-02");
  assert.equal(shiftEndDate("2026-12-28", "2026-12-20", "2027-01-04"), "2026-12-20");
});

test("Start sprint: chỉ sprint PLANNING trên cùng; có sprint ACTIVE → running", () => {
  const list = [
    { id: "a", status: "PLANNING" },
    { id: "b", status: "PLANNING" },
    { id: "c", status: "PLANNING" },
  ];
  assert.deepEqual(sprintStartState(list), { next: list[0], running: null });
  const withActive = [{ id: "x", status: "ACTIVE" }, ...list];
  assert.deepEqual(sprintStartState(withActive), { next: list[0], running: withActive[0] });
  assert.deepEqual(sprintStartState([]), { next: null, running: null });
});
