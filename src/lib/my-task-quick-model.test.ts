import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  QUICK_LINKS_MAX,
  defaultQuickClient,
  defaultQuickSpaceValue,
  parseQuickClientValue,
  pickQuickClient,
  postponeDue,
  postponePatch,
  quickAssigneeValue,
  quickClientError,
  quickClientOptions,
  quickClientValue,
  quickClientsAllowed,
  quickCreatedNotice,
  quickDueInput,
  quickNoteHtml,
  quickSpaceOptions,
  quickTarget,
  quickTargetSpaceId,
  splitQuickNote,
  tickClickable,
  tickStateOf,
  type QuickClient,
  type QuickSetupArea,
} from "./my-task-quick-model";

test("ô tick: chưa xong → hoàn thành, Hoàn thành → mở lại, Chờ duyệt / Đã hủy khoá với mọi người", () => {
  assert.equal(tickStateOf("IN_PROGRESS", true), "complete");
  assert.equal(tickStateOf("TODO", true), "complete");
  assert.equal(tickStateOf("BLOCKED", true), "complete");
  assert.equal(tickStateOf("DONE", true), "reopen");
  // Chờ duyệt khoá kể cả người được bấm (CEO / Admin chốt ở chi tiết việc).
  assert.equal(tickStateOf("IN_REVIEW", true), "review");
  assert.equal(tickStateOf("IN_REVIEW", undefined), "review");
  assert.equal(tickStateOf("CANCELLED", true), "cancelled");
  assert.equal(tickStateOf("TODO", false), "denied");
  assert.equal(tickStateOf("DONE", undefined), "pending");
  assert.equal(tickClickable("complete"), true);
  assert.equal(tickClickable("reopen"), true);
  for (const s of ["review", "cancelled", "denied", "pending"] as const) assert.equal(tickClickable(s), false);
});

test("Dời sang ngày mai: hạn đã qua → mai của hôm nay; hạn tương lai → +1 ngày (AC3)", () => {
  assert.deepEqual(postponeDue({ deadline: "2026-12-12", time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  assert.deepEqual(postponeDue({ deadline: "2026-12-20", time: null }, "2026-12-15"), { deadline: "2026-12-21", time: null });
  // Hạn đúng hôm nay → mai.
  assert.deepEqual(postponeDue({ deadline: "2026-12-15", time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  // Chưa có hạn → mai.
  assert.deepEqual(postponeDue({ deadline: null, time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  // Qua tháng / năm.
  assert.deepEqual(postponeDue({ deadline: "2026-12-31", time: null }, "2026-12-15"), { deadline: "2027-01-01", time: null });
});

test("Dời sang ngày mai: hạn có giờ giữ giờ (GMT+7)", () => {
  assert.deepEqual(postponeDue({ deadline: "2026-12-12", time: "14:30" }, "2026-12-15"), { deadline: "2026-12-16", time: "14:30" });
  assert.deepEqual(postponePatch({ deadline: "2026-12-12", time: "14:30" }, "2026-12-15"), { deadline: "2026-12-16", deadlineAt: "2026-12-16T14:30:00+07:00" });
  assert.deepEqual(postponePatch({ deadline: "2026-12-20", time: null }, "2026-12-15"), { deadline: "2026-12-21", deadlineAt: null });
});

const SETUP: QuickSetupArea[] = [
  { area: "CLIENTS", spaces: [{ id: "crm", name: "Clients", key: "CRM" }] },
  { area: "INTERNAL", spaces: [{ id: "biz", name: "Kinh doanh", key: "BIZ" }, { id: "ogs", name: "OGS AI OS", key: "OGS" }] },
];

test("ô Không gian (mục Thêm): chỉ Không gian được phép, AI OS trước Kinh doanh, không có Khách hàng", () => {
  const options = quickSpaceOptions(SETUP);
  assert.deepEqual(options.map((o) => o.value), ["space:ogs", "space:biz"]);
  assert.deepEqual(options.map((o) => o.spaceKey), ["ai_os", "business"]);
  // Staff (Clients + Nội bộ) không có Finance / People.
  assert.ok(!options.some((o) => o.area === "FINANCE" || o.area === "PEOPLE"));
  assert.equal(quickClientsAllowed(SETUP), true);
  // Không có Không gian Khách hàng (vai trò) / chưa có space Clients → không hiện ô Khách · Nhãn (AC4, mục 8).
  assert.equal(quickClientsAllowed(SETUP.filter((a) => a.area !== "CLIENTS")), false);
  assert.equal(quickClientsAllowed([{ area: "CLIENTS", spaces: [] }]), false);
});

test("ô Không gian: Không gian được phép nhưng chưa có space → vẫn hiện (máy chủ báo chưa có nơi lưu)", () => {
  const options = quickSpaceOptions([{ area: "INTERNAL", spaces: [] }, { area: "PEOPLE", spaces: [{ id: "hr", name: "HR & FIN", key: "HRF" }] }]);
  assert.deepEqual(options.map((o) => [o.value, o.spaceKey]), [["area:INTERNAL", "ai_os"], ["space:hr", "people"]]);
});

test("OGS-355: ô Không gian có General (sau Nhân sự) khi máy chủ đưa vào — khoá general", () => {
  const options = quickSpaceOptions([
    { area: "GENERAL", spaces: [{ id: "gen", name: "General", key: "GEN" }] },
    { area: "INTERNAL", spaces: [{ id: "ogs", name: "OGS OS", key: "OGS" }] },
  ]);
  assert.deepEqual(options.map((o) => [o.value, o.area, o.spaceKey]), [["space:ogs", "INTERNAL", "ai_os"], ["space:gen", "GENERAL", "general"]]);
  assert.equal(defaultQuickSpaceValue(options, { selectedKey: "general" }), "space:gen");
  assert.deepEqual(quickSpaceOptions([{ area: "GENERAL", spaces: [] }]).map((o) => [o.value, o.spaceKey]), [["area:GENERAL", "general"]]);
});

test("ô Không gian: nhiều space Kinh doanh → hiện tên space", () => {
  const options = quickSpaceOptions([{ area: "INTERNAL", spaces: [{ id: "a", name: "A", key: "A" }, { id: "b", name: "B", key: "B" }, { id: "ogs", name: "AI", key: "OGS" }] }]);
  assert.deepEqual(options.map((o) => o.spaceName), [null, "A", "B"]);
});

test("mặc định Không gian: của nhóm → đang lọc → Nội bộ (mục 6, AC1)", () => {
  const options = quickSpaceOptions([...SETUP, { area: "FINANCE", spaces: [{ id: "fin", name: "FIN", key: "FIN" }] }]);
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "ai_os" }), "space:ogs");
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "business", spaceId: "biz" }), "space:biz");
  assert.equal(defaultQuickSpaceValue(options, { selectedKey: "finance_legal" }), "space:fin");
  // Nhóm không được phép (Staff không có People) → Không gian đang lọc.
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "people", selectedKey: "finance_legal" }), "space:fin");
  // Không lọc → Nội bộ (OS).
  assert.equal(defaultQuickSpaceValue(options, {}), "space:ogs");
  // Đang lọc 1 khách → ô Không gian vẫn là Nội bộ (khách chọn ở ô Khách · Nhãn).
  assert.equal(defaultQuickSpaceValue(options, { selectedKey: "client:c1" }), "space:ogs");
  // Ô lọc đã lưu "business" (trước OGS-243) = OS.
  assert.equal(defaultQuickSpaceValue(options, { selectedKey: "business" }), "space:ogs");
  assert.equal(defaultQuickSpaceValue([], {}), "");
});

