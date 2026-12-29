import { test } from "node:test";
import assert from "node:assert/strict";
import type { Priority, WorkItemStatus } from "@prisma/client";
import {
  CLIENT_PALETTE,
  carriedFrom,
  clientColor,
  compareByDueThenPriority,
  createPrefillOf,
  customerIdOfKey,
  ddmm,
  entryTags,
  groupBySpace,
  isFinClientEntry,
  isPlanSpaceKey,
  knownSpaceFilter,
  matchesSearch,
  normalizeSearch,
  noteForSearch,
  spaceAudienceOf,
  spaceColor,
  spaceKeyMatches,
  spaceKeyOf,
  spaceRowsFor,
} from "./my-work-space-model";

const A = { id: "cA", name: "An Phát", code: "CUS001" };

test("spaceKeyOf: việc khách → dòng khách; việc FIN gắn khách → dòng khách; nội bộ theo workspace; trống / Kinh doanh → OS", () => {
  assert.equal(spaceKeyOf({ workspace: "client", area: "CLIENTS", customer: A }), "client:cA");
  assert.equal(spaceKeyOf({ workspace: "finance_legal", area: "CLIENTS", customer: A }), "client:cA");
  assert.equal(spaceKeyOf({ workspace: "finance_legal", area: "FINANCE", customer: null }), "finance_legal");
  assert.equal(spaceKeyOf({ workspace: "client", area: "CLIENTS", customer: null }), "client");
  assert.equal(spaceKeyOf({ workspace: "ai_os", customer: null }), "ai_os");
  assert.equal(spaceKeyOf({ workspace: "people", customer: null }), "people");
  assert.equal(spaceKeyOf({ workspace: null, customer: null }), "ai_os");
  // OGS-243: "Nội bộ – Kinh doanh" không phải space riêng — việc OS ở space dự án khác hiện chung dòng OS.
  assert.equal(spaceKeyOf({ workspace: "business", customer: null }), "ai_os");
  // Thiếu area (dữ liệu cũ): việc finance_legal có khách = FIN gắn khách.
  assert.equal(isFinClientEntry({ workspace: "finance_legal", customer: A }), true);
  assert.equal(isFinClientEntry({ workspace: "finance_legal", customer: null }), false);
});

test("Khoá ô lọc: 5 workspace + client:<id>; client = mọi khách", () => {
  for (const ok of ["business", "ai_os", "client", "finance_legal", "people", "client:cA", "client:abc_12-x"]) assert.ok(isPlanSpaceKey(ok), ok);
  for (const bad of ["sales", "client:", "client:a b", "client:<x>", 3, null]) assert.ok(!isPlanSpaceKey(bad), String(bad));
  assert.equal(customerIdOfKey("client:cA"), "cA");
  assert.equal(customerIdOfKey("people"), null);
  assert.ok(spaceKeyMatches("client:cA", "client"));
  assert.ok(spaceKeyMatches("client", "client"));
  assert.ok(!spaceKeyMatches("finance_legal", "client"));
  assert.ok(spaceKeyMatches("people", null));
  assert.ok(!spaceKeyMatches("client:cB", "client:cA"));
});

test("Bộ lọc Không gian đã lưu: khách ngoài danh sách người xem thấy → về Mọi không gian; khoá nội bộ giữ nguyên", () => {
  const rows = [{ key: "business" }, { key: "ai_os" }, { key: "client:cA" }];
  assert.equal(knownSpaceFilter("client:cA", rows), "client:cA");
  assert.equal(knownSpaceFilter("client:cB", rows), null, "khách của tài khoản khác cùng máy");
  assert.equal(knownSpaceFilter("people", rows), "people");
  assert.equal(knownSpaceFilter("client", rows), "client");
  assert.equal(knownSpaceFilter(null, rows), null);
  assert.equal(knownSpaceFilter("client:cB", undefined), "client:cB", "chưa có danh sách → giữ");
});

test("Bảng màu khách không có màu nội bộ / đỏ Quá hạn", () => {
  for (const c of Object.values({ business: "#2563EB", ai_os: "#7C3AED", finance_legal: "#D97706", people: "#DB2777", overdue: "#DC2626" })) {
    assert.ok(!CLIENT_PALETTE.includes(c), c);
  }
  assert.equal(new Set(CLIENT_PALETTE).size, CLIENT_PALETTE.length, "không trùng màu");
});

