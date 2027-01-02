import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  brandNamesFact,
  client360Brands,
  clientStageOf,
  ddmm,
  focusTasks,
  initialOf,
  isSignedMainContract,
  percentOf,
  priorityCode,
  workProgress,
  workingLinkSummary,
} from "./client-360-model";
import { buildClientsOverview, clientFinance, heldMoneyKind, type ClientsOverviewProjectInput } from "./clients-overview-model";
import { DEFAULT_WORKING_LINK_COLUMNS } from "./customer-working-link-column-model";
import type { TreeSubtask, TreeTask } from "./clients-work-tree-model";
import type { WorkingLinkCell } from "./customer-working-link-model";

// OGS-358 — tab Client 360: 4 ô số, Tiến độ công việc, Việc cần chú ý, Working link, Tài chính (spec mục 6, AC2 / AC5 / AC8).

const TODAY = "2026-12-29";
const an = { id: "u1", name: "Thu Trang" };

function task(id: string, over: Partial<TreeTask> = {}): TreeTask {
  return {
    id,
    code: `TASK-${id}`,
    title: `Việc ${id}`,
    spaceId: "s1",
    status: "TODO",
    assignee: an,
    due: null,
    customerId: "c1",
    projectId: null,
    brandId: null,
    source: null,
    subtasks: [],
    ...over,
  };
}

const sub = (id: string, status: string, over: Partial<TreeSubtask> = {}): TreeSubtask => ({ id, code: "", title: id, status, assignee: null, due: null, ...over });

// ---------- 4 ô số ----------

test("ô Nhãn hàng: tên Brand nối dấu phẩy; không có → null", () => {
  assert.equal(brandNamesFact(["Collagen"]), "Collagen");
  assert.equal(brandNamesFact(["Collagen", "Vitamin C"]), "Collagen, Vitamin C");
  assert.equal(brandNamesFact([]), null);
});

test("HĐ đã ký: chỉ HĐ chính từ Đã ký trở đi; bỏ phụ lục, Hủy, Đang review, Chờ ký", () => {
  for (const s of ["Đã ký", "Đang thực hiện", "Đang nghiệm thu", "Hoàn thành", "Đã thanh lý", "Tạm dừng"]) {
    assert.equal(isSignedMainContract({ kind: "CONTRACT", status: s }), true, s);
  }
  for (const s of ["Đang review HD", "Chờ ký", "Hủy"]) assert.equal(isSignedMainContract({ kind: "CONTRACT", status: s }), false, s);
  assert.equal(isSignedMainContract({ kind: "ANNEX", status: "Đã ký" }), false);
});

test("Working link: x Active · y Closed (không ở Closed = Active), 5 link Active đầu tiên kèm Type · Source", () => {
  const cols = DEFAULT_WORKING_LINK_COLUMNS.map((c) => ({ ...c, options: [...c.options] }));
  const rows: { id: string; name: string; url: string; cells: Record<string, WorkingLinkCell> }[] = [
    { id: "l1", name: "Brief Recap 0810", url: "https://a", cells: { wlc_type: ["wlo_type_brief"], wlc_source: "wlo_src_internal", wlc_status: "wlo_st_active" } },
    { id: "l2", name: "Hợp đồng", url: "https://b", cells: { wlc_status: "wlo_st_closed" } },
    { id: "l3", name: "Không trạng thái", url: "https://c", cells: {} },
    ...["l4", "l5", "l6", "l7"].map((id) => ({ id, name: id, url: `https://${id}`, cells: { wlc_status: "wlo_st_active" } })),
  ];
  const s = workingLinkSummary(cols, rows);
  assert.equal(s.active, 6);
  assert.equal(s.closed, 1);
  assert.deepEqual(
    s.top.map((l) => l.id),
    ["l1", "l3", "l4", "l5", "l6"],
  );
  assert.equal(s.top[0].meta, "Brief · Internal");
  assert.equal(s.top[1].meta, "");
  // Cột Type ẩn → không ghi Type.
  const hidden = cols.map((c) => (c.key === "type" ? { ...c, hidden: true } : c));
  assert.equal(workingLinkSummary(hidden, rows).top[0].meta, "Internal");
  assert.deepEqual(workingLinkSummary(cols, []), { active: 0, closed: 0, top: [] });
});

