import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { planRange } from "@/lib/my-work-plan-model";
import { GROWTH_SOURCES, growthSourceOf } from "@/lib/crm/growth-source-model";
import type { MyWorkSubtaskEntry } from "@/lib/my-work-types";
import {
  CLIENT_WORK_CARDS,
  CLIENT_WORK_CHIPS,
  DEFAULT_CLIENT_WORK_PREFS,
  applySourceOf,
  buildClientWorkMatrix,
  clientWorkBucket,
  clientWorkCalendarDays,
  clientWorkCreatorLabel,
  clientWorkCreatorOf,
  clientWorkDonePercent,
  clientWorkPlace,
  clientWorkStatusFilterOf,
  createSourceOf,
  creatorOf,
  groupClientWork,
  matchesClientWorkSearch,
  matchesClientWorkStatus,
  parseClientWorkPrefs,
  parseClientWorkServiceParam,
  serializeClientWorkPrefs,
  serviceOfSource,
  viewClientWork,
  type ClientWorkCountRow,
  type ClientWorkCreationLog,
  type ClientWorkCreatorReader,
  type ClientWorkEntry,
  type ClientWorkFilter,
} from "@/lib/crm/clients-work-model";

// OGS-360 — Tab 4 Công việc của Client Studio V3: bảng số 4 thẻ × 9 chip, kỳ, lọc, nhóm, lựa chọn đã lưu.

const TODAY = "2026-12-28" as Ymd;
const WEEK = planRange("week", TODAY); // 28/12 → 03/01
const NOW = new Date("2026-12-28T03:00:00.000Z");

const row = (over: Partial<ClientWorkCountRow> = {}): ClientWorkCountRow => ({
  status: "TODO",
  deadline: TODAY,
  startDate: null,
  waiting: null,
  service: "ecommerce",
  ...over,
});

const waitingFlag = { userId: null, name: "Khách", what: "Duyệt banner", followUpDate: null };

test("AC1: đúng 9 chip theo thứ tự mockup, Khác cuối", () => {
  assert.deepEqual(CLIENT_WORK_CHIPS, ["all", "ecommerce", "social", "media", "livestream", "affiliate", "video", "crossborder", "other"]);
  assert.deepEqual(CLIENT_WORK_CARDS, ["total", "todo", "waiting", "done"]);
});

test("AC3: nguồn trống / lạ → chip Khác; nguồn quen (cả cách viết khác) → đúng chip", () => {
  assert.equal(serviceOfSource(growthSourceOf(null)), "other");
  assert.equal(serviceOfSource(growthSourceOf("")), "other");
  assert.equal(serviceOfSource(growthSourceOf("Nguồn lạ")), "other");
  assert.equal(serviceOfSource(growthSourceOf("Livestream")), "livestream");
  assert.equal(serviceOfSource(growthSourceOf("KOL")), "affiliate");
});

test("4 thẻ: Cần làm + Đang chờ + Xong = Tổng việc; Đang chờ = Bị chặn hoặc có Đang chờ (chưa đóng); Hủy không tính", () => {
  assert.equal(clientWorkBucket({ status: "TODO" }), "todo");
  assert.equal(clientWorkBucket({ status: "IN_PROGRESS" }), "todo");
  assert.equal(clientWorkBucket({ status: "IN_REVIEW" }), "todo");
  assert.equal(clientWorkBucket({ status: "BLOCKED" }), "waiting");
  assert.equal(clientWorkBucket({ status: "IN_PROGRESS", waiting: waitingFlag }), "waiting");
  assert.equal(clientWorkBucket({ status: "DONE", waiting: waitingFlag }), "done");
  const m = buildClientWorkMatrix(
    [
      row({ status: "TODO" }),
      row({ status: "IN_PROGRESS", service: "social" }),
      row({ status: "BLOCKED", service: "livestream" }),
      row({ status: "DONE", service: "livestream" }),
      row({ status: "IN_REVIEW", waiting: waitingFlag, service: "other" }),
      row({ status: "CANCELLED" }),
    ],
    WEEK,
    TODAY,
  );
  assert.equal(m.total.all, 5);
  assert.equal(m.todo.all + m.waiting.all + m.done.all, m.total.all);
  assert.deepEqual([m.todo.all, m.waiting.all, m.done.all], [2, 2, 1]);
});

