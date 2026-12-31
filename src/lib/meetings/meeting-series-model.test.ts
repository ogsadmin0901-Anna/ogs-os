import { test } from "node:test";
import assert from "node:assert/strict";
import {
  actionItemState,
  actionItemTaskDecision,
  crossesMidnight,
  MEETING_SERIES_MAX,
  MEETING_SERIES_MSG,
  reminderAt,
  reminderDue,
  reminderRecipients,
  reminderReset,
  reminderToDb,
  seriesDays,
  seriesEditError,
  seriesError,
  seriesLastAllowedDay,
  seriesOccurrences,
  sessionsInScope,
  syncEachOnce,
  timesOnDay,
} from "./meeting-series-model";
import { meetingAccess, meetingTimeError, editError, MEETING_MSG } from "./meeting-model";

// OGS-413 — Meeting PR2: luật họp lặp, nhắc trước, phạm vi sửa / hủy, việc cần làm → Task.

const at = (iso: string) => new Date(iso);

test("seriesDays: hằng ngày / hằng tuần (cùng thứ), tính cả 2 đầu", () => {
  assert.deepEqual(seriesDays("2027-01-04", "DAILY", "2027-01-07"), ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]);
  // AC3: hằng tuần, kết thúc sau 4 tuần → 5 buổi (buổi đầu + 4 tuần).
  assert.deepEqual(seriesDays("2027-01-04", "WEEKLY", "2027-02-01"), ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25", "2027-02-01"]);
  assert.deepEqual(seriesDays("2027-01-04", "WEEKLY", "2027-01-31"), ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]);
  assert.deepEqual(seriesDays("2027-01-04", "WEEKLY", "2027-01-03"), []);
});

test("seriesDays: hằng tháng ngày 31 — tháng không có ngày 31 bị bỏ qua", () => {
  assert.deepEqual(seriesDays("2027-01-31", "MONTHLY", "2027-08-31"), ["2027-01-31", "2027-03-31", "2027-05-31", "2027-07-31", "2027-08-31"]);
  // Ngày 29: tháng 2 năm không nhuận bỏ qua, năm nhuận có.
  assert.deepEqual(seriesDays("2027-01-29", "MONTHLY", "2027-03-29"), ["2027-01-29", "2027-03-29"]);
  assert.deepEqual(seriesDays("2028-01-29", "MONTHLY", "2028-03-29"), ["2028-01-29", "2028-02-29", "2028-03-29"]);
  // Qua năm mới.
  assert.deepEqual(seriesDays("2026-11-30", "MONTHLY", "2027-03-30"), ["2026-11-30", "2026-12-30", "2027-01-30", "2027-03-30"]);
});

test("seriesError: bắt buộc ngày kết thúc, sau buổi đầu, tối đa 1 năm và 100 buổi (AC5)", () => {
  assert.equal(seriesError("2027-01-04", "WEEKLY", null), "endRequired");
  assert.equal(seriesError("2027-01-04", "WEEKLY", ""), "endRequired");
  assert.equal(seriesError("2027-01-04", "WEEKLY", "2027-01-04"), "endBeforeStart");
  assert.equal(seriesError("2027-01-04", "WEEKLY", "2027-01-01"), "endBeforeStart");
  assert.equal(seriesError("2027-01-04", "WEEKLY", "2028-01-04"), null);
  assert.equal(seriesError("2027-01-04", "WEEKLY", "2028-01-05"), "tooFar");
  assert.equal(seriesError("2027-01-04", "MONTHLY", "2028-01-04"), null);
  // Hằng ngày: 100 buổi được, 101 buổi vượt.
  assert.equal(seriesError("2027-01-01", "DAILY", "2027-04-10"), null);
  assert.equal(seriesDays("2027-01-01", "DAILY", "2027-04-10").length, MEETING_SERIES_MAX);
  assert.equal(seriesError("2027-01-01", "DAILY", "2027-04-11"), "tooMany");
});

test("seriesLastAllowedDay: cùng ngày năm sau, 29/02 → 28/02", () => {
  assert.equal(seriesLastAllowedDay("2027-03-15"), "2028-03-15");
  assert.equal(seriesLastAllowedDay("2028-02-29"), "2029-02-28");
});

test("seriesDays dừng ở cap + 1 (không chạy vô hạn khi khoảng quá dài)", () => {
  assert.equal(seriesDays("2027-01-01", "DAILY", "2030-01-01").length, MEETING_SERIES_MAX + 1);
});