test("Nhãn hàng & dự án: số dự án mở được + có HĐ chính đã ký không", () => {
  const brands = client360Brands(
    [
      { id: "b1", name: "Collagen", projects: [{ id: "p1" }, { id: "p2" }] },
      { id: "b2", name: "Mới", projects: [] },
    ],
    new Set(["p2"]),
  );
  assert.deepEqual(brands, [
    { id: "b1", name: "Collagen", projectCount: 2, signed: true },
    { id: "b2", name: "Mới", projectCount: 0, signed: false },
  ]);
});

test("hàng trạng thái CRM: Ngưng hoạt động / Đã hủy tô bước Đã kết thúc", () => {
  assert.equal(clientStageOf("PITCHING"), "pitching");
  assert.equal(clientStageOf("NEGOTIATING"), "negotiating");
  assert.equal(clientStageOf("ACTIVE"), "active");
  assert.equal(clientStageOf("PAUSED"), "paused");
  assert.equal(clientStageOf("INACTIVE"), "ended");
  assert.equal(clientStageOf("CANCELLED"), "ended");
});

// ---------- Tiến độ công việc ----------

test("Tiến độ: việc + việc con theo trạng thái riêng; bỏ Hủy và việc đã lưu trữ; % = Xong ÷ tổng; ô nhỏ Việc mở / Chờ xử lý / Quá hạn", () => {
  const tasks = [
    task("1", { status: "IN_PROGRESS", due: "2026-12-20", subtasks: [sub("s1", "DONE", { due: "2026-12-01" }), sub("s2", "TODO", { due: "2026-12-28" })] }),
    task("2", { status: "BLOCKED" }),
    task("3", { status: "IN_REVIEW", due: TODAY }),
    task("4", { status: "DONE", due: "2026-12-01" }),
    task("5", { status: "CANCELLED", subtasks: [sub("s3", "IN_PROGRESS")] }),
    task("6", { status: "TODO", archived: true, subtasks: [sub("s4", "TODO")] }),
    task("7", { status: "TODO", subtasks: [sub("s5", "TODO", { archived: true })] }),
  ];
  const p = workProgress(tasks, TODAY);
  assert.deepEqual(
    p.lines.map((l) => [l.status, l.count]),
    [
      ["TODO", 2],
      ["IN_PROGRESS", 2],
      ["BLOCKED", 1],
      ["IN_REVIEW", 1],
      ["DONE", 2],
    ],
  );
  assert.equal(p.total, 8);
  assert.equal(p.done, 2);
  assert.equal(p.percent, 25);
  assert.equal(p.open, 6);
  assert.equal(p.pending, 2);
  // Quá hạn: việc 1 (20/12) + việc con s2 (28/12); hạn đúng hôm nay chưa quá; việc Xong không tính.
  assert.equal(p.overdue, 2);
});

test("Tiến độ: khách không có việc → 0%, không chia cho 0; mockup 1/9 → 11%", () => {
  const empty = workProgress([], TODAY);
  assert.equal(empty.total, 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.open, 0);
  assert.equal(percentOf(1, 9), 11);
  assert.equal(percentOf(0, 0), 0);
});

// ---------- Việc cần chú ý ----------

