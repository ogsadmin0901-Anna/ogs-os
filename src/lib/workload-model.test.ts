import { test } from "node:test";
import assert from "node:assert/strict";
import { completionMark } from "@/lib/ceo/ceo-tasks-model";
import {
  WORKLOAD_METRICS,
  formatOnTime,
  isOnTimeByOriginal,
  matchesWorkloadMetric,
  sortWorkloadTasks,
  summarizeWorkload,
  workloadTasks,
  workloadTeamUserIds,
  type WorkloadContext,
  type WorkloadFact,
  type WorkloadMember,
} from "@/lib/workload-model";
import {
  defaultWorkloadPeriod,
  shiftWorkloadPeriod,
  switchWorkloadPeriodKind,
  workloadPeriodFromParams,
  workloadPeriodLabel,
  workloadPeriodOf,
  writeWorkloadPeriodParams,
} from "@/lib/workload-period-model";

const day = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);
/** Thời điểm giờ VN "YYYY-MM-DD HH:mm". */
const vn = (s: string) => new Date(`${s.replace(" ", "T")}:00.000+07:00`);
const NOW = vn("2026-12-27 10:00");
const TODAY = "2026-12-27";

let seq = 0;
function fact(over: Partial<WorkloadFact>): WorkloadFact {
  seq += 1;
  return {
    id: `t${seq}`,
    status: "TODO",
    assigneeId: "u1",
    isPrivate: false,
    deadline: null,
    deadlineAt: null,
    originalDueDate: null,
    mark: null,
    ...over,
  };
}

const members: WorkloadMember[] = [
  { userId: "u1", name: "An", avatarUrl: null },
  { userId: "u2", name: "Bình", avatarUrl: null },
  { userId: "u3", name: "Chi", avatarUrl: null },
];
const ctxOf = (period = workloadPeriodOf("week", TODAY)): WorkloadContext => ({ members: new Set(members.map((m) => m.userId)), now: NOW, period });

// ---------- Kỳ ----------

test("kỳ: Tuần = T2 → CN giờ VN, mặc định tuần hiện tại; Tháng = tháng dương lịch", () => {
  assert.deepEqual(defaultWorkloadPeriod(TODAY), { kind: "week", start: "2026-12-21", end: "2026-12-27" });
  assert.deepEqual(workloadPeriodOf("week", "2026-12-21"), { kind: "week", start: "2026-12-21", end: "2026-12-27" });
  assert.deepEqual(workloadPeriodOf("month", "2026-02-14"), { kind: "month", start: "2026-02-01", end: "2026-02-28" });
  assert.deepEqual(workloadPeriodOf("month", "2028-02-14"), { kind: "month", start: "2028-02-01", end: "2028-02-29" });
});

test("kỳ: ‹ › lùi / tới đúng 1 tuần / 1 tháng (qua năm)", () => {
  const w = workloadPeriodOf("week", TODAY);
  assert.equal(shiftWorkloadPeriod(w, -1).start, "2026-12-14");
  assert.deepEqual(shiftWorkloadPeriod(w, 1), { kind: "week", start: "2026-12-28", end: "2027-01-03" });
  const m = workloadPeriodOf("month", TODAY);
  assert.deepEqual(shiftWorkloadPeriod(m, -1), { kind: "month", start: "2026-11-01", end: "2026-11-30" });
  assert.deepEqual(shiftWorkloadPeriod(m, 1), { kind: "month", start: "2027-01-01", end: "2027-01-31" });
  assert.deepEqual(shiftWorkloadPeriod(workloadPeriodOf("month", "2027-01-05"), -1), { kind: "month", start: "2026-12-01", end: "2026-12-31" });
});

test("kỳ: nhãn \"22–28/12/2026\", qua tháng / qua năm, Tháng = số tháng + năm", () => {
  assert.deepEqual(workloadPeriodLabel(workloadPeriodOf("week", "2026-12-22")), { kind: "week", text: "21–27/12/2026" });
  assert.deepEqual(workloadPeriodLabel(workloadPeriodOf("week", "2026-12-01")), { kind: "week", text: "30/11–06/12/2026" });
  assert.deepEqual(workloadPeriodLabel(workloadPeriodOf("week", "2026-12-30")), { kind: "week", text: "28/12/2026–03/01/2027" });
  assert.deepEqual(workloadPeriodLabel(workloadPeriodOf("month", "2026-12-30")), { kind: "month", month: 12, year: 2026 });
});

