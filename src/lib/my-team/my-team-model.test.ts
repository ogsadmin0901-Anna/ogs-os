import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildMyTeamMembers,
  countDoneByAssignee,
  hasOverdue,
  isTeamMemberVisible,
  myTeamOverdueBefore,
  myTeamWeekStart,
  type MyTeamEmployeeRow,
} from "./my-team-model";

// OGS-224 — Team của tôi: ai hiện trong team, cách đếm 3 số, mốc tuần / hạn theo giờ VN, quyền API.

const row = (id: string, name: string, extra: Partial<{ status: string; accountStatus: string }> = {}): MyTeamEmployeeRow => ({
  status: extra.status ?? "ACTIVE",
  user: { id, name, avatarUrl: null, accountStatus: extra.accountStatus ?? "ACTIVE" },
});
const none = { active: new Map<string, number>(), overdue: new Map<string, number>(), doneThisWeek: new Map<string, number>() };

test("AC1: Manager A quản lý B và C → thấy đúng B, C (sắp theo tên) với 3 số; thiếu số = 0", () => {
  const members = buildMyTeamMembers([row("c", "Chi"), row("b", "Bình")], {
    active: new Map([["b", 4], ["c", 1]]),
    overdue: new Map([["b", 2]]),
    doneThisWeek: new Map([["c", 3]]),
  });
  assert.deepEqual(members, [
    { userId: "b", name: "Bình", avatarUrl: null, active: 4, overdue: 2, doneThisWeek: 0 },
    { userId: "c", name: "Chi", avatarUrl: null, active: 1, overdue: 0, doneThisWeek: 3 },
  ]);
  assert.equal(hasOverdue(members[0]), true);
  assert.equal(hasOverdue(members[1]), false);
});

test("Ngoại lệ: nhân viên đã nghỉ, tài khoản đã khoá, chưa có tài khoản → không hiện; Thử việc / Chờ kích hoạt vẫn hiện", () => {
  const rows: MyTeamEmployeeRow[] = [
    row("a", "An", { status: "RESIGNED" }),
    row("b", "Bảo", { accountStatus: "LOCKED" }),
    { status: "ACTIVE", user: null },
    row("d", "Dũng", { status: "PROBATION" }),
    row("e", "Em", { accountStatus: "PENDING" }),
  ];
  assert.deepEqual(rows.map(isTeamMemberVisible), [false, false, false, true, true]);
  assert.deepEqual(buildMyTeamMembers(rows, none).map((m) => m.userId), ["d", "e"]);
});

test("AC3: chưa quản lý ai → danh sách rỗng", () => {
  assert.deepEqual(buildMyTeamMembers([], none), []);
});

test("Xong tuần này: 1 việc chuyển sang Xong nhiều lần chỉ đếm 1; bỏ dòng không có người làm", () => {
  const out = countDoneByAssignee([
    { workItemId: "w1", assigneeId: "b" },
    { workItemId: "w1", assigneeId: "b" },
    { workItemId: "w2", assigneeId: "b" },
    { workItemId: "w3", assigneeId: "c" },
    { workItemId: "w4", assigneeId: null },
  ]);
  assert.deepEqual([...out], [["b", 2], ["c", 1]]);
});

test("Mốc tuần: 00:00 thứ Hai giờ VN; Chủ nhật vẫn thuộc tuần bắt đầu thứ Hai trước đó", () => {
  // Thứ Tư 23/12/2026 10:00 VN → thứ Hai 21/12 00:00 VN = 20/12 17:00 UTC.
  assert.equal(myTeamWeekStart(new Date("2026-12-23T03:00:00Z")).toISOString(), "2026-12-20T17:00:00.000Z");
  // Chủ nhật 27/12 23:30 VN → vẫn tuần 21/12.
  assert.equal(myTeamWeekStart(new Date("2026-12-27T16:30:00Z")).toISOString(), "2026-12-20T17:00:00.000Z");
  // Thứ Hai 28/12 00:10 VN (= 27/12 17:10 UTC) → tuần mới 28/12.
  assert.equal(myTeamWeekStart(new Date("2026-12-27T17:10:00Z")).toISOString(), "2026-12-27T17:00:00.000Z");
});

test("Quá hạn: hạn (ngày) trước hôm nay theo giờ VN — 23/12 06:30 VN vẫn là ngày 23/12 dù UTC còn 22/12", () => {
  assert.equal(myTeamOverdueBefore(new Date("2026-12-22T23:30:00Z")).toISOString(), "2026-12-23T00:00:00.000Z");
});

test("AC2: API /api/team trả 401 khi chưa đăng nhập, 403 với vai khác Manager — kiểm ở máy chủ trước khi đọc dữ liệu", () => {
  const src = readFileSync(new URL("../../app/api/team/route.ts", import.meta.url), "utf8");
  const gate = src.indexOf("if (!canOpenMyTeam(await v63RolesOf(session.user.id))) return NextResponse.json({ error: \"Forbidden\" }, { status: 403");
  assert.ok(src.includes("{ status: 401"));
  assert.ok(gate > 0, "thiếu chặn 403");
  assert.ok(gate < src.indexOf("loadMyTeam(session.user.id)"), "phải chặn trước khi đọc team");
});

test("Màn Team đọc từ API và có đủ trạng thái tải / lỗi + Thử lại / trống; tên dài cắt bằng truncate", () => {
  const view = readFileSync(new URL("../../components/my-team/my-team-view.tsx", import.meta.url), "utf8");
  for (const s of ["MY_TEAM_API", 'data-my-team-state="loading"', 'data-my-team-state="error"', 'data-my-team-state="empty"', 't("thuLai")', "truncate"])
    assert.ok(view.includes(s), s);
});

test("Chữ của màn Team có ở cả vi.json và en.json", () => {
  const load = (l: string) => JSON.parse(readFileSync(new URL(`../../../messages/${l}.json`, import.meta.url), "utf8"));
  for (const m of [load("vi"), load("en")]) {
    for (const k of ["dangTai", "loi", "thuLai", "trongTieuDe", "trongGoiY", "danhSach", "soNguoi", "dangLam", "quaHan", "xongTuanNay"])
      assert.ok(m.components.myTeam[k], k);
    assert.ok(m.app.dashboard.team.page.moTa);
  }
  assert.equal(load("vi").components.myTeam.trongTieuDe, "Bạn chưa quản lý trực tiếp nhân viên nào");
});
