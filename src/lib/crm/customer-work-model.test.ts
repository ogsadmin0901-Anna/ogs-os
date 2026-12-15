import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countCustomerWorkFilters,
  customerWorkFilterCodec,
  deadlineWrite,
  effectiveDeadline,
  formatDeadline,
  formatDeadlineFull,
  matchesCustomerWorkFilter,
  nearestOpenDeadline,
  parseTaskCode,
  parseVnDateTimeInput,
  taskCode,
  toVnDateTimeInput,
  vnDateOf,
  vnYmdOf,
} from "@/lib/crm/customer-work-model";

const vn = (s: string) => new Date(`${s}+07:00`);
const day = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

test("vnDateOf: ngày GMT+7, không theo UTC", () => {
  assert.equal(vnDateOf(vn("2026-12-09T00:30:00")).toISOString(), "2026-12-09T00:00:00.000Z");
  assert.equal(vnDateOf(vn("2026-12-09T23:59:00")).toISOString(), "2026-12-09T00:00:00.000Z");
  assert.equal(vnYmdOf(new Date("2026-12-08T17:00:00Z")), "2026-12-09");
});

test("effectiveDeadline: ngày giờ thắng; chỉ ngày → 23:59 GMT+7", () => {
  assert.equal(effectiveDeadline({ deadlineAt: vn("2026-12-09T10:00:00"), deadline: day("2026-12-09") })?.getTime(), vn("2026-12-09T10:00:00").getTime());
  assert.equal(effectiveDeadline({ deadline: day("2026-12-09") })?.getTime(), vn("2026-12-09T23:59:00").getTime());
  assert.equal(effectiveDeadline({ deadline: "2026-12-09T00:00:00.000Z" })?.getTime(), vn("2026-12-09T23:59:00").getTime());
  assert.equal(effectiveDeadline({}), null);
});

test("deadlineWrite: lưu ngày giờ ghi luôn ô ngày (AC5)", () => {
  const at = vn("2026-12-09T10:00:00");
  assert.deepEqual(deadlineWrite(null, { deadlineAt: at }), { deadlineAt: at, deadline: day("2026-12-09") });
  // 00:30 GMT+7 vẫn là ngày 09 (UTC còn là 08).
  assert.deepEqual(deadlineWrite(null, { deadlineAt: vn("2026-12-09T00:30:00") }).deadline, day("2026-12-09"));
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadlineAt: null }), { deadlineAt: null, deadline: null });
  // OGS-152: xoá giờ, giữ ngày → chỉ còn ngày (hạn 23:59).
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadlineAt: null, deadline: day("2026-12-09") }), { deadlineAt: null, deadline: day("2026-12-09") });
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadlineAt: null, deadline: null }), { deadlineAt: null, deadline: null });
});

test("deadlineWrite: sửa ô ngày cũ giữ giờ, dời ngày; xoá ngày xoá luôn giờ", () => {
  const at = vn("2026-12-09T10:00:00");
  assert.deepEqual(deadlineWrite({ deadlineAt: null }, { deadline: day("2026-12-10") }), { deadline: day("2026-12-10") });
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadline: day("2026-12-09") }), { deadline: day("2026-12-09") });
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadline: day("2026-12-11") }), { deadline: day("2026-12-11"), deadlineAt: vn("2026-12-11T10:00:00") });
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, { deadline: null }), { deadline: null, deadlineAt: null });
  assert.deepEqual(deadlineWrite({ deadlineAt: at }, {}), {});
});

test("formatDeadline / ô nhập ngày giờ theo GMT+7", () => {
  assert.equal(formatDeadline(vn("2026-12-09T10:05:00")), "09/12 10:05");
  assert.equal(formatDeadline(null), "");
  assert.equal(formatDeadlineFull(vn("2026-12-09T10:05:00")), "09/12/2026 10:05");
  assert.equal(toVnDateTimeInput(vn("2026-12-09T10:05:00")), "2026-12-09T10:05");
  assert.equal(parseVnDateTimeInput("2026-12-09T10:05")?.getTime(), vn("2026-12-09T10:05:00").getTime());
  assert.equal(parseVnDateTimeInput(""), null);
  assert.equal(parseVnDateTimeInput("2026-02-30T10:00"), undefined);
  assert.equal(parseVnDateTimeInput("hôm nay"), undefined);
});