test("kỳ: đổi Tuần ↔ Tháng giữ mốc (kỳ chứa hôm nay → kỳ chứa hôm nay)", () => {
  assert.equal(switchWorkloadPeriodKind(workloadPeriodOf("week", TODAY), "month", TODAY).start, "2026-12-01");
  assert.equal(switchWorkloadPeriodKind(workloadPeriodOf("month", TODAY), "week", TODAY).start, "2026-12-21");
  assert.equal(switchWorkloadPeriodKind(workloadPeriodOf("month", "2026-10-10"), "week", TODAY).start, "2026-09-28");
});

test("kỳ: URL ?wlp=&wld= — đọc (lạ → tuần hiện tại), ghi (tuần hiện tại bỏ khoá, giữ tham số khác)", () => {
  const get = (q: string) => (name: string) => new URLSearchParams(q).get(name);
  assert.deepEqual(workloadPeriodFromParams(get(""), TODAY), defaultWorkloadPeriod(TODAY));
  assert.deepEqual(workloadPeriodFromParams(get("wlp=month&wld=2026-11-15"), TODAY), workloadPeriodOf("month", "2026-11-01"));
  assert.deepEqual(workloadPeriodFromParams(get("wlp=year&wld=2026-13-01"), TODAY), defaultWorkloadPeriod(TODAY));
  const base = new URLSearchParams("view=tasks&mode=workload&wlp=month&wld=2026-11-01");
  assert.equal(writeWorkloadPeriodParams(base, defaultWorkloadPeriod(TODAY), TODAY).toString(), "view=tasks&mode=workload");
  assert.equal(
    writeWorkloadPeriodParams(new URLSearchParams("view=tasks"), workloadPeriodOf("month", "2026-11-03"), TODAY).toString(),
    "view=tasks&wlp=month&wld=2026-11-01",
  );
});

// ---------- 4 số ----------

test("Đang mở = Chưa làm / Đang làm / Bị chặn; Chờ duyệt riêng; Huỷ, Riêng tư, người ngoài phạm vi, chưa giao không tính", () => {
  const ctx = ctxOf();
  for (const status of ["TODO", "IN_PROGRESS", "BLOCKED"]) assert.ok(matchesWorkloadMetric(fact({ status }), "open", ctx), status);
  for (const status of ["IN_REVIEW", "DONE", "CANCELLED"]) assert.ok(!matchesWorkloadMetric(fact({ status }), "open", ctx), status);
  assert.ok(matchesWorkloadMetric(fact({ status: "IN_REVIEW" }), "review", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ status: "IN_PROGRESS" }), "review", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ isPrivate: true }), "open", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ assigneeId: "agent1" }), "open", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ assigneeId: null }), "open", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ status: "IN_REVIEW", isPrivate: true }), "review", ctx));
});

test("Quá hạn = việc đang mở có Hạn hiện tại đã qua (chỉ ngày: trước hôm nay giờ VN; có giờ: đã qua giờ — như Việc của tôi)", () => {
  const ctx = ctxOf();
  assert.ok(matchesWorkloadMetric(fact({ deadline: day("2026-12-26") }), "overdue", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ deadline: day("2026-12-27") }), "overdue", ctx), "hạn hôm nay chưa quá");
  assert.ok(!matchesWorkloadMetric(fact({ deadline: null }), "overdue", ctx));
  assert.ok(matchesWorkloadMetric(fact({ deadline: day("2026-12-27"), deadlineAt: vn("2026-12-27 09:00") }), "overdue", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ deadline: day("2026-12-27"), deadlineAt: vn("2026-12-27 17:00") }), "overdue", ctx));
  // Chờ duyệt / Xong không vào Quá hạn.
  assert.ok(!matchesWorkloadMetric(fact({ status: "IN_REVIEW", deadline: day("2026-12-01") }), "overdue", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ status: "DONE", deadline: day("2026-12-01") }), "overdue", ctx));
  // Quá hạn dùng Hạn HIỆN TẠI, không dùng Deadline gốc.
  assert.ok(!matchesWorkloadMetric(fact({ deadline: day("2026-12-30"), originalDueDate: day("2026-12-01") }), "overdue", ctx));
});