test("AC1: Tất cả = tổng 8 chip còn lại ở mọi thẻ; chip 0 việc vẫn có số 0", () => {
  const rows = GROWTH_SOURCES.flatMap((s, i) => Array.from({ length: i }, () => row({ service: s, status: i % 2 ? "DONE" : "TODO" })));
  rows.push(row({ service: "other", status: "BLOCKED" }));
  const m = buildClientWorkMatrix(rows, WEEK, TODAY);
  for (const card of CLIENT_WORK_CARDS) {
    const sum = CLIENT_WORK_CHIPS.filter((c) => c !== "all").reduce((n, c) => n + m[card][c], 0);
    assert.equal(m[card].all, sum, card);
  }
  assert.equal(m.total.ecommerce, 0);
  assert.equal(m.total.other, 1);
});

test("AC2: bấm chip → 4 thẻ đổi theo chip; bấm thẻ → chip đổi theo thẻ; số dòng List khớp thẻ", () => {
  const rows = [
    row({ service: "livestream", status: "TODO" }),
    row({ service: "livestream", status: "DONE" }),
    row({ service: "livestream", status: "BLOCKED" }),
    row({ service: "media", status: "DONE" }),
  ];
  const m = buildClientWorkMatrix(rows, WEEK, TODAY);
  assert.deepEqual(
    CLIENT_WORK_CARDS.map((c) => m[c].livestream),
    [3, 1, 1, 1],
  );
  assert.equal(m.done.all, 2);
  assert.equal(m.done.media, 1);
  assert.equal(clientWorkDonePercent(m, "livestream"), 33);
  assert.equal(clientWorkDonePercent(m, "video"), 0);
  // Dòng List (không lọc tìm / trạng thái) = số thẻ × chip — kể cả khi khách có việc chưa có ngày (không đếm → không hiện dòng).
  const entries = [
    ...rows.map((r, i) => entry({ ...r, id: `w${i}` })),
    entry({ id: "nd1", service: "livestream", status: "TODO", deadline: null }),
    entry({ id: "nd2", service: "media", status: "BLOCKED", deadline: null }),
  ];
  for (const card of CLIENT_WORK_CARDS) {
    for (const chip of CLIENT_WORK_CHIPS) {
      const v = viewClientWork(entries, { card, chip, search: "", status: "all" }, WEEK, TODAY);
      assert.equal(v.dated.length, m[card][chip], `${card} × ${chip}`);
      for (const by of ["pic", "brand", "none"] as const) {
        const rowsShown = groupClientWork(v, by, NOW).reduce((n, g) => n + g.rows.length, 0);
        assert.equal(rowsShown, m[card][chip], `List ${by}: ${card} × ${chip}`);
      }
    }
  }
  // Việc chưa có ngày chỉ để báo "N việc chưa có ngày".
  assert.equal(viewClientWork(entries, filterAll(), WEEK, TODAY).noDate.length, 2);
});

test("AC3: việc con không làm tăng số (bảng số chỉ đếm việc chính); việc con hiện dưới việc cha", () => {
  const parent = entry({ id: "p", subtasks: [sub("s1"), sub("s2")] });
  const m = buildClientWorkMatrix([row()], WEEK, TODAY);
  assert.equal(m.total.all, 1);
  const groups = groupClientWork(viewClientWork([parent], filterAll(), WEEK, TODAY), "pic", NOW);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].total, 1);
  assert.equal(groups[0].rows[0].subtasks.length, 2);
});