test("bộ lọc: Hôm nay / Quá hạn / Chưa giao / Đã xong theo GMT+7", () => {
  const now = vn("2026-12-09T12:00:00");
  const morning = { status: "TODO", assigneeId: "u1", deadlineAt: vn("2026-12-09T10:00:00") };
  const tonight = { status: "IN_PROGRESS", assigneeId: null, deadline: day("2026-12-09") };
  const done = { status: "DONE", assigneeId: "u1", deadlineAt: vn("2026-12-01T10:00:00") };
  const none = { status: "TODO", assigneeId: null };
  // AC5: hạn 09/12 10:00 → hiện ở "Hôm nay" ngày 09/12 (kể cả khi đã qua giờ).
  assert.equal(matchesCustomerWorkFilter(morning, "today", now), true);
  assert.equal(matchesCustomerWorkFilter(morning, "overdue", now), true);
  assert.equal(matchesCustomerWorkFilter(tonight, "today", now), true);
  assert.equal(matchesCustomerWorkFilter(tonight, "overdue", now), false);
  assert.equal(matchesCustomerWorkFilter(done, "overdue", now), false);
  assert.equal(matchesCustomerWorkFilter(done, "done", now), true);
  assert.equal(matchesCustomerWorkFilter(none, "today", now), false);
  assert.equal(matchesCustomerWorkFilter(none, "unassigned", now), true);
  // 23:30 GMT+7 ngày 08 (UTC vẫn là 08) không phải "hôm nay" của 09.
  assert.equal(matchesCustomerWorkFilter({ status: "TODO", assigneeId: null, deadlineAt: vn("2026-12-08T23:30:00") }, "today", now), false);
  assert.deepEqual(countCustomerWorkFilters([morning, tonight, done, none], now), { all: 4, today: 2, soon: 1, overdue: 1, unassigned: 2, done: 1 });
  // OGS-35: Hủy là đã đóng — không quá hạn, không vào "Đã xong".
  const cancelled = { status: "CANCELLED", assigneeId: "u1", deadlineAt: vn("2026-12-01T10:00:00") };
  assert.equal(matchesCustomerWorkFilter(cancelled, "overdue", now), false);
  assert.equal(matchesCustomerWorkFilter(cancelled, "done", now), false);
  assert.equal(matchesCustomerWorkFilter({ ...cancelled, deadlineAt: vn("2026-12-09T18:00:00") }, "soon", now), false);
  assert.equal(matchesCustomerWorkFilter({ ...cancelled, status: "BLOCKED" }, "overdue", now), true);
});

test("nearestOpenDeadline: sớm nhất trong task chưa xong", () => {
  const tasks = [
    { status: "DONE", assigneeId: null, deadlineAt: vn("2026-12-01T10:00:00") },
    { status: "CANCELLED", assigneeId: null, deadlineAt: vn("2026-12-02T10:00:00") },
    { status: "TODO", assigneeId: null, deadline: day("2026-12-12") },
    { status: "IN_PROGRESS", assigneeId: null, deadlineAt: vn("2026-12-10T08:00:00") },
    { status: "TODO", assigneeId: null },
  ];
  assert.equal(nearestOpenDeadline(tasks)?.getTime(), vn("2026-12-10T08:00:00").getTime());
  assert.equal(nearestOpenDeadline([]), null);
});

test("parseTaskCode / taskCode", () => {
  assert.deepEqual(parseTaskCode("OGS-55"), { key: "OGS", number: 55 });
  assert.deepEqual(parseTaskCode(" ogs 55 "), { key: "OGS", number: 55 });
  assert.deepEqual(parseTaskCode("#CRM-7"), { key: "CRM", number: 7 });
  assert.equal(parseTaskCode("Adiva nhắc thay banner"), null);
  assert.equal(parseTaskCode("OGS-0"), null);
  assert.equal(taskCode("OGS", 55), "OGS-55");
  assert.equal(taskCode("OGS", null), "");
});

test("bộ lọc Đến hạn (OGS-58): chưa xong, hạn chưa qua, trong 7 ngày tính cả hôm nay (GMT+7)", () => {
  const now = vn("2026-12-09T12:00:00");
  const at = (iso: string, status = "TODO") => ({ status, assigneeId: null, deadlineAt: vn(iso) });
  assert.equal(matchesCustomerWorkFilter(at("2026-12-09T18:00:00"), "soon", now), true);
  assert.equal(matchesCustomerWorkFilter(at("2026-12-15T23:00:00"), "soon", now), true);
  assert.equal(matchesCustomerWorkFilter(at("2026-12-16T00:30:00"), "soon", now), false);
  // Đã qua giờ → Quá hạn, không tính Đến hạn.
  assert.equal(matchesCustomerWorkFilter(at("2026-12-09T10:00:00"), "soon", now), false);
  assert.equal(matchesCustomerWorkFilter(at("2026-12-10T10:00:00", "DONE"), "soon", now), false);
  assert.equal(matchesCustomerWorkFilter({ status: "TODO", assigneeId: null, deadline: day("2026-12-15") }, "soon", now), true);
  assert.equal(matchesCustomerWorkFilter({ status: "TODO", assigneeId: null }, "soon", now), false);
});

test("customerWorkFilterCodec: ?due= ↔ bộ lọc; lạ / vắng → Tất cả", () => {
  const parse = (qs: string) => customerWorkFilterCodec.parse(new URLSearchParams(qs));
  assert.equal(parse("tab=work&due=overdue"), "overdue");
  assert.equal(parse("due=soon"), "soon");
  assert.equal(parse("due=xyz"), "all");
  assert.equal(parse(""), "all");
  assert.equal(customerWorkFilterCodec.write("all").toString(), "");
  assert.equal(customerWorkFilterCodec.write("soon").toString(), "due=soon");
});