const CLIENTS: QuickClient[] = [
  { id: "c1", name: "Khách A", code: "CUS-1", spaceId: "crm", brands: [{ id: "b1", name: "Nhãn A1" }] },
  { id: "c2", name: "Khách B", code: null, spaceId: "crm", brands: [{ id: "b2", name: "Nhãn B1" }, { id: "b3", name: "Nhãn B2" }] },
  { id: "c3", name: "Khách C", code: null, spaceId: "crm2", brands: [] },
];

test("Khách · Nhãn: khách 1 nhãn tự chọn nhãn; OGS-354: không chọn nhãn / khách chưa có nhãn vẫn lưu được", () => {
  assert.deepEqual(pickQuickClient(CLIENTS, "c1"), { customerId: "c1", brandId: "b1" });
  assert.deepEqual(pickQuickClient(CLIENTS, "c2"), { customerId: "c2", brandId: null });
  assert.deepEqual(pickQuickClient(CLIENTS, "c2", "b3"), { customerId: "c2", brandId: "b3" });
  // Nhãn không thuộc khách → bỏ.
  assert.deepEqual(pickQuickClient(CLIENTS, "c2", "b1"), { customerId: "c2", brandId: null });
  assert.equal(pickQuickClient(CLIENTS, "zz"), null);
  assert.equal(quickClientError(CLIENTS, null), null);
  assert.equal(quickClientError(CLIENTS, { customerId: "c1", brandId: "b1" }), null);
  assert.equal(quickClientError(CLIENTS, { customerId: "c2", brandId: null }), null);
  assert.equal(quickClientError(CLIENTS, { customerId: "c3", brandId: null }), null);
  assert.equal(quickClientError(CLIENTS, { customerId: "zz", brandId: null }), "notFound");
});

