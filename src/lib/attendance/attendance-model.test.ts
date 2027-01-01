import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import {
  AttendanceError,
  DEFAULT_LATE_CONFIG,
  attendanceButtons,
  attendanceErrorCodeOf,
  attendanceStateOf,
  compareMonth,
  countLateCheckIns,
  decideCheckIn,
  decideCheckOut,
  isLateCheckIn,
  lateConfigFromEnv,
  monthBounds,
  monthKey,
  msUntilNextVnDay,
  parseGraceMinutes,
  parseMonthParam,
  parseShiftStart,
  shiftMonth,
  splitMinutes,
  toAttendanceDayApi,
  toAttendanceTodayApi,
  vnClock,
  workDateOf,
  workedMinutes,
} from "./attendance-model";
import { checkIn, checkOut, findToday, listMonth } from "./attendance-store";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
/** Giờ VN "YYYY-MM-DD HH:MM" → thời điểm (UTC+7). */
const vn = (s: string) => new Date(`${s.replace(" ", "T")}:00+07:00`);

// ---------- Luật IN / OUT (spec mục 5) ----------

test("trạng thái: chưa có dòng = Chưa chấm, có IN chưa OUT = Đã IN, có OUT = Đã đủ", () => {
  assert.equal(attendanceStateOf(null), "none");
  assert.equal(attendanceStateOf({ checkOutAt: null }), "in");
  assert.equal(attendanceStateOf({ checkOutAt: new Date() }), "done");
});

test("bảng mục 5: Check IN / Check OUT theo trạng thái", () => {
  assert.deepEqual(decideCheckIn(null), { ok: true });
  assert.deepEqual(decideCheckIn({ checkOutAt: null }), { ok: false, error: "already_checked_in" });
  assert.deepEqual(decideCheckIn({ checkOutAt: new Date() }), { ok: false, error: "already_checked_in" });
  assert.deepEqual(decideCheckOut(null), { ok: false, error: "not_checked_in" });
  assert.deepEqual(decideCheckOut({ checkOutAt: null }), { ok: true });
  assert.deepEqual(decideCheckOut({ checkOutAt: new Date() }), { ok: false, error: "already_checked_out" });
});

test("nút bấm được theo trạng thái (nút còn lại làm mờ)", () => {
  assert.deepEqual(attendanceButtons("none"), { checkIn: true, checkOut: false });
  assert.deepEqual(attendanceButtons("in"), { checkIn: false, checkOut: true });
  assert.deepEqual(attendanceButtons("done"), { checkIn: false, checkOut: false });
});