test("kỳ: Deadline hoặc Ngày làm trong kỳ (Ngày làm cũ của việc chưa xong = hôm nay); không ngày → khối Chưa có ngày, không đếm", () => {
  assert.deepEqual(clientWorkPlace({ status: "TODO", deadline: "2026-12-30" as Ymd }, WEEK, TODAY), { kind: "dated", day: "2026-12-30" });
  assert.equal(clientWorkPlace({ status: "TODO", deadline: "2027-02-01" as Ymd }, WEEK, TODAY), null);
  // Ngày làm trong kỳ, hạn ngoài kỳ.
  assert.deepEqual(clientWorkPlace({ status: "TODO", deadline: "2027-02-01" as Ymd, startDate: "2026-12-29" as Ymd }, WEEK, TODAY), {
    kind: "dated",
    day: "2026-12-29",
  });
  // Ngày làm cũ, chưa xong → hôm nay.
  assert.deepEqual(clientWorkPlace({ status: "IN_PROGRESS", deadline: null, startDate: "2026-12-01" as Ymd }, WEEK, TODAY), { kind: "dated", day: TODAY });
  // Đã xong: Ngày làm giữ nguyên ngày.
  assert.equal(clientWorkPlace({ status: "DONE", deadline: null, startDate: "2026-12-01" as Ymd }, WEEK, TODAY), null);
  // Không ngày: đang mở → mọi kỳ; đã xong → chỉ kỳ chứa ngày đóng; Hủy → không.
  assert.deepEqual(clientWorkPlace({ status: "TODO", deadline: null }, WEEK, TODAY), { kind: "noDate" });
  assert.deepEqual(clientWorkPlace({ status: "DONE", deadline: null, closedAt: "2026-12-29T02:00:00.000Z" }, WEEK, TODAY), { kind: "noDate" });
  assert.equal(clientWorkPlace({ status: "DONE", deadline: null, closedAt: "2026-11-02T02:00:00.000Z" }, WEEK, TODAY), null);
  assert.equal(clientWorkPlace({ status: "CANCELLED", deadline: TODAY }, WEEK, TODAY), null);
  const m = buildClientWorkMatrix([row({ deadline: null }), row({ deadline: "2027-03-01" as Ymd })], WEEK, TODAY);
  assert.equal(m.total.all, 0);
});

test("link ?status= từ Client 360 (OGS-358) chọn sẵn ô Trạng thái: BLOCKED → Đang chờ, lạ / Huỷ → Mọi trạng thái", () => {
  assert.equal(clientWorkStatusFilterOf("BLOCKED"), "waiting");
  assert.equal(clientWorkStatusFilterOf("TODO"), "TODO");
  assert.equal(clientWorkStatusFilterOf("IN_PROGRESS"), "IN_PROGRESS");
  assert.equal(clientWorkStatusFilterOf("IN_REVIEW"), "IN_REVIEW");
  assert.equal(clientWorkStatusFilterOf("DONE"), "DONE");
  assert.equal(clientWorkStatusFilterOf("CANCELLED"), "all");
  assert.equal(clientWorkStatusFilterOf("waiting"), "all");
  assert.equal(clientWorkStatusFilterOf(null), "all");
});

test("ô Trạng thái + ô tìm: chỉ lọc dòng; Đang chờ theo luật thẻ, các mục khác không gồm việc Đang chờ", () => {
  assert.equal(matchesClientWorkStatus({ status: "BLOCKED" }, "waiting"), true);
  assert.equal(matchesClientWorkStatus({ status: "IN_PROGRESS", waiting: waitingFlag }, "waiting"), true);
  assert.equal(matchesClientWorkStatus({ status: "IN_PROGRESS", waiting: waitingFlag }, "IN_PROGRESS"), false);
  assert.equal(matchesClientWorkStatus({ status: "IN_REVIEW" }, "IN_REVIEW"), true);
  assert.equal(matchesClientWorkStatus({ status: "DONE" }, "all"), true);
  const e = { title: "TTS - Report MOFU", key: "TASK-0408", assignee: { name: "Thu Trang" } };
  assert.ok(matchesClientWorkSearch(e, "report mofu"));
  assert.ok(matchesClientWorkSearch(e, "task-0408"));
  assert.ok(matchesClientWorkSearch(e, "thu trang"));
  assert.ok(!matchesClientWorkSearch(e, "khac"));
});