test("Khách · Nhãn: khách mặc định theo nhóm bấm + → khách đang lọc", () => {
  assert.deepEqual(defaultQuickClient(CLIENTS, { groupKey: "client:c1" }), { customerId: "c1", brandId: "b1" });
  assert.deepEqual(defaultQuickClient(CLIENTS, { groupKey: "ai_os", selectedKey: "client:c2" }), { customerId: "c2", brandId: null });
  // Khách ngoài danh sách (không xem được) / không phải khoá khách → không chọn.
  assert.equal(defaultQuickClient(CLIENTS, { groupKey: "client:zz" }), null);
  assert.equal(defaultQuickClient(CLIENTS, { groupKey: "client" }), null);
  assert.equal(defaultQuickClient([], { groupKey: "client:c1" }), null);
});

test("Khách · Nhãn: mỗi khách 1 dòng không nhãn + 1 dòng mỗi cặp khách · nhãn, đều chọn được (OGS-354); giá trị đọc lại được", () => {
  const options = quickClientOptions(CLIENTS);
  assert.deepEqual(options.map((o) => [o.value, o.brand, o.disabled]), [
    ["c1", null, false],
    ["c1|b1", "Nhãn A1", false],
    ["c2", null, false],
    ["c2|b2", "Nhãn B1", false],
    ["c2|b3", "Nhãn B2", false],
    ["c3", null, false],
  ]);
  assert.match(options[0].keywords, /CUS-1/);
  assert.match(options[1].keywords, /CUS-1 Nhãn A1/);
  assert.deepEqual(parseQuickClientValue("c2|b3"), { customerId: "c2", brandId: "b3" });
  assert.deepEqual(parseQuickClientValue("c2"), { customerId: "c2", brandId: null });
  assert.equal(parseQuickClientValue(""), null);
  assert.equal(quickClientValue({ customerId: "c2", brandId: "b3" }), "c2|b3");
  assert.equal(quickClientValue({ customerId: "c2", brandId: null }), "c2");
  assert.equal(quickClientValue(null), "");
});

test("nơi lưu: có Khách · Nhãn → Không gian Khách hàng (space theo khách); không → ô Không gian", () => {
  const space = quickSpaceOptions(SETUP)[0];
  assert.deepEqual(quickTarget({ clients: CLIENTS, client: { customerId: "c1", brandId: "b1" }, space }), {
    area: "CLIENTS",
    customerId: "c1",
    brandId: "b1",
    spaceId: "crm",
  });
  assert.deepEqual(quickTarget({ clients: CLIENTS, client: null, space }), { area: "INTERNAL", spaceId: "ogs" });
  // Khách không còn trong danh sách → về ô Không gian.
  assert.deepEqual(quickTarget({ clients: CLIENTS, client: { customerId: "zz", brandId: null }, space }), { area: "INTERNAL", spaceId: "ogs" });
  assert.equal(quickTarget({ clients: CLIENTS, client: null, space: null }), null);
  assert.equal(quickTargetSpaceId({ area: "PEOPLE", spaceId: null }), null);
});

test("OGS-354: hạn của Quick Add — ô Giờ tuỳ chọn; Lặp lại mà để trống giờ vẫn 17:00", () => {
  const today = "2027-01-10";
  // Không lặp: chưa có ngày → không hạn (giờ bỏ qua); có ngày, giờ trống → chỉ ngày như cũ; có giờ → giờ hạn GMT+7.
  assert.deepEqual(quickDueInput({ date: "", time: "14:00", repeating: false, today }), {});
  assert.deepEqual(quickDueInput({ date: "2027-01-15", time: "", repeating: false, today }), { deadline: "2027-01-15" });
  assert.deepEqual(quickDueInput({ date: "2027-01-15", time: "14:00", repeating: false, today }), {
    deadline: "2027-01-15",
    deadlineAt: "2027-01-15T07:00:00.000Z",
  });
  // Giờ sai dạng → coi như trống.
  assert.deepEqual(quickDueInput({ date: "2027-01-15", time: "9h", repeating: false, today }), { deadline: "2027-01-15" });
  // Lặp lại: giờ trống → 17:00 (như OGS-335); có giờ → dùng giờ đã chọn; chưa có ngày → hôm nay.
  assert.deepEqual(quickDueInput({ date: "2027-01-15", time: "", repeating: true, today }), { deadline: "2027-01-15", deadlineAt: "2027-01-15T10:00:00.000Z" });
  assert.deepEqual(quickDueInput({ date: "2027-01-15", time: "08:30", repeating: true, today }), { deadline: "2027-01-15", deadlineAt: "2027-01-15T01:30:00.000Z" });
  assert.deepEqual(quickDueInput({ date: null, time: null, repeating: true, today }), { deadline: today, deadlineAt: "2027-01-10T10:00:00.000Z" });
});