test("ngày công theo giờ VN 00:00–23:59, không theo múi giờ máy chủ", () => {
  assert.equal(workDateOf(vn("2026-12-21 00:00")).toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(workDateOf(vn("2026-12-21 23:59")).toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(workDateOf(vn("2026-12-22 00:05")).toISOString(), "2026-12-22T00:00:00.000Z");
  // 06:30 sáng VN = 23:30 UTC hôm trước → vẫn là ngày VN.
  assert.equal(workDateOf(new Date("2026-12-20T23:30:00Z")).toISOString(), "2026-12-21T00:00:00.000Z");
});

test("sang ngày mới: tính đúng thời gian tới 00:00 giờ VN", () => {
  assert.equal(msUntilNextVnDay(vn("2026-12-21 23:00")), 60 * 60 * 1000);
  assert.equal(msUntilNextVnDay(vn("2026-12-31 23:59")), 60 * 1000);
  assert.equal(msUntilNextVnDay(vn("2026-12-22 00:00")), 24 * 60 * 60 * 1000);
});

// ---------- Tháng ----------

test("?month: trống = tháng này (giờ VN); YYYY-MM hợp lệ; sai dạng / ngoài khoảng → null", () => {
  const now = vn("2027-01-01 00:30"); // UTC vẫn là 31/12/2026
  assert.deepEqual(parseMonthParam(null, now), { year: 2027, month: 1 });
  assert.deepEqual(parseMonthParam("", now), { year: 2027, month: 1 });
  assert.deepEqual(parseMonthParam("2026-12", now), { year: 2026, month: 12 });
  for (const bad of ["2026-13", "2026-1", "26-12", "2026/12", "abc", "1999-12", "2101-01", "2026-12-01"]) assert.equal(parseMonthParam(bad, now), null, bad);
});

test("đổi tháng + khoảng ngày của tháng", () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  assert.equal(monthKey({ year: 2026, month: 3 }), "2026-03");
  assert.ok(compareMonth({ year: 2026, month: 12 }, { year: 2027, month: 1 }) < 0);
  const b = monthBounds({ year: 2026, month: 12 });
  assert.equal(b.gte.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(b.lt.toISOString(), "2027-01-01T00:00:00.000Z");
});

// ---------- Giờ / dữ liệu API ----------

test("tổng giờ = OUT − IN, chỉ khi có đủ IN và OUT; giờ hiển thị theo giờ VN", () => {
  assert.equal(workedMinutes(vn("2026-12-21 08:30"), vn("2026-12-21 17:45")), 555);
  assert.equal(workedMinutes(vn("2026-12-21 08:30"), null), null);
  assert.deepEqual(splitMinutes(555), { hours: 9, minutes: 15 });
  assert.equal(vnClock("2026-12-21T01:30:00.000Z"), "08:30");
  assert.equal(vnClock(null), null);
});

test("API: hôm nay luôn có ngày + trạng thái; dòng lịch sử OUT trống → null, không tính tổng giờ", () => {
  const now = vn("2026-12-21 09:00");
  assert.deepEqual(toAttendanceTodayApi(null, now), {
    work_date: "2026-12-21",
    state: "none",
    check_in_at: null,
    check_out_at: null,
    worked_minutes: null,
  });
  const row = { workDate: new Date("2026-12-20T00:00:00Z"), checkInAt: vn("2026-12-20 23:00"), checkOutAt: null };
  assert.deepEqual(toAttendanceDayApi(row, DEFAULT_LATE_CONFIG), {
    work_date: "2026-12-20",
    check_in_at: "2026-12-20T16:00:00.000Z",
    check_out_at: null,
    worked_minutes: null,
    late: true,
  });
  assert.equal(attendanceErrorCodeOf("not_checked_in"), "not_checked_in");
  assert.equal(attendanceErrorCodeOf("drop table"), null);
});

// ---------- Vào trễ (OGS-193) ----------

test("OGS-193 AC5: mặc định 09:00 + 30 phút — IN 09:30 không trễ, 09:31 trễ; lịch sử có cờ late", () => {
  assert.deepEqual({ ...DEFAULT_LATE_CONFIG }, { shiftStartMin: 540, graceMinutes: 30 });
  const cfg = lateConfigFromEnv({});
  assert.deepEqual(cfg, { shiftStartMin: 540, graceMinutes: 30 });
  assert.equal(isLateCheckIn(vn("2026-12-21 09:30"), cfg), false);
  assert.equal(isLateCheckIn(new Date("2026-12-21T09:30:59+07:00"), cfg), false, "so theo phút như giờ hiện trên màn");
  assert.equal(isLateCheckIn(vn("2026-12-21 09:31"), cfg), true);
  assert.equal(isLateCheckIn(vn("2026-12-21 07:45"), cfg), false);
  assert.equal(isLateCheckIn(vn("2026-12-21 23:59"), cfg), true);
  // Không phụ thuộc timezone máy chủ: 09:31 VN = 02:31 UTC.
  assert.equal(isLateCheckIn(new Date("2026-12-21T02:31:00Z"), cfg), true);
  const late = { workDate: new Date("2026-12-21T00:00:00Z"), checkInAt: vn("2026-12-21 09:31"), checkOutAt: vn("2026-12-21 18:00") };
  assert.equal(toAttendanceDayApi(late, cfg).late, true);
  assert.equal(toAttendanceDayApi({ ...late, checkInAt: vn("2026-12-21 09:30") }, cfg).late, false);
});

test("OGS-193 AC5: ATTENDANCE_SHIFT_START=08:30 → IN 09:01 là vào trễ; ngưỡng cấu hình được", () => {
  const cfg = lateConfigFromEnv({ ATTENDANCE_SHIFT_START: "08:30" });
  assert.deepEqual(cfg, { shiftStartMin: 510, graceMinutes: 30 });
  assert.equal(isLateCheckIn(vn("2026-12-21 09:00"), cfg), false);
  assert.equal(isLateCheckIn(vn("2026-12-21 09:01"), cfg), true);
  const strict = lateConfigFromEnv({ ATTENDANCE_SHIFT_START: "09:00", ATTENDANCE_LATE_GRACE_MINUTES: "0" });
  assert.equal(isLateCheckIn(vn("2026-12-21 09:00"), strict), false);
  assert.equal(isLateCheckIn(vn("2026-12-21 09:01"), strict), true);
  assert.deepEqual(lateConfigFromEnv({ ATTENDANCE_SHIFT_START: " 8:15 ", ATTENDANCE_LATE_GRACE_MINUTES: " 45 " }), { shiftStartMin: 495, graceMinutes: 45 });
});

test("OGS-193: biến thiếu / sai → số mặc định của từng biến", () => {
  for (const bad of ["", "9", "24:00", "09:60", "9h", "09:00:00", "-1:00"]) assert.equal(parseShiftStart(bad), null, bad);
  for (const bad of ["", "-5", "1.5", "abc", "1440", "99999"]) assert.equal(parseGraceMinutes(bad), null, bad);
  assert.equal(parseShiftStart(undefined), null);
  assert.equal(parseGraceMinutes(null), null);
  assert.deepEqual(lateConfigFromEnv({ ATTENDANCE_SHIFT_START: "xx", ATTENDANCE_LATE_GRACE_MINUTES: "15" }), { shiftStartMin: 540, graceMinutes: 15 });
  assert.deepEqual(lateConfigFromEnv({ ATTENDANCE_SHIFT_START: "08:00", ATTENDANCE_LATE_GRACE_MINUTES: "-1" }), { shiftStartMin: 480, graceMinutes: 30 });
});

test("OGS-193: đếm vào trễ — mỗi dòng (1 ngày công) tối đa 1 lần; không có dòng → 0", () => {
  const cfg = lateConfigFromEnv({});
  const rows = ["2026-12-01 09:31", "2026-12-02 09:30", "2026-12-03 10:00", "2026-12-06 11:00"].map((s) => ({ checkInAt: vn(s) }));
  assert.equal(countLateCheckIns(rows, cfg), 3, "T7 / CN vẫn tính (chưa có lịch ca)");
  assert.equal(countLateCheckIns([], cfg), 0);
});

test("OGS-193: số mặc định 09:00 / 30 chỉ khai 1 chỗ; đọc env ở máy chủ, lịch sử + báo cáo cùng dùng isLateCheckIn", () => {
  const model = read("src/lib/attendance/attendance-model.ts");
  assert.equal(model.match(/9 \* 60/g)?.length, 1);
  assert.doesNotMatch(model, /process\.env/);
  const config = read("src/lib/attendance/attendance-config.ts");
  assert.match(config, /import "server-only";/);
  assert.match(config, /lateConfigFromEnv\(process\.env\)/);
  assert.match(read("src/app/api/v1/attendance/me/route.ts"), /toAttendanceDayApi\(r, lateConfig\)/);
  const server = read("src/lib/attendance/ot-server.ts");
  // OGS-246: giờ vào ca + phút trễ đọc Cài đặt chấm công (DB), env chỉ là giá trị dự phòng.
  assert.match(server, /countLateCheckIns\(logs, await attendanceLateConfig\(\)\)/);
  assert.doesNotMatch(server, /cached\(/);
  assert.match(read("src/components/attendance/attendance-panel.tsx"), /r\.late && /);
});

// ---------- Ghi DB (giả lập bảng có khoá duy nhất user_id + work_date) ----------

interface Row {
  id: string;
  userId: string;
  workDate: Date;
  checkInAt: Date;
  checkOutAt: Date | null;
}

function fakeDb(opts: { raceOnCreate?: boolean } = {}) {
  const rows: Row[] = [];
  const same = (a: Date, b: Date) => a.getTime() === b.getTime();
  const pick = (r: Row) => ({ id: r.id, workDate: r.workDate, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt });
  const unique = () => new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
  const attendanceLog = {
    findUnique: async ({ where }: { where: { userId_workDate: { userId: string; workDate: Date } } }) => {
      const k = where.userId_workDate;
      const r = rows.find((x) => x.userId === k.userId && same(x.workDate, k.workDate));
      return r ? pick(r) : null;
    },
    create: async ({ data }: { data: Record<string, unknown> }) => {
      // AC3: dữ liệu ghi chỉ có người, ngày, giờ IN — không có trường vị trí.
      assert.deepEqual(Object.keys(data).sort(), ["checkInAt", "userId", "workDate"]);
      const d = data as { userId: string; workDate: Date; checkInAt: Date };
      if (opts.raceOnCreate) {
        // Lượt bấm khác vừa ghi trước (cùng lúc) → khoá duy nhất chặn lượt này.
        rows.push({ id: `r${rows.length}`, userId: d.userId, workDate: d.workDate, checkInAt: new Date(d.checkInAt.getTime() - 1), checkOutAt: null });
        opts.raceOnCreate = false;
      }
      if (rows.some((x) => x.userId === d.userId && same(x.workDate, d.workDate))) throw unique();
      const r: Row = { id: `r${rows.length}`, userId: d.userId, workDate: d.workDate, checkInAt: d.checkInAt, checkOutAt: null };
      rows.push(r);
      return pick(r);
    },
    updateMany: async ({ where, data }: { where: { userId: string; workDate: Date; checkOutAt: null }; data: { checkOutAt: Date } }) => {
      let count = 0;
      for (const r of rows) {
        if (r.userId === where.userId && same(r.workDate, where.workDate) && r.checkOutAt === null) {
          r.checkOutAt = data.checkOutAt;
          count += 1;
        }
      }
      return { count };
    },
    findMany: async ({ where }: { where: { userId: string; workDate: { gte: Date; lt: Date } } }) =>
      rows
        .filter((r) => r.userId === where.userId && r.workDate >= where.workDate.gte && r.workDate < where.workDate.lt)
        .sort((a, b) => b.workDate.getTime() - a.workDate.getTime())
        .map(pick),
  };
  return { db: { attendanceLog } as never, rows };
}

const codeOf = (err: unknown) => (err instanceof AttendanceError ? err.code : String(err));

test("AC1: IN lần 2 báo đã chấm, giờ IN không đổi; OUT lần 2 cũng vậy", async () => {
  const { db, rows } = fakeDb();
  const t1 = vn("2026-12-21 08:00");
  await checkIn(db, "u1", t1);
  await assert.rejects(checkIn(db, "u1", vn("2026-12-21 08:05")), (e) => codeOf(e) === "already_checked_in");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].checkInAt.getTime(), t1.getTime());
  const t2 = vn("2026-12-21 17:00");
  await checkOut(db, "u1", t2);
  await assert.rejects(checkOut(db, "u1", vn("2026-12-21 18:00")), (e) => codeOf(e) === "already_checked_out");
  await assert.rejects(checkIn(db, "u1", vn("2026-12-21 18:00")), (e) => codeOf(e) === "already_checked_in");
  assert.equal(rows[0].checkOutAt?.getTime(), t2.getTime());
  assert.equal(new AttendanceError("already_checked_in").httpStatus, 409);
});

test("bấm IN 2 lần cùng lúc: khoá duy nhất chặn → báo đã chấm, không lỗi 500", async () => {
  const { db, rows } = fakeDb({ raceOnCreate: true });
  await assert.rejects(checkIn(db, "u1", vn("2026-12-21 08:00")), (e) => codeOf(e) === "already_checked_in");
  assert.equal(rows.length, 1);
});

test("AC2: chưa IN mà OUT → lỗi, không tạo dòng nào", async () => {
  const { db, rows } = fakeDb();
  await assert.rejects(checkOut(db, "u1", vn("2026-12-21 17:00")), (e) => codeOf(e) === "not_checked_in");
  assert.equal(rows.length, 0);
});

test("AC6: IN 23:00 chưa OUT, sang 00:05 → hôm nay Chưa chấm, hôm qua vẫn trống OUT (không OUT bù)", async () => {
  const { db, rows } = fakeDb();
  await checkIn(db, "u1", vn("2026-12-21 23:00"));
  const next = vn("2026-12-22 00:05");
  assert.equal(attendanceStateOf(await findToday(db, "u1", next)), "none");
  await assert.rejects(checkOut(db, "u1", next), (e) => codeOf(e) === "not_checked_in");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].checkOutAt, null);
  // Ngày mới IN được bình thường.
  await checkIn(db, "u1", next);
  assert.equal(rows.length, 2);
});