test("AC1 + OGS-243: đúng 4 Không gian Khách hàng · Tài chính · Nhân sự · OS theo bảng quyền (không còn dòng từng khách / Kinh doanh)", () => {
  const keys = (rows: ReturnType<typeof spaceRowsFor>) => rows.map((r) => r.key);
  const ceo = spaceAudienceOf({ kind: "all" });
  assert.deepEqual(keys(spaceRowsFor(ceo)), ["client", "finance_legal", "people", "ai_os", "general"]);
  const commercial = spaceAudienceOf({ kind: "limited", groups: ["manager"] });
  assert.deepEqual(keys(spaceRowsFor(commercial)), ["client", "ai_os", "general"]);
  const finance = spaceAudienceOf({ kind: "limited", groups: ["finance"] });
  assert.deepEqual(keys(spaceRowsFor(finance)), ["client", "finance_legal", "ai_os", "general"]);
  const people = spaceAudienceOf({ kind: "limited", groups: ["people"] });
  assert.deepEqual(keys(spaceRowsFor(people)), ["people", "ai_os", "general"], "People không thấy dòng Khách hàng");
  // Nhiều vai trò → hợp.
  const both = spaceAudienceOf({ kind: "limited", groups: ["finance", "people"] });
  assert.deepEqual(keys(spaceRowsFor(both)), ["client", "finance_legal", "people", "ai_os", "general"]);
  assert.ok(spaceRowsFor(ceo).every((r) => r.customer === null && r.key !== "business"));
});

test("OGS-243: ô lọc đã lưu \"business\" = OS; lọc OS nhận cả việc OS ở space dự án khác", () => {
  const rows = spaceRowsFor(spaceAudienceOf({ kind: "all" }));
  assert.equal(knownSpaceFilter("business", rows), "ai_os");
  assert.equal(knownSpaceFilter("client:cA", rows), null, "không còn dòng từng khách → bỏ lọc khách cũ");
  assert.ok(spaceKeyMatches("business", "ai_os"));
  assert.ok(spaceKeyMatches("ai_os", "business"));
  assert.ok(!spaceKeyMatches("people", "ai_os"));
});

test("OGS-243 AC5: việc cũ ghi OS ở space People (PEP-1) → dòng Nhân sự; space khác giữ OS", () => {
  const pep1 = { workspace: "business", area: "INTERNAL", customer: null, space: { key: "PEP" } };
  assert.equal(spaceKeyOf(pep1), "people");
  assert.ok(spaceKeyMatches(spaceKeyOf(pep1), "people"), "lọc Nhân sự thấy PEP-1");
  assert.ok(!spaceKeyMatches(spaceKeyOf(pep1), "ai_os"), "lọc OS không còn PEP-1");
  assert.equal(spaceKeyOf({ workspace: null, area: null, customer: null, space: { key: "pep" } }), "people", "chưa có Không gian, mã thường");
  assert.equal(spaceKeyOf({ workspace: "business", area: "INTERNAL", customer: null, space: { key: "OGS" } }), "ai_os");
  assert.equal(spaceKeyOf({ workspace: "business", area: "INTERNAL", customer: null, space: { key: "ABC" } }), "ai_os");
  assert.equal(spaceKeyOf({ workspace: "business", area: "INTERNAL", customer: null }), "ai_os", "không biết space → OS như cũ");
  // Việc khách / tài chính ở space PEP giữ đúng Không gian của nó.
  assert.equal(spaceKeyOf({ workspace: "client", area: "CLIENTS", customer: A, space: { key: "PEP" } }), "client:cA");
  assert.equal(spaceKeyOf({ workspace: "finance_legal", area: "FINANCE", customer: null, space: { key: "PEP" } }), "finance_legal");
});

test("AC6: màu khách tất định theo mã khách (như nhau mỗi lần tải), nằm trong bảng màu; nội bộ màu cố định", () => {
  assert.equal(clientColor(A), clientColor({ ...A }));
  assert.equal(clientColor({ id: "khác-id", code: "CUS001" }), clientColor(A), "theo mã, không theo id");
  assert.ok(CLIENT_PALETTE.includes(clientColor(A)));
  assert.equal(clientColor({ id: "cZ", code: null }), clientColor({ id: "cZ" }), "chưa có mã → theo id");
  assert.equal(spaceColor("business"), spaceColor("business"));
  assert.notEqual(spaceColor("business"), spaceColor("people"));
  assert.equal(spaceColor("client:cA", A), clientColor(A));
  // Các mã khác nhau trải ra nhiều màu.
  const colors = new Set(Array.from({ length: 40 }, (_, i) => clientColor({ id: `c${i}`, code: `CUS${String(i).padStart(3, "0")}` })));
  assert.ok(colors.size >= 6);
});