test("Việc cần chú ý: chỉ việc chính chưa Xong / Hủy / lưu trữ; quá hạn → P0 / P1 → hạn gần → không hạn; tối đa 5", () => {
  const tasks = [
    task("a", { priority: "MEDIUM", due: "2027-01-05" }),
    task("b", { priority: "HIGH", due: "2027-01-10" }),
    task("c", { priority: "LOW", due: "2026-12-20" }),
    task("d", { priority: "HIGH", due: null }),
    task("e", { priority: "MEDIUM", due: "2027-01-02", status: "IN_REVIEW" }),
    task("f", { priority: "CRITICAL", due: "2027-02-01", status: "BLOCKED" }),
    task("g", { priority: "MEDIUM", due: null }),
    task("x", { status: "DONE", due: "2026-12-01", priority: "HIGH" }),
    task("y", { status: "CANCELLED", priority: "HIGH" }),
    task("z", { archived: true, priority: "HIGH", due: "2026-12-01" }),
  ];
  const all = focusTasks(tasks, TODAY, 10);
  assert.deepEqual(
    all.map((f) => f.id),
    ["c", "f", "b", "d", "e", "a", "g"],
  );
  assert.equal(all[0].overdue, true);
  assert.deepEqual(
    focusTasks(tasks, TODAY).map((f) => f.id),
    ["c", "f", "b", "d", "e"],
  );
  const top = focusTasks(tasks, TODAY)[2];
  assert.deepEqual(
    { code: top.code, pic: top.picName, priority: top.priority, status: top.status, due: ddmm(top.due), spaceId: top.spaceId },
    { code: "TASK-b", pic: "Thu Trang", priority: "P1", status: "TODO", due: "10/01", spaceId: "s1" },
  );
  assert.deepEqual(focusTasks([], TODAY), []);
});

test("mã ưu tiên P0–P3; chữ cái đầu; dd/MM", () => {
  assert.equal(priorityCode("CRITICAL"), "P0");
  assert.equal(priorityCode("HIGH"), "P1");
  assert.equal(priorityCode("MEDIUM"), "P2");
  assert.equal(priorityCode("LOW"), "P3");
  assert.equal(priorityCode(undefined), "P2");
  assert.equal(initialOf("adiva"), "A");
  assert.equal(initialOf("  "), "?");
  assert.equal(ddmm("2026-12-28"), "28/12");
  assert.equal(ddmm(null), "");
});

// ---------- Tài chính ----------

test("OGS-447 Tài chính: Còn phải thu = tổng còn nợ trên hóa đơn; % = Đã thu ÷ Giá trị HĐ làm tròn; Giá trị HĐ 0 → null (hiện \"—\")", () => {
  assert.deepEqual(clientFinance(45_000_000, { received: 21_000_000, outstanding: 3_300_000 }), {
    contractValue: 45_000_000,
    received: 21_000_000,
    outstanding: 3_300_000,
    percent: 47,
    depositReceived: 0,
    collectionReceived: 0,
  });
  // AC4: khách chưa có hợp đồng (Adiva — hóa đơn nhập từ FO chưa gắn HĐ): Giá trị HĐ 0, không số âm, % = null.
  assert.deepEqual(clientFinance(0, { received: 104_512_757, outstanding: 0 }), {
    contractValue: 0,
    received: 104_512_757,
    outstanding: 0,
    percent: null,
    depositReceived: 0,
    collectionReceived: 0,
  });
  assert.deepEqual(clientFinance(0, {}), { contractValue: 0, received: 0, outstanding: 0, percent: null, depositReceived: 0, collectionReceived: 0 });
});

// OGS-378 — cách A: Đã thu / Còn phải thu / % chỉ tính tiền dịch vụ; Tiền cọc, Thu hộ thành 2 dòng riêng.
const finProject = (over: Partial<ClientsOverviewProjectInput> & { id: string }): ClientsOverviewProjectInput => ({
  spaceId: "sp",
  code: over.id,
  name: over.id,
  customerId: "c1",
  brandName: null,
  services: [],
  startDate: null,
  contractStatus: "Đang thực hiện",
  canOpen: true,
  contracts: [{ id: `k-${over.id}`, kind: "CONTRACT", status: "Đang thực hiện", valueExVat: 40_000_000, signedDate: null, createdAt: "2026-01-01T00:00:00Z" }],
  received: 0,
  outstanding: 0,
  acceptance: [],
  ...over,
});