test("nhóm: PIC A–Z, chưa giao cuối; x/y xong theo dòng đang hiện; việc chưa có ngày không vào nhóm nào", () => {
  const list = [
    entry({ id: "1", assignee: { id: "u2", name: "Thu Trang" }, status: "DONE" }),
    entry({ id: "2", assignee: { id: "u1", name: "An" } }),
    entry({ id: "3", assignee: null }),
    entry({ id: "4", assignee: { id: "u2", name: "Thu Trang" } }),
    entry({ id: "5", deadline: null, assignee: { id: "u1", name: "An" } }),
  ];
  const groups = groupClientWork(viewClientWork(list, filterAll(), WEEK, TODAY), "pic", NOW);
  assert.deepEqual(
    groups.map((g) => [g.kind, g.name, `${g.done}/${g.total}`]),
    [
      ["pic", "An", "0/1"],
      ["pic", "Thu Trang", "1/2"],
      ["pic", null, "0/1"],
    ],
  );
  const none = groupClientWork(viewClientWork(list, filterAll(), WEEK, TODAY), "none", NOW);
  assert.deepEqual(
    none.map((g) => [g.kind, g.total]),
    [["none", 4]],
  );
});

test("AC6: nguồn chọn sẵn khi Tạo việc — Tất cả → E-commerce, chip nguồn → nguồn đó, Khác → trống; Áp mẫu luôn có nguồn", () => {
  assert.equal(createSourceOf("all"), "ecommerce");
  assert.equal(createSourceOf("media"), "media");
  assert.equal(createSourceOf("other"), null);
  assert.equal(applySourceOf("other"), "ecommerce");
  assert.equal(applySourceOf("livestream"), "livestream");
});

test("AC8: ?service= mở đúng chip; lựa chọn lưu ở cookie riêng (giá trị lạ → mặc định Tổng việc · Tất cả · List · PIC · Ngày)", () => {
  assert.equal(parseClientWorkServiceParam("livestream"), "livestream");
  assert.equal(parseClientWorkServiceParam("all"), "all");
  assert.equal(parseClientWorkServiceParam("other"), "other");
  assert.equal(parseClientWorkServiceParam(["media"]), "media");
  assert.equal(parseClientWorkServiceParam("abc"), null);
  assert.equal(parseClientWorkServiceParam(undefined), null);
  assert.deepEqual(parseClientWorkPrefs(undefined), DEFAULT_CLIENT_WORK_PREFS);
  assert.deepEqual(parseClientWorkPrefs("{bad json"), DEFAULT_CLIENT_WORK_PREFS);
  const saved = { card: "done", chip: "video", mode: "calendar", groupBy: "brand", view: "month" } as const;
  assert.deepEqual(parseClientWorkPrefs(serializeClientWorkPrefs(saved)), saved);
  assert.deepEqual(parseClientWorkPrefs(JSON.stringify({ card: "x", chip: "y", mode: "z", groupBy: 1, view: "year" })), DEFAULT_CLIENT_WORK_PREFS);
});

test("Lịch: Tháng = lưới T2 → CN đủ tuần; Tuần / Ngày = tuần chứa ngày mốc, ô ngoài kỳ đánh dấu", () => {
  const month = clientWorkCalendarDays("month", TODAY);
  assert.equal(month.length % 7, 0);
  assert.equal(month[0].day, "2026-11-30");
  assert.ok(month.every((d) => d.inPeriod === d.inMonth));
  const day = clientWorkCalendarDays("day", TODAY);
  assert.equal(day.length, 7);
  assert.deepEqual(
    day.filter((d) => d.inPeriod).map((d) => d.day),
    [TODAY],
  );
});

// ---------- dữ liệu mẫu ----------