test("PIC: mặc định mình; đổi nơi lưu mà PIC không là thành viên → về mình", () => {
  const members = [{ id: "u1" }, { id: "u2" }];
  assert.equal(quickAssigneeValue("", members), "");
  assert.equal(quickAssigneeValue("u2", members), "u2");
  assert.equal(quickAssigneeValue("u9", members), "");
  // Đang nạp danh sách → giữ.
  assert.equal(quickAssigneeValue("u9", null), "u9");
});

test("ghi chú / link review: bắt đầu bằng http(s) → Link kết quả, còn lại → mô tả (AC6)", () => {
  assert.deepEqual(splitQuickNote(""), { text: "", links: [] });
  assert.deepEqual(splitQuickNote(null), { text: "", links: [] });
  assert.deepEqual(splitQuickNote("  https://drive.google.com/x  "), { text: "", links: ["https://drive.google.com/x"] });
  // Nhiều link (xuống dòng / khoảng trắng), bỏ link trùng; chữ hoa vẫn là link.
  assert.deepEqual(splitQuickNote("HTTPS://a.vn/1\nhttps://b.vn/2 HTTPS://a.vn/1"), { text: "", links: ["HTTPS://a.vn/1", "https://b.vn/2"] });
  // Bắt đầu bằng link, có thêm chữ → link vào Link kết quả, chữ vào mô tả.
  assert.deepEqual(splitQuickNote("https://a.vn/x xem bản 2"), { text: "xem bản 2", links: ["https://a.vn/x"] });
  // Không bắt đầu bằng link → cả ô vào mô tả (kể cả link ở giữa).
  assert.deepEqual(splitQuickNote("Xem https://a.vn"), { text: "Xem https://a.vn", links: [] });
  assert.deepEqual(splitQuickNote("ftp://a.vn"), { text: "ftp://a.vn", links: [] });
  // Chỉ "https://" không có địa chỉ → không phải link.
  assert.deepEqual(splitQuickNote("https:// abc"), { text: "https:// abc", links: [] });
  // Giới hạn 40 link như hàm tạo lõi.
  const many = Array.from({ length: 45 }, (_, i) => `https://a.vn/${i}`).join(" ");
  const split = splitQuickNote(many);
  assert.equal(split.links.length, QUICK_LINKS_MAX);
  assert.equal(split.text.split(" ").length, 5);
});

test("câu báo sau khi tạo: PIC là mình / người khác (AC5)", () => {
  assert.deepEqual(quickCreatedNotice({ viewerId: "u1", assigneeId: "u1", assigneeName: "An" }), { kind: "mine" });
  assert.deepEqual(quickCreatedNotice({ viewerId: "u1", assigneeId: null, assigneeName: null }), { kind: "mine" });
  assert.deepEqual(quickCreatedNotice({ viewerId: "u1", assigneeId: "u2", assigneeName: "Bình" }), { kind: "other", name: "Bình" });
});

test("ghi chú → HTML an toàn", () => {
  assert.equal(quickNoteHtml("  "), undefined);
  assert.equal(quickNoteHtml(null), undefined);
  assert.equal(quickNoteHtml("a <b>\nc & d"), "<p>a &lt;b&gt;</p><p>c &amp; d</p>");
});

test("Quick Add lưu qua hàm tạo lõi: quyền Không gian Khách hàng, Khách → Nhãn, PIC, chống trùng ở máy chủ (AC3, AC4, AC8)", () => {
  const src = readFileSync(join(__dirname, "..", "actions", "my-task-quick.ts"), "utf8");
  const body = src.slice(src.indexOf("export async function quickCreateMyTask"), src.indexOf("export async function listQuickClients"));
  // Không còn chặn Khách hàng ở form nhanh — hàm lõi kiểm vai trò (allowedAreas) + quyền tạo ở space Clients (resolveClientsTaskTarget).
  assert.match(src, /area: z\.enum\(WORK_AREAS\)/);
  assert.match(body, /createTaskCore\(/);
  assert.match(body, /\{ idempotencyKey \}/);
  assert.match(body, /customerId/);
  assert.match(body, /assigneeId: picId/);
  assert.match(body, /resultLinks: split\.links/);
  // Danh sách khách chỉ cho người có Không gian Khách hàng (OGS-330: vai trò nạp 1 lần, dùng chung cho listAreaSpaces).
  assert.match(src, /allowedAreas\(actor\)\.includes\("CLIENTS"\)/);
  assert.match(src, /listAreaSpaces\(session, "CLIENTS", actor\)/);
  // OGS-330: chỉ vai CEO giữ ô Khách hàng khi chưa có khách.
  assert.match(src, /keepWhenEmpty: ceoOpensAreaFor\(session, actor, "CLIENTS"\)/);
});