test("AC7: lịch sử tháng chỉ có dòng của chính người gọi, đúng tháng, mới nhất trước", async () => {
  const { db } = fakeDb();
  await checkIn(db, "u1", vn("2026-12-01 08:00"));
  await checkIn(db, "u1", vn("2026-12-15 08:00"));
  await checkIn(db, "u1", vn("2027-01-01 08:00"));
  await checkIn(db, "u2", vn("2026-12-15 08:00"));
  const mine = await listMonth(db, "u1", { year: 2026, month: 12 });
  assert.deepEqual(
    mine.map((r) => r.workDate.toISOString().slice(0, 10)),
    ["2026-12-15", "2026-12-01"],
  );
});

// ---------- Nối dây: API, phân quyền, không lưu vị trí, thẻ Trang chủ, i18n ----------

test("AC3: bảng attendance_logs không có cột vị trí / IP / thiết bị; route không đọc thân yêu cầu", () => {
  const schema = read("prisma/schema.prisma");
  const model = schema.slice(schema.indexOf("model AttendanceLog {"), schema.indexOf("}", schema.indexOf("model AttendanceLog {")));
  assert.match(model, /@@unique\(\[userId, workDate\]\)/);
  assert.match(model, /@@map\("attendance_logs"\)/);
  // Tên trường (từ đầu dòng) — không quét cả dòng để chữ "relation" không bị tính là "lat".
  const fields = [...model.matchAll(/^\s+(\w+)\s/gm)].map((m) => m[1]);
  assert.deepEqual(fields.sort(), ["checkInAt", "checkOutAt", "createdAt", "id", "note", "updatedAt", "user", "userId", "workDate"]);
  assert.doesNotMatch(model, /latitude|longitude|\blat\b|\blng\b|location|geo|coord|\bip\b|ip_?address|device/i);
  for (const name of ["check-in", "check-out", "me"]) {
    const src = read(`src/app/api/v1/attendance/${name}/route.ts`);
    assert.doesNotMatch(src, /request\.(json|text|formData)\(|readJsonBody/, name);
    assert.match(src, /session\.user\.id/, name);
    assert.doesNotMatch(src, /searchParams\.get\("user/, name);
  }
  const api = read("src/lib/attendance/attendance-api.ts");
  assert.match(api, /getActiveRouteSession\(request\)/);
  assert.match(api, /if \(!session\) return unauthorizedJson\(\)/);
  assert.doesNotMatch(api, /request\.(json|text|formData)\(/);
});

test("API nhận token App: middleware cho /api/v1/attendance/ qua, route tự trả 401", () => {
  const mw = read("src/middleware.ts");
  assert.match(mw, /isV1AttendanceApi = path\.startsWith\("\/api\/v1\/attendance\/"\)/);
  assert.match(mw, /\|\| isV1AttendanceApi\) return;/);
});

test("SQL tay + file quay lui (DROP TABLE attendance_logs)", () => {
  const sql = read("prisma/sql/2026-12-21-ogs194-attendance-logs.sql");
  assert.doesNotMatch(sql, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(sql, /^\\/m);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS "attendance_logs_user_id_work_date_key"/);
  const rollback = read("prisma/sql/manual/2026-12-21-ogs194-attendance-logs-rollback.sql");
  assert.match(rollback, /DROP TABLE IF EXISTS "attendance_logs"/);
});

test("AC4: thẻ Check IN/OUT ở Trang chủ Manager/Staff, Finance, People — KHÔNG ở Trang chủ CEO; /attendance ai đăng nhập cũng vào", () => {
  for (const p of ["home", "finance"]) assert.match(read(`src/app/(dashboard)/overview/${p}/page.tsx`), /<AttendanceCard \/>/, p);
  // OGS-416: nội dung Trang chủ People tách ra PeopleHomeBody (dùng chung với tab Tổng quan /hr/overview).
  // OGS-417: trang truyền thêm bộ lọc (?month=&department=&status=) vào PeopleHomeBody.
  assert.match(read("src/app/(dashboard)/overview/people/page.tsx"), /<PeopleHomeBody session=\{session\}[^>]*\/>/);
  assert.match(read("src/components/people-home/people-home-body.tsx"), /<AttendanceCard \/>/);
  // OGS-188: Trang chủ CEO là /ceo (trang tạm /overview/ceo đã bỏ) — không gắn thẻ chấm công.
  assert.doesNotMatch(read("src/app/(dashboard)/ceo/page.tsx"), /AttendanceCard/);
  assert.doesNotMatch(read("src/components/ceo/ceo-goals-tab.tsx"), /AttendanceCard/);
  const page = read("src/app/(dashboard)/attendance/page.tsx");
  assert.match(page, /await requireAuth\(\)/);
  assert.doesNotMatch(page, /requirePermissionOrForbidden/);
  // OGS-214: tab "Chấm công của tôi" mở với mọi người; 3 tab OT / Duyệt OT / Báo cáo theo vai (nội dung ở OGS-195).
  assert.match(page, /tab === "mine" \? \(?\s*<AttendancePanel/);
});

test("AC5: chữ mới có ở cả messages/vi.json và messages/en.json", () => {
  type Msgs = { components: { attendance: Record<string, string> } };
  const vi = (JSON.parse(read("messages/vi.json")) as Msgs).components.attendance;
  const en = (JSON.parse(read("messages/en.json")) as Msgs).components.attendance;
  assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
  assert.equal(vi.historyEmpty, "Chưa có dữ liệu chấm công tháng này");
  assert.equal(vi.errorAlreadyIn, "Hôm nay đã vào ca");
  assert.equal(vi.errorAlreadyOut, "Hôm nay đã ra ca");
  assert.equal(vi.errorNotIn, "Chưa vào ca");
  assert.equal(vi.stateDone, "Hôm nay đã chấm đủ");
  assert.equal(vi.tabMine, "Chấm công của tôi");
  // Mọi khoá màn hình dùng đều có.
  for (const file of ["attendance-today.tsx", "attendance-panel.tsx", "attendance-card.tsx"]) {
    for (const m of read(`src/components/attendance/${file}`).matchAll(/\bt\("(\w+)"/g)) assert.ok(m[1] in vi, `${file}: ${m[1]}`);
  }
});