test("AC5: dịch vụ đã thu 10tr + Đặt cọc 5tr + Thu hộ 2tr → Đã thu 10tr, Tiền cọc 5tr, Thu hộ 2tr; Còn phải thu và % chỉ theo dịch vụ", () => {
  // loadProjectMoney: Đã thu của dự án vẫn gồm mọi hóa đơn (17tr) + tách riêng phần Đặt cọc / Thu hộ.
  assert.equal(heldMoneyKind("REVENUE"), null);
  assert.equal(heldMoneyKind("DEPOSIT"), "deposit");
  assert.equal(heldMoneyKind("COLLECTION_3388"), "collection");
  assert.equal(heldMoneyKind("FINANCIAL_INCOME"), null);
  assert.equal(heldMoneyKind("OTHER_INCOME"), null);
  const overview = buildClientsOverview({
    customers: [{ id: "c1", name: "Khách A" }],
    brands: [],
    canSeeMoney: true,
    today: TODAY,
    projects: [finProject({ id: "p1", received: 17_000_000, depositReceived: 5_000_000, collectionReceived: 2_000_000 })],
  });
  // Thẻ Đã thu của tab Tổng quan cũ giữ số cũ (G2) — chỉ clientFinance tách.
  assert.equal(overview.totals.received, 17_000_000);
  // OGS-447: tiền đã thu lấy theo hóa đơn của khách (CustomerInvoiceMoney) — phần cọc / thu hộ vẫn tách như OGS-378.
  assert.deepEqual(clientFinance(overview.totals.contractValue, { received: 17_000_000, outstanding: 6_000_000, depositReceived: 5_000_000, collectionReceived: 2_000_000 }), {
    contractValue: 40_000_000,
    received: 10_000_000,
    outstanding: 6_000_000,
    percent: 25,
    depositReceived: 5_000_000,
    collectionReceived: 2_000_000,
  });
});

test("AC6: hóa đơn dịch vụ trả bằng cọc cấn trừ vẫn vào Đã thu, không đếm 2 lần; dự án không mở được / đã kết thúc không cộng tiền cọc", () => {
  const overview = buildClientsOverview({
    customers: [{ id: "c1", name: "Khách A" }],
    brands: [],
    canSeeMoney: true,
    today: TODAY,
    projects: [
      // Hóa đơn Đặt cọc thu 5tr; hóa đơn dịch vụ 5tr trả bằng cọc cấn trừ (vẫn là hóa đơn Dịch vụ, đã thu 5tr) → Đã thu của dự án 10tr.
      finProject({ id: "p1", received: 10_000_000, depositReceived: 5_000_000 }),
      finProject({ id: "p2", canOpen: false, received: 9_000_000, depositReceived: 9_000_000 }),
      finProject({ id: "p3", contractStatus: "Đã thanh lý", received: 3_000_000, collectionReceived: 3_000_000 }),
    ],
  });
  // Giá trị HĐ chỉ theo dự án đang chạy mở được (như cũ); tiền theo hóa đơn: dịch vụ trả bằng cọc cấn trừ vẫn vào Đã thu, không đếm 2 lần.
  assert.equal(overview.totals.contractValue, 40_000_000);
  const f = clientFinance(overview.totals.contractValue, { received: 10_000_000, depositReceived: 5_000_000 });
  assert.equal(f.received, 5_000_000);
  assert.equal(f.depositReceived, 5_000_000);
  assert.equal(f.collectionReceived, 0);
  assert.equal(f.received + f.depositReceived + f.collectionReceived, 10_000_000);
});

test("không quyền tiền: tổng không có khoá Tiền cọc / Thu hộ", () => {
  const overview = buildClientsOverview({
    customers: [{ id: "c1", name: "Khách A" }],
    brands: [],
    canSeeMoney: false,
    today: TODAY,
    projects: [finProject({ id: "p1", received: 7_000_000, depositReceived: 5_000_000, collectionReceived: 2_000_000 })],
  });
  assert.equal("depositReceived" in overview.totals, false);
  assert.equal("collectionReceived" in overview.totals, false);
  assert.equal(JSON.stringify(overview).includes("5000000"), false);
});