test("AC7: tìm không phân biệt hoa thường / dấu (kể cả đ/Đ), trong tên hoặc ghi chú", () => {
  assert.equal(normalizeSearch("  Báo   GIÁ  Đợt 1 "), "bao gia dot 1");
  assert.ok(matchesSearch({ title: "Báo giá Q1" }, normalizeSearch("bao gia")));
  assert.ok(matchesSearch({ title: "Họp", note: "gửi BÁO GIÁ" }, normalizeSearch("bao gia")));
  assert.ok(matchesSearch({ title: "Đào tạo" }, normalizeSearch("dao")));
  assert.ok(!matchesSearch({ title: "Hợp đồng", note: null }, normalizeSearch("bao gia")));
  assert.ok(matchesSearch({ title: "bất kỳ" }, ""));
  assert.equal(noteForSearch("<p>Gửi&nbsp;<b>báo giá</b></p>"), "Gửi báo giá");
  assert.equal(noteForSearch("<p> </p>"), null);
  assert.equal((noteForSearch("x".repeat(2000)) ?? "").length, 600);
});

interface E {
  title: string;
  status: WorkItemStatus;
  priority: Priority;
  deadline: string | null;
  deadlineTime?: string | null;
  workspace?: string | null;
  area?: string | null;
  customer: { id: string; name: string; code?: string | null } | null;
}

const e = (over: Partial<E>): E => ({ title: "Việc", status: "TODO", priority: "MEDIUM", deadline: "2026-12-19", workspace: "business", customer: null, ...over });

test("AC3: chế độ Ngày nhóm theo Không gian theo thứ tự cột trái; Tất cả dự án ẩn nhóm trống; chọn 1 Không gian thì nhóm trống vẫn có", () => {
  const rows = spaceRowsFor(spaceAudienceOf({ kind: "all" }));
  const list = [
    e({ title: "P", workspace: "people" }),
    e({ title: "FIN A", workspace: "finance_legal", area: "CLIENTS", customer: A }),
    e({ title: "A1", workspace: "client", area: "CLIENTS", customer: A, status: "DONE" }),
    e({ title: "Biz", workspace: "business" }),
    e({ title: "Ngoài cột", workspace: "client", area: "CLIENTS", customer: { id: "cX", name: "Xa", code: "CUS9" } }),
  ];
  const all = groupBySpace(list, rows, null);
  // OGS-243: Khách hàng (tách theo khách) · Tài chính · Nhân sự · OS.
  assert.deepEqual(all.map((g) => g.key), ["client:cA", "client:cX", "people", "ai_os"]);
  const a = all.find((g) => g.key === "client:cA");
  assert.deepEqual([a?.done, a?.total], [1, 2], "đã xong/tổng; việc FIN gắn khách nằm ở nhóm khách");
  assert.equal(all.find((g) => g.key === "client:cX")?.customer?.name, "Xa", "khách không có dòng vẫn có nhóm (tên lấy từ việc)");
  // Chọn OS → gồm cả việc OS cũ ở space dự án khác (Kinh doanh).
  assert.deepEqual(groupBySpace(list, rows, "ai_os").map((g) => [g.key, g.total]), [["ai_os", 1]]);
  // Chọn 1 Không gian trống → nhóm trống.
  const empty = groupBySpace(list.filter((x) => x.workspace !== "people"), rows, "people");
  assert.deepEqual(empty.map((g) => [g.key, g.total]), [["people", 0]]);
  // Chọn "mọi khách" → chỉ nhóm khách có việc.
  assert.deepEqual(groupBySpace(list, rows, "client").map((g) => g.key), ["client:cA", "client:cX"]);
  // Finance & Legal không nhận việc FIN gắn khách.
  assert.deepEqual(groupBySpace(list, rows, "finance_legal").map((g) => [g.key, g.total]), [["finance_legal", 0]]);
});

test("Trong nhóm: sắp theo hạn (có giờ trước, chưa có hạn cuối) rồi theo ưu tiên", () => {
  const list = [
    e({ title: "c", deadline: "2026-12-19", priority: "LOW" }),
    e({ title: "a", deadline: "2026-12-18", priority: "LOW" }),
    e({ title: "b", deadline: "2026-12-19", priority: "CRITICAL" }),
    e({ title: "d", deadline: "2026-12-19", deadlineTime: "09:00", priority: "LOW" }),
    e({ title: "z", deadline: null, priority: "CRITICAL" }),
  ];
  assert.deepEqual([...list].sort(compareByDueThenPriority).map((x) => x.title), ["a", "d", "b", "c", "z"]);
});