test("seriesOccurrences / timesOnDay: mỗi buổi giữ giờ trong ngày (giờ VN) và độ dài", () => {
  const first = { startAt: at("2027-01-04T02:00:00Z"), endAt: at("2027-01-04T02:30:00Z") }; // 09:00–09:30 VN
  const list = seriesOccurrences(first, "WEEKLY", "2027-01-18");
  assert.deepEqual(
    list.map((o) => [o.startAt.toISOString(), o.endAt.toISOString()]),
    [
      ["2027-01-04T02:00:00.000Z", "2027-01-04T02:30:00.000Z"],
      ["2027-01-11T02:00:00.000Z", "2027-01-11T02:30:00.000Z"],
      ["2027-01-18T02:00:00.000Z", "2027-01-18T02:30:00.000Z"],
    ],
  );
  // Sửa cả chuỗi: giờ mới 14:00–15:00 VN đặt vào ngày của buổi khác.
  const moved = timesOnDay({ startAt: at("2027-01-04T07:00:00Z"), endAt: at("2027-01-04T08:00:00Z") }, "2027-01-25");
  assert.equal(moved.startAt.toISOString(), "2027-01-25T07:00:00.000Z");
  assert.equal(moved.endAt.toISOString(), "2027-01-25T08:00:00.000Z");
});

test("meetingTimeError: chặn họp qua nửa đêm (giờ VN), cho giữ nguyên cuộc họp cũ khi không đổi giờ", () => {
  // 23:00 → 00:30 hôm sau (giờ VN).
  const start = at("2027-01-04T16:00:00Z");
  const end = at("2027-01-04T17:30:00Z");
  assert.equal(crossesMidnight(start, end), true);
  assert.equal(meetingTimeError(start, end), "overnight");
  assert.equal(meetingTimeError(start, end, { allowOvernight: true }), null);
  // 22:00 → 23:30 cùng ngày.
  assert.equal(meetingTimeError(at("2027-01-04T15:00:00Z"), at("2027-01-04T16:30:00Z")), null);
  assert.equal(meetingTimeError(at("2027-01-04T15:00:00Z"), at("2027-01-04T15:00:00Z")), "endBeforeStart");
});

test("sessionsInScope: Chỉ buổi này / Cả chuỗi = buổi này + buổi chưa bắt đầu còn Đã lên lịch (AC3)", () => {
  const now = at("2027-01-15T00:00:00Z");
  const s = (id: string, iso: string, status: "SCHEDULED" | "DONE" | "CANCELLED" = "SCHEDULED") => ({ id, startAt: at(iso), status });
  const siblings = [
    s("a", "2027-01-04T02:00:00Z", "DONE"),
    s("b", "2027-01-11T02:00:00Z"),
    s("c", "2027-01-18T02:00:00Z"),
    s("d", "2027-01-25T02:00:00Z", "CANCELLED"),
    s("e", "2027-02-01T02:00:00Z"),
  ];
  assert.deepEqual(sessionsInScope("one", siblings[2], siblings, now), ["c"]);
  assert.deepEqual(sessionsInScope("series", siblings[2], siblings, now), ["c", "e"]);
  // Mở từ buổi đã qua nhưng còn Đã lên lịch: buổi đó + buổi tương lai; buổi đã qua khác giữ nguyên.
  assert.deepEqual(sessionsInScope("series", siblings[1], siblings, now), ["b", "c", "e"]);
});

test("nhắc trước: mốc, tới hạn khi chưa bắt đầu, người nhận bỏ người Từ chối, đổi giờ → nhắc lại (AC6)", () => {
  const start = at("2027-01-04T02:00:00Z");
  assert.equal(reminderToDb(0), null);
  assert.equal(reminderToDb(null), null);
  assert.equal(reminderToDb(15), 15);
  assert.equal(reminderAt(start, null), null);
  assert.equal(reminderAt(start, 15)?.toISOString(), "2027-01-04T01:45:00.000Z");
  assert.equal(reminderDue(start, 15, at("2027-01-04T01:44:59Z")), false);
  assert.equal(reminderDue(start, 15, at("2027-01-04T01:45:00Z")), true);
  assert.equal(reminderDue(start, 15, at("2027-01-04T02:00:00Z")), false);
  assert.equal(reminderDue(start, null, at("2027-01-04T01:50:00Z")), false);
  assert.deepEqual(
    reminderRecipients("org", [
      { userId: "a", rsvp: "ACCEPTED" },
      { userId: "b", rsvp: "DECLINED" },
      { userId: "c", rsvp: "PENDING" },
      { userId: "org", rsvp: "ACCEPTED" },
    ]),
    ["org", "a", "c"],
  );
  assert.equal(reminderReset({ startAt: start, reminderMinutes: 15 }, { startAt: start, reminderMinutes: 15 }), false);
  assert.equal(reminderReset({ startAt: start, reminderMinutes: 15 }, { startAt: at("2027-01-04T03:00:00Z"), reminderMinutes: 15 }), true);
  assert.equal(reminderReset({ startAt: start, reminderMinutes: 15 }, { startAt: start, reminderMinutes: 30 }), true);
});