function filterAll(): ClientWorkFilter {
  return { card: "total", chip: "all", search: "", status: "all" };
}

function entry(over: Partial<ClientWorkEntry> & { status?: WorkItemStatus } = {}): ClientWorkEntry {
  return {
    kind: "item",
    id: "w",
    key: "TASK-1",
    title: "Việc",
    status: "TODO",
    priority: "MEDIUM",
    space: { id: "s", key: "CLI", name: "Clients" },
    sprint: null,
    deadline: TODAY,
    deadlineFromParent: false,
    startDate: null,
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: "w",
    project: null,
    customer: null,
    brand: null,
    assignee: { id: "u1", name: "An" },
    type: null,
    epic: null,
    checklist: { done: 0, total: 0 },
    service: "ecommerce",
    creator: null,
    subtasks: [],
    ...over,
  };
}

function sub(id: string): MyWorkSubtaskEntry {
  return {
    kind: "subtask",
    id,
    key: "TASK-1",
    title: `Việc con ${id}`,
    status: "TODO",
    priority: "MEDIUM",
    space: { id: "s", key: "CLI", name: "Clients" },
    sprint: null,
    deadline: TODAY,
    deadlineFromParent: true,
    estimate: null,
    spentMinutes: 0,
    upcomingMinutes: 0,
    remainingMinutes: null,
    overrunMinutes: 0,
    nextBlock: null,
    workItemId: "p",
    project: null,
    customer: null,
    assignee: null,
    parent: { id: "p", key: "TASK-1", title: "Việc" },
  };
}

// ---------- AC7: nhãn nguồn tạo việc (OGS-348) ----------

const AFTER = new Date("2026-12-20T03:00:00Z");
const BEFORE = new Date("2026-11-20T03:00:00Z"); // trước REPORTER_HISTORY_SINCE (03/12/2026)
const trLabel = (key: string, values?: { name: string }) =>
  ({ person: `${values?.name} tạo`, chatgpt: "ChatGPT tạo", claude: "Claude tạo", agent: "Agent tạo" })[key] ?? key;

test("AC7: đổi CreationSource → nhãn: người / Claude / ChatGPT / bot / kết nối không rõ / null", () => {
  const label = (s: Parameters<typeof clientWorkCreatorOf>[0]) => {
    const c = clientWorkCreatorOf(s);
    return c ? clientWorkCreatorLabel(c, trLabel) : null;
  };
  assert.equal(label({ kind: "person", name: "Thiên An" }), "Thiên An tạo");
  assert.equal(label({ kind: "connector", app: "Claude" }), "Claude tạo");
  assert.equal(label({ kind: "connector", app: "ChatGPT" }), "ChatGPT tạo");
  assert.equal(label({ kind: "agent", name: "Bot OGS" }), "Agent tạo");
  assert.equal(label({ kind: "connector", app: null }), "Agent tạo");
  assert.equal(label(null), null);
});

function fakeReader(logs: ClientWorkCreationLog[], users: Record<string, { name: string; isBot: boolean }>) {
  const calls = { logs: 0, users: 0, userIds: [] as string[] };
  const reader: ClientWorkCreatorReader = {
    logs: async (ids) => {
      calls.logs += 1;
      return logs.filter((l) => ids.includes(l.workItemId));
    },
    users: async (ids) => {
      calls.users += 1;
      calls.userIds = [...ids];
      return new Map(ids.filter((id) => users[id]).map((id) => [id, users[id]]));
    },
  };
  return { reader, calls };
}