test("AC8: Chuyển tiếp từ dd/mm chỉ cho việc chưa xong quá hạn ở Ngày của hôm nay; hạn gốc giữ nguyên", () => {
  const today = "2026-12-22";
  const late = e({ deadline: "2026-12-05" });
  assert.equal(carriedFrom(late, today, today), "2026-12-05");
  assert.equal(ddmm("2026-12-05"), "05/12");
  assert.equal(late.deadline, "2026-12-05");
  assert.equal(carriedFrom(late, "2026-12-21", today), null, "ngày khác hôm nay");
  assert.equal(carriedFrom(e({ deadline: "2026-12-05", status: "DONE" }), today, today), null);
  assert.equal(carriedFrom(e({ deadline: today }), today, today), null);
  assert.equal(carriedFrom(e({ deadline: null }), today, today), null);
});

test("Nhãn theo đúng thứ tự: FIN · Agent AI · Riêng tư · Quá hạn · trạng thái (≠ Cần làm) · P0/P1/P2", () => {
  const tags = entryTags(
    { workspace: "finance_legal", area: "CLIENTS", customer: A, status: "IN_PROGRESS", priority: "CRITICAL", isPrivate: true },
    { isAgent: true, overdue: true },
  );
  assert.deepEqual(tags.map((t) => t.kind), ["fin", "agent", "private", "overdue", "status", "priority"]);
  assert.deepEqual(tags.at(-1), { kind: "priority", level: "P0" });
  const plain = entryTags({ workspace: "business", customer: null, status: "TODO", priority: "LOW" }, { isAgent: false, overdue: false });
  assert.deepEqual(plain, [], "Cần làm + Thấp: không nhãn");
  assert.deepEqual(
    entryTags({ workspace: "client", customer: A, status: "TODO", priority: "MEDIUM" }, { isAgent: false, overdue: false }),
    [{ kind: "priority", level: "P2" }],
    "việc khách thường không có nhãn FIN",
  );
});

test("Nút + của nhóm: điền sẵn Không gian của form Tạo việc (+ khách ở nhóm khách)", () => {
  assert.deepEqual(createPrefillOf({ workspace: "client", customer: { id: "cA" } }), { area: "CLIENTS", customerId: "cA" });
  assert.deepEqual(createPrefillOf({ workspace: "client", customer: null }), { area: "CLIENTS" });
  assert.deepEqual(createPrefillOf({ workspace: "finance_legal", customer: null }), { area: "FINANCE" });
  assert.deepEqual(createPrefillOf({ workspace: "people", customer: null }), { area: "PEOPLE" });
  assert.deepEqual(createPrefillOf({ workspace: "ai_os", customer: null }), { area: "INTERNAL" });
  assert.deepEqual(createPrefillOf({ workspace: "business", customer: null }), { area: "INTERNAL" });
});

test("OGS-355: việc General có khoá Không gian riêng \"general\" (không gộp vào OS), màu riêng, nút + điền sẵn General", () => {
  assert.equal(spaceKeyOf({ workspace: "general", area: "GENERAL", customer: null, space: { key: "GEN" } }), "general");
  // Dữ liệu thiếu workspace → xét area.
  assert.equal(spaceKeyOf({ workspace: null, area: "GENERAL", customer: null }), "general");
  assert.ok(isPlanSpaceKey("general"));
  assert.ok(spaceKeyMatches("general", "general"));
  assert.ok(!spaceKeyMatches("general", "ai_os"));
  assert.ok(!spaceKeyMatches("ai_os", "general"));
  const color = spaceColor("general");
  for (const k of ["business", "ai_os", "finance_legal", "people", "client"]) assert.notEqual(color, spaceColor(k), k);
  assert.ok(!CLIENT_PALETTE.includes(color));
  assert.deepEqual(createPrefillOf({ workspace: "general", customer: null }), { area: "GENERAL" });
  // Chế độ Ngày: nhóm General sau OS.
  const rows = spaceRowsFor(spaceAudienceOf({ kind: "all" }));
  const e = (workspace: string, title: string) => ({ workspace, area: workspace === "general" ? "GENERAL" : "INTERNAL", customer: null, status: "TODO" as const, deadline: null, priority: "MEDIUM" as const, title });
  const groups = groupBySpace([e("general", "G"), e("ai_os", "O")], rows, null);
  assert.deepEqual(groups.map((g) => g.key), ["ai_os", "general"]);
  assert.deepEqual(groupBySpace([e("general", "G"), e("ai_os", "O")], rows, "general").map((g) => g.key), ["general"]);
});