test("AC3: Hạn 10/12 rồi sửa 20/12, xong 15/12 → kỳ chứa 10/12 tính TRỄ; kỳ chứa 20/12 không tính", () => {
  const f = fact({ status: "DONE", deadline: day("2026-12-20"), originalDueDate: day("2026-12-10"), mark: vn("2026-12-15 11:00") });
  const week10 = ctxOf(workloadPeriodOf("week", "2026-12-10"));
  assert.ok(matchesWorkloadMetric(f, "onTime", week10));
  assert.equal(isOnTimeByOriginal(f), false);
  const [row] = summarizeWorkload([members[0]], [f], week10);
  assert.equal(formatOnTime(row), "0% (0/1)");
  assert.ok(!matchesWorkloadMetric(f, "onTime", ctxOf(workloadPeriodOf("week", "2026-12-20"))));
});

test("% đúng hạn: mốc ≤ 23:59 VN của Deadline gốc; mốc = lúc nộp duyệt nếu có qua Chờ duyệt; không có Deadline gốc → không tính", () => {
  const changes = [
    { from: "IN_PROGRESS", to: "IN_REVIEW", at: vn("2026-12-10 23:30") },
    { from: "IN_REVIEW", to: "DONE", at: vn("2026-12-12 09:00") },
  ];
  const mark = completionMark("DONE", changes, null);
  const viaReview = fact({ status: "DONE", originalDueDate: day("2026-12-10"), mark });
  assert.ok(isOnTimeByOriginal(viaReview), "nộp duyệt trước 23:59 ngày hạn → đúng hạn");
  const lastMinute = fact({ status: "DONE", originalDueDate: day("2026-12-10"), mark: vn("2026-12-10 23:59") });
  assert.ok(isOnTimeByOriginal(lastMinute));
  const nextDay = fact({ status: "DONE", originalDueDate: day("2026-12-10"), mark: vn("2026-12-11 00:00") });
  assert.ok(!isOnTimeByOriginal(nextDay));
  const ctx = ctxOf(workloadPeriodOf("month", "2026-12-01"));
  assert.ok(!matchesWorkloadMetric(fact({ status: "DONE", originalDueDate: null, deadline: day("2026-12-10"), mark }), "onTime", ctx));
  assert.ok(!matchesWorkloadMetric(fact({ status: "IN_REVIEW", originalDueDate: day("2026-12-10") }), "onTime", ctx), "chỉ việc đã xong");
});

test("AC5: Tháng rồi ‹ → % theo Deadline gốc tháng trước, 3 số còn lại không đổi", () => {
  const facts = [
    fact({ status: "TODO", deadline: day("2026-12-01") }),
    fact({ status: "IN_REVIEW" }),
    fact({ status: "DONE", originalDueDate: day("2026-12-05"), mark: vn("2026-12-04 10:00") }),
    fact({ status: "DONE", originalDueDate: day("2026-11-05"), mark: vn("2026-11-07 10:00") }),
    fact({ status: "DONE", originalDueDate: day("2026-11-20"), mark: vn("2026-11-19 10:00") }),
  ];
  const dec = workloadPeriodOf("month", TODAY);
  const [d] = summarizeWorkload([members[0]], facts, ctxOf(dec));
  const [n] = summarizeWorkload([members[0]], facts, ctxOf(shiftWorkloadPeriod(dec, -1)));
  assert.deepEqual([d.open, d.overdue, d.review], [1, 1, 1]);
  assert.deepEqual([n.open, n.overdue, n.review], [1, 1, 1]);
  assert.equal(formatOnTime(d), "100% (1/1)");
  assert.equal(formatOnTime(n), "50% (1/2)");
});