test("AC7: creatorOf gộp đúng theo từng việc, đọc gộp 1 lần; việc không có dữ liệu → null", async () => {
  const items = [
    { id: "w-person", reporterId: "u-an", createdAt: AFTER },
    { id: "w-changed", reporterId: "u-binh", createdAt: AFTER }, // đã đổi người báo cáo: người tạo = người báo cáo cũ sớm nhất
    { id: "w-claude", reporterId: "u-an", createdAt: AFTER },
    { id: "w-chatgpt", reporterId: "u-an", createdAt: AFTER },
    { id: "w-bot", reporterId: "u-bot", createdAt: AFTER },
    { id: "w-ai", reporterId: "u-an", createdAt: AFTER },
    { id: "w-old", reporterId: "u-an", createdAt: BEFORE }, // trước mốc lịch sử → không nhãn
    { id: "w-old-connector", reporterId: "u-an", createdAt: BEFORE }, // cũ nhưng có log tạo qua kết nối → Agent tạo
    { id: "w-deleted", reporterId: "u-gone", createdAt: AFTER }, // người tạo đã xoá → không nhãn
    { id: "w-none", reporterId: null, createdAt: AFTER }, // không có dữ liệu → không nhãn
  ];
  const logs: ClientWorkCreationLog[] = [
    { workItemId: "w-changed", field: "reporterId", oldValue: "u-chi", newValue: "u-dung" },
    { workItemId: "w-changed", field: "reporterId", oldValue: "u-dung", newValue: "u-binh" },
    { workItemId: "w-claude", field: "createdVia", oldValue: null, newValue: "Claude" },
    { workItemId: "w-chatgpt", field: "createdVia", oldValue: null, newValue: "ChatGPT" },
    { workItemId: "w-ai", field: "createdVia", oldValue: null, newValue: "Kết nối AI" },
    { workItemId: "w-old-connector", field: "viaClaude", oldValue: null, newValue: "Tạo việc" },
    // Log của việc khác không lẫn sang w-person.
    { workItemId: "w-other", field: "createdVia", oldValue: null, newValue: "Claude" },
  ];
  const users = {
    "u-an": { name: "Thiên An", isBot: false },
    "u-binh": { name: "Bình", isBot: false },
    "u-chi": { name: "Chi", isBot: false },
    "u-bot": { name: "Bot OGS", isBot: true },
  };
  const { reader, calls } = fakeReader(logs, users);
  const got = await creatorOf(items, reader);
  const label = (id: string) => {
    const c = got.get(id);
    return c ? clientWorkCreatorLabel(c, trLabel) : null;
  };
  assert.equal(label("w-person"), "Thiên An tạo");
  assert.equal(label("w-changed"), "Chi tạo");
  assert.equal(label("w-claude"), "Claude tạo");
  assert.equal(label("w-chatgpt"), "ChatGPT tạo");
  assert.equal(label("w-bot"), "Agent tạo");
  assert.equal(label("w-ai"), "Agent tạo");
  assert.equal(label("w-old"), null);
  assert.equal(label("w-old-connector"), "Agent tạo");
  assert.equal(label("w-deleted"), null);
  assert.equal(label("w-none"), null);
  assert.equal(got.size, items.length);
  assert.deepEqual(calls.logs, 1);
  assert.deepEqual(calls.users, 1);
  assert.deepEqual([...calls.userIds].sort(), ["u-an", "u-bot", "u-chi", "u-gone"]);
});

test("AC7: creatorOf — chỉ xét 3 dòng viaClaude sớm nhất; danh sách rỗng không đọc DB", async () => {
  const late: ClientWorkCreationLog[] = [
    { workItemId: "w", field: "viaClaude", oldValue: null, newValue: "Sửa tiêu đề" },
    { workItemId: "w", field: "viaClaude", oldValue: null, newValue: "Sửa hạn" },
    { workItemId: "w", field: "viaClaude", oldValue: null, newValue: "Sửa mô tả" },
    { workItemId: "w", field: "viaClaude", oldValue: null, newValue: "Tạo việc" },
  ];
  const { reader } = fakeReader(late, {});
  const got = await creatorOf([{ id: "w", reporterId: null, createdAt: BEFORE }], reader);
  assert.equal(got.get("w"), null);
  const empty = fakeReader([], {});
  assert.equal((await creatorOf([], empty.reader)).size, 0);
  assert.equal(empty.calls.logs, 0);
});