test("Tạo Task không trùng: đã có Task còn thấy → không tạo; chưa có / Task đã xoá mềm → tạo (AC2)", () => {
  assert.deepEqual(actionItemTaskDecision({ taskId: null, taskVisible: false }), { create: true });
  assert.deepEqual(actionItemTaskDecision({ taskId: "t1", taskVisible: true }), { create: false, taskId: "t1" });
  assert.deepEqual(actionItemTaskDecision({ taskId: "t1", taskVisible: false }), { create: true });
  assert.equal(actionItemState(null), "notCreated");
  assert.equal(actionItemState({ id: "t1" }), "created");
});

test("Tạo Task bấm 2 lần (giả lập khoá dòng): chỉ ra 1 Task cho mỗi việc cần làm", async () => {
  // Mô phỏng giao dịch có khoá dòng: 2 lần bấm chạy tuần tự trên cùng dòng, lần sau thấy task_id đã ghi.
  const rows = new Map<string, string | null>([
    ["i1", null],
    ["i2", null],
  ]);
  let tasks = 0;
  const press = async (itemId: string) => {
    const decision = actionItemTaskDecision({ taskId: rows.get(itemId) ?? null, taskVisible: !!rows.get(itemId) });
    if (!decision.create) return false;
    tasks += 1;
    rows.set(itemId, `t${tasks}`);
    return true;
  };
  for (const id of ["i1", "i1", "i2", "i2"]) await press(id);
  assert.equal(tasks, 2);
});

test("syncEachOnce: mỗi buổi gọi đồng bộ Google đúng 1 lần, lỗi 1 buổi không chặn buổi khác", async () => {
  const calls: string[] = [];
  const out = await syncEachOnce(["m1", "m2", "m1", "m3"], async (id) => {
    calls.push(id);
    if (id === "m2") throw new Error("google down");
    return "SYNCED";
  });
  assert.deepEqual(calls, ["m1", "m2", "m3"]);
  assert.equal(out.get("m1"), "SYNCED");
  assert.ok(out.get("m2") instanceof Error);
});

test("quyền: chỉ Chủ trì sửa / ghi biên bản / Tạo Task; người tham dự chỉ xem (AC7)", () => {
  const base = { organizerId: "org", attendeeIds: ["a"], status: "SCHEDULED" as const, isAdmin: false, spaceMember: false };
  const org = meetingAccess({ ...base, actorId: "org" });
  const att = meetingAccess({ ...base, actorId: "a" });
  assert.equal(org.canEditNotes, true);
  assert.equal(att.canEditNotes, false);
  assert.equal(att.canView, true);
  assert.equal(editError(att, "SCHEDULED"), MEETING_MSG.onlyOrganizer);
  // Đã hoàn thành: vẫn ghi biên bản được; đã hủy: không.
  assert.equal(meetingAccess({ ...base, actorId: "org", status: "DONE" }).canEditNotes, true);
  assert.equal(meetingAccess({ ...base, actorId: "org", status: "CANCELLED" }).canEditNotes, false);
  assert.equal(meetingAccess({ ...base, actorId: "org", readOnly: true }).canEditNotes, false);
});

test("Review OGS-413: sửa \"Cả chuỗi\" không đổi Chủ trì (tránh tách chuỗi); \"Chỉ buổi này\" thì được", () => {
  assert.equal(seriesEditError("series", "org", "org"), null);
  assert.equal(seriesEditError("series", "org", "b"), MEETING_SERIES_MSG.seriesOrganizer);
  assert.equal(seriesEditError("one", "org", "b"), null);
});