test("bảng: mọi thành viên (kể cả 0 việc), xếp Đang mở giảm dần rồi tên; mẫu số 0 → \"—\"", () => {
  const facts = [fact({ assigneeId: "u2" }), fact({ assigneeId: "u2", status: "BLOCKED" }), fact({ assigneeId: "u3" })];
  const rows = summarizeWorkload(members, facts, ctxOf());
  assert.deepEqual(
    rows.map((r) => [r.userId, r.open]),
    [["u2", 2], ["u3", 1], ["u1", 0]],
  );
  assert.equal(formatOnTime(rows[2]), "—");
  assert.equal(rows[2].onTimePct, null);
  assert.equal(formatOnTime({ onTimeDone: 17, onTimeTotal: 20, onTimePct: 85 }), "85% (17/20)");
});

test("AC2: số của mỗi PIC = số việc trong danh sách mở ra từ số đó (cùng hàm lọc)", () => {
  const ctx = ctxOf(workloadPeriodOf("month", TODAY));
  const facts: WorkloadFact[] = [];
  const statuses = ["TODO", "IN_PROGRESS", "BLOCKED", "IN_REVIEW", "DONE", "CANCELLED"];
  const days = [null, "2026-11-30", "2026-12-10", "2026-12-27", "2027-01-02"];
  let i = 0;
  for (const assigneeId of ["u1", "u2", "u3", "agent1", null]) {
    for (const status of statuses) {
      for (const d of days) {
        i += 1;
        facts.push(
          fact({
            assigneeId,
            status,
            isPrivate: i % 7 === 0,
            deadline: d ? day(d) : null,
            originalDueDate: d ? day(d) : null,
            mark: status === "DONE" ? vn(i % 2 ? "2026-12-09 10:00" : "2026-12-28 10:00") : null,
          }),
        );
      }
    }
  }
  const rows = summarizeWorkload(members, facts, ctx);
  for (const row of rows) {
    for (const metric of WORKLOAD_METRICS) {
      const n = metric === "onTime" ? row.onTimeTotal : row[metric];
      assert.equal(workloadTasks(facts, row.userId, metric, ctx).length, n, `${row.userId} ${metric}`);
    }
    const onTimeList = workloadTasks(facts, row.userId, "onTime", ctx);
    assert.equal(onTimeList.filter((f) => isOnTimeByOriginal(f)).length, row.onTimeDone);
  }
});

test("danh sách: % xếp theo Deadline gốc, số khác theo Hạn hiện tại; chưa có hạn cuối", () => {
  const t = (code: string, deadline: string | null, originalDueDate: string | null) => ({ code, deadline, originalDueDate });
  const list = [t("C", null, "2026-12-01"), t("A", "2026-12-20", "2026-12-09"), t("B", "2026-12-05", null)];
  assert.deepEqual(sortWorkloadTasks(list, "open").map((x) => x.code), ["B", "A", "C"]);
  assert.deepEqual(sortWorkloadTasks(list, "onTime").map((x) => x.code), ["C", "A", "B"]);
});

// ---------- Thành viên Team ----------

test("thành viên Team: phòng tôi làm Trưởng phòng + phòng con, theo PHÒNG CHÍNH (kiêm nhiệm không tính), gồm tôi, bỏ người nghỉ", () => {
  const departments = [
    { id: "d1", parentId: null, headUserId: "boss" },
    { id: "d2", parentId: "d1", headUserId: "lead2" },
    { id: "d3", parentId: null, headUserId: "other" },
  ];
  const emp = (userId: string | null, departmentId: string | null, status = "ACTIVE", secondaryDepartmentIds: string[] = []) => ({
    userId,
    departmentId,
    status,
    secondaryDepartmentIds,
  });
  const employees = [
    emp("a", "d1"),
    emp("b", "d2"),
    emp("c", "d3", "ACTIVE", ["d1"]),
    emp("d", "d1", "RESIGNED"),
    emp(null, "d1"),
  ];
  assert.deepEqual(workloadTeamUserIds(departments, employees, "boss").sort(), ["a", "b", "boss"]);
  assert.deepEqual(workloadTeamUserIds(departments, employees, "lead2").sort(), ["b", "lead2"]);
  assert.deepEqual(workloadTeamUserIds(departments, employees, "a"), []);
});