// ---------- Nối dây (quyền tiền, CSS) ----------

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

test("AC3 + OGS-398: không có vai CEO / Tài chính → không tính khối Tài chính, không gửi số tiền (không còn bảng Dự án / Doanh thu theo HĐ)", () => {
  const server = read("src/lib/crm/client-360-server.ts");
  assert.match(server, /finance: viewer\.canSeeClientFinance \? clientFinance\(overview\.overview\.totals\.contractValue, invoiceMoney\?\.get\(row\.id\) \?\? EMPTY_CUSTOMER_INVOICE_MONEY\) : null,/);
  // OGS-447: không được xem tiền → không đọc hóa đơn.
  assert.match(server, /viewer\.canSeeClientFinance \? loadCustomerInvoiceMoney\(\[row\.id\]\) : Promise\.resolve\(null\)/);
  assert.match(server, /loadClientsOverview\(session, \[row\], row\.id, viewer\.canSeeClientFinance\)/);
  // Không trả nguyên overview (có contractValue từng dự án) ra trình duyệt.
  assert.doesNotMatch(server, /overview: overview|projects: overview\.overview\.projects/);
  const page = read("src/app/(dashboard)/spaces/[spaceId]/customers/page.tsx");
  assert.match(page, /loadClient360\(session, spaceId, viewer, rows, selected\.id\)/);
  assert.doesNotMatch(page, /loadClientsOverview/);
  const ui = read("src/components/clients/clients-overview-tab.tsx");
  assert.match(ui, /\{finance && <FinancePanel finance=\{finance\} \/>\}/);
  // OGS-378: 2 dòng Tiền cọc / Thu hộ.
  assert.match(ui, /<Money value=\{finance\.depositReceived\} \/>/);
  assert.match(ui, /<Money value=\{finance\.collectionReceived\} \/>/);
  // Tiến độ: cùng nguồn + khối việc với tab Công việc.
  assert.match(server, /loadClientsWorkTree\(session, rows, \[row\.id\], \{ areas: viewer\.workAreas \}\)/);
});

test("CSS Client 360: mọi selector khoá trong khung .c360 (kể cả trong @media)", () => {
  const css = read("src/components/clients/client-360.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/(^|})\s*([^{}@]+)\{/g)].map((m) => m[2].trim()).filter(Boolean);
  assert.ok(selectors.length > 40);
  for (const group of selectors) for (const sel of group.split(",")) assert.match(sel.trim(), /^\.c360(\s|$|\.)/, sel);
  // Điểm ngắt mockup: ≤ 900px 1 cột, ≤ 600px 4 ô số thành 2 cột.
  assert.match(css, /@media \(max-width: 900px\) \{\s*\.c360 \.two \{\s*grid-template-columns: 1fr;/);
  assert.match(css, /@media \(max-width: 600px\) \{[\s\S]*\.c360 \.c360facts \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
});

test("OGS-425: nút 4 dải trạng thái = 'Tạm hoãn / Đã hủy' (EN 'Pending / Cancel'), chữ trong nút không ngắt giữa chừng", () => {
  const vi = JSON.parse(read("messages/vi.json"));
  const en = JSON.parse(read("messages/en.json"));
  assert.equal(vi.components.clients.c360.stage.paused, "Tạm hoãn / Đã hủy");
  assert.equal(en.components.clients.c360.stage.paused, "Pending / Cancel");
  const css = read("src/components/clients/client-360.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(css, /\.c360 \.stagepath \{[^}]*flex-wrap: wrap;/);
  assert.match(css, /\.c360 \.stagepath li \{[^}]*flex: none;/);
  assert.match(css, /\.c360 \.stagepath button \{[^}]*white-space: nowrap;/);
});
