import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidProjectCode,
  matchProjectColumns,
  maxProjectNumber,
  parseProjectFile,
  planProjects,
  projectPlanSignature,
  reconcileProjects,
  type ProjectImportContext,
  type ProjectRow,
} from "@/lib/import/project-import-model";
import { PROJECT_ERROR_LINES, referenceCsv, referenceXlsx, SAMPLE_LINES, SAMPLE_SERVICES, sampleCustomers } from "@/lib/import/project-import-fixtures";
import { PI_MESSAGES, piText } from "@/lib/import/project-import-i18n";
import { customerText, nextCodeText, ownerText, projectReconcileSheets, serviceText } from "@/lib/import/project-import-view";

// OGS-112 — luật thuần màn Nhập dự án trên dữ liệu GIẢ.

const CRM = { id: "crm1", label: "CRM – Khách hàng" };

function ctx(over: Partial<ProjectImportContext> = {}): ProjectImportContext {
  return {
    crmSpace: CRM,
    projects: [],
    customers: sampleCustomers().map((c, i) => ({ id: `c${i + 1}`, code: c.code, name: c.name })),
    services: SAMPLE_SERVICES.map((name, i) => ({ id: `s${i + 1}`, name, active: true })),
    users: [
      { id: "u-tt", username: "trang.nguyen", name: "Nguyễn Thu Trang", isMember: true },
      { id: "u-lan1", username: "lan.a", name: "Trần Thị Lan", isMember: true },
      { id: "u-lan2", username: "lan.b", name: "Lê Lan", isMember: true },
      { id: "u-out", username: "ngoai.space", name: "Người Ngoài", isMember: false },
    ],
    ...over,
  };
}

function rows(buf: Uint8Array, name = "SALES.xlsx"): ProjectRow[] {
  const r = parseProjectFile(name, buf);
  assert.equal(r.error, null, JSON.stringify(r.error));
  return r.rows!;
}

test("mẫu không xung đột: 21 dòng → 21 dự án Tạo, mã PRJ001–PRJ021 đúng file, đúng khách / dịch vụ / PIC, không gộp", () => {
  const plan = planProjects(rows(referenceXlsx(SAMPLE_LINES)), ctx());
  assert.deepEqual(plan.totals, { rows: 21, create: 21, error: 0 });
  assert.deepEqual(plan.entries.map((e) => e.projectCode), SAMPLE_LINES.map((l) => l[1]));
  for (const [i, e] of plan.entries.entries()) {
    const l = SAMPLE_LINES[i];
    assert.equal(e.action, "CREATE");
    assert.equal(e.customerMatched, `${l[0]} – ${l[2]}`);
    assert.equal(e.service.matched, l[4]);
    assert.equal(e.owner.matched, "Nguyễn Thu Trang");
    assert.equal(e.name, `${l[2]} – ${l[4]}`);
    assert.equal(e.data?.ownerId, "u-tt");
    assert.equal(e.data?.projectCode, l[1]);
  }
  // CUS006 có 3 dự án (3 dịch vụ) — 3 dự án riêng, cùng khách.
  const adiva = plan.entries.filter((e) => e.customerCode === "CUS006");
  assert.equal(adiva.length, 3);
  assert.equal(new Set(adiva.map((e) => e.data?.customerId)).size, 1);
  // Dòng tiêu đề nằm ở dòng 3 của tab (có tiêu đề lớn phía trên) → dòng dữ liệu đầu = dòng 4.
  assert.equal(plan.entries[0].rowNumber, 4);
});

test("cùng khách + cùng dịch vụ, khác Project_ID → vẫn 2 dự án (không gộp)", () => {
  const lines = [SAMPLE_LINES[0], [...SAMPLE_LINES[0]] as typeof SAMPLE_LINES[number]];
  lines[1][1] = "PRJ022";
  const plan = planProjects(rows(referenceXlsx(lines)), ctx());
  assert.deepEqual(plan.totals, { rows: 2, create: 2, error: 0 });
});

test("AC1: space đích đã có PRJ001 (dự án nội bộ) → dòng PRJ001 Lỗi, các dòng khác vẫn Tạo, tổng có lỗi (khoá Nhập)", () => {
  const plan = planProjects(rows(referenceXlsx(SAMPLE_LINES)), ctx({ projects: [{ id: "p-int", projectCode: "PRJ001", name: "OGS AI OS", isInternal: true }] }));
  assert.deepEqual(plan.totals, { rows: 21, create: 20, error: 1 });
  const e = plan.entries[0];
  assert.equal(e.action, "ERROR");
  assert.deepEqual(e.reasons, [{ key: "project.codeExistsInternal", vars: { code: "PRJ001", name: "OGS AI OS" } }]);
  assert.equal(e.data, null);
  assert.match(piText("vi")(e.reasons[0].key, e.reasons[0].vars), /dự án nội bộ “OGS AI OS”.*INT001/);
});

test("AC4: nhập lại cùng file (mã đã có trên OS) → mọi dòng Lỗi trùng mã", () => {
  const plan = planProjects(rows(referenceXlsx(SAMPLE_LINES)), ctx({
    projects: SAMPLE_LINES.map((l, i) => ({ id: `p${i}`, projectCode: l[1], name: `${l[2]} – ${l[4]}`, isInternal: false })),
  }));
  assert.deepEqual(plan.totals, { rows: 21, create: 0, error: 21 });
  assert.ok(plan.entries.every((e) => e.reasons.some((r) => r.key === "project.codeExists")));
});

test("bộ lỗi: mỗi dòng báo đúng xung đột; chỉ PRJ039 hợp lệ", () => {
  const plan = planProjects(rows(referenceXlsx(PROJECT_ERROR_LINES)), ctx());
  const keys = plan.entries.map((e) => e.reasons.map((r) => r.key));
  assert.deepEqual(keys, [
    ["project.codeEmpty"],
    ["project.codeInvalid"],
    ["project.codeDupFile"],
    ["project.codeDupFile"],
    ["customer.notFound"],
    ["customer.mismatch"],
    ["service.notFound"],
    ["service.empty"],
    ["owner.notFound"],
    ["owner.notMember"],
    ["customer.codeInvalid"],
    [],
  ]);
  assert.equal(plan.totals.error, 11);
  assert.equal(plan.entries[11].action, "CREATE");
  assert.deepEqual(plan.entries[2].reasons[0].vars, { rows: "6, 7" });
});

test("AC5: PIC chưa là thành viên space đích → Lỗi (khoá Nhập)", () => {
  const c = ctx();
  c.users = c.users.map((u) => (u.id === "u-tt" ? { ...u, isMember: false } : u));
  const plan = planProjects(rows(referenceXlsx(SAMPLE_LINES)), c);
  assert.equal(plan.totals.error, 21);
  assert.ok(plan.entries.every((e) => e.reasons.length === 1 && e.reasons[0].key === "owner.notMember"));
  assert.match(piText("vi")("owner.notMember", plan.entries[0].reasons[0].vars), /chưa là thành viên không gian đích/);
});

test("PIC ghép ra hơn 1 người → Lỗi; PIC trống → cảnh báo, vẫn Tạo, không PIC", () => {
  const base = SAMPLE_LINES[0];
  const lan = [...base] as typeof base; lan[5] = "Lan";
  const blank = [...base] as typeof base; blank[1] = "PRJ002"; blank[5] = "";
  const plan = planProjects(rows(referenceXlsx([lan, blank])), ctx());
  assert.equal(plan.entries[0].reasons[0].key, "owner.ambiguous");
  assert.equal(plan.entries[1].action, "CREATE");
  assert.equal(plan.entries[1].data?.ownerId, null);
  assert.deepEqual(plan.entries[1].warnings, [{ key: "owner.empty" }]);
  assert.equal(ownerText(plan.entries[1], piText("vi")), "Trống");
});

test("dịch vụ ngừng dùng → vẫn gán + cảnh báo; khớp bỏ dấu / hoa thường", () => {
  const c = ctx();
  c.services = c.services.map((s) => (s.name === "Livestream" ? { ...s, active: false } : s));
  const l = [...SAMPLE_LINES[0]] as typeof SAMPLE_LINES[number]; l[4] = "livestream";
  const plan = planProjects(rows(referenceXlsx([l])), c);
  assert.equal(plan.entries[0].action, "CREATE");
  assert.equal(plan.entries[0].service.matched, "Livestream");
  assert.equal(plan.entries[0].warnings[0].key, "service.inactive");
});

test("mã dự án: đúng dạng mã OS tự cấp", () => {
  for (const ok of ["PRJ001", "PRJ021", "PRJ999", "PRJ1000"]) assert.ok(isValidProjectCode(ok), ok);
  for (const bad of ["PRJ1", "PRJ01", "PRJ0001", "PRJ000", "prj001", "PRJ-001", "P1", "", "INT001"]) assert.ok(!isValidProjectCode(bad), bad);
  assert.equal(maxProjectNumber(["PRJ001", "PRJ021", "PRJ1", "X"]), 21);
  assert.equal(nextCodeText(21), "PRJ022");
});

test("Project_ID / Customer_ID viết thường trong file → chuẩn hoá chữ hoa", () => {
  const l = [...SAMPLE_LINES[0]] as typeof SAMPLE_LINES[number]; l[0] = "cus001"; l[1] = "prj001";
  const plan = planProjects(rows(referenceXlsx([l])), ctx());
  assert.equal(plan.entries[0].projectCode, "PRJ001");
  assert.equal(plan.entries[0].action, "CREATE");
});

test("đọc file: .csv như .xlsx; thiếu cột / tab / sai đuôi / quá lớn / file rỗng → báo lý do", () => {
  const fromCsv = rows(referenceCsv(SAMPLE_LINES), "SALES - Customer & Deal Reference.csv");
  assert.equal(fromCsv.length, 21);
  assert.equal(fromCsv[0].projectCode, "PRJ001");
  assert.equal(parseProjectFile("a.pdf", new Uint8Array([1])).error?.key, "file.type");
  assert.equal(parseProjectFile("a.csv", new Uint8Array()).error?.key, "file.empty");
  assert.equal(parseProjectFile("a.xlsx", new Uint8Array(3 * 1024 * 1024)).error?.key, "file.tooBig");
  assert.equal(parseProjectFile("a.xlsx", new TextEncoder().encode("hello")).error?.key, "file.unreadable");
  const noTab = parseProjectFile("a.xlsx", referenceXlsx(SAMPLE_LINES, { sheetName: "Khác" }));
  assert.equal(noTab.error?.key, "file.missingTab");
  const header = ["Customer_ID", "Tên khách hàng", "Dịch vụ / Service Category", "Phụ trách / Account Owner"];
  const noCol = parseProjectFile("a.xlsx", referenceXlsx([], { header }));
  assert.equal(noCol.error?.key, "file.missingColumns");
  assert.match(String(noCol.error?.vars?.columns), /Project_ID/);
  assert.equal(parseProjectFile("a.xlsx", referenceXlsx([])).error?.key, "file.noRows");
});

test("cột hai thứ tiếng khớp từng nửa; cột PIC riêng cũng nhận", () => {
  const m = matchProjectColumns(["Project_ID", "Customer ID", "Tên khách hàng", "Service Category", "PIC"]);
  assert.deepEqual(m.missing, []);
  assert.equal(m.colOf.get("service"), 3);
  assert.equal(m.colOf.get("owner"), 4);
});

test("mã kết quả: đổi id khách trên OS (cùng mã) → khác mã kết quả", () => {
  const r = rows(referenceXlsx(SAMPLE_LINES));
  const a = projectPlanSignature(planProjects(r, ctx()), CRM.id);
  const c2 = ctx();
  c2.customers[0] = { ...c2.customers[0], id: "c-moi" };
  assert.notEqual(a, projectPlanSignature(planProjects(r, c2), CRM.id));
  assert.equal(a, projectPlanSignature(planProjects(r, ctx()), CRM.id));
  assert.notEqual(a, projectPlanSignature(planProjects(r, ctx()), "crm2"));
});

test("đối soát đọc lại: khớp mã + khách + dịch vụ + PIC", () => {
  const planned = [{ projectCode: "PRJ001", name: "x", customerId: "c1", serviceCategoryId: "s1", ownerId: "u" }];
  assert.equal(reconcileProjects(planned, [{ projectCode: "PRJ001", serviceCategoryId: "s1", ownerId: "u", customerIds: ["c1"] }]), 1);
  assert.equal(reconcileProjects(planned, [{ projectCode: "PRJ001", serviceCategoryId: "s2", ownerId: "u", customerIds: ["c1"] }]), 0);
  assert.equal(reconcileProjects(planned, [{ projectCode: "PRJ001", serviceCategoryId: "s1", ownerId: "u", customerIds: ["c1", "c2"] }]), 0);
  assert.equal(reconcileProjects(planned, []), 0);
});

test("chữ VI / EN: cùng bộ khoá, mọi mã lý do / cảnh báo của bộ phân loại có câu", () => {
  assert.deepEqual(Object.keys(PI_MESSAGES.en).sort(), Object.keys(PI_MESSAGES.vi).sort());
  const plan = planProjects(rows(referenceXlsx(PROJECT_ERROR_LINES)), ctx({ projects: [{ id: "p", projectCode: "PRJ039", name: "x", isInternal: false }] }));
  const keys = new Set(plan.entries.flatMap((e) => [...e.reasons, ...e.warnings].map((i) => i.key)));
  for (const k of [...keys, "project.codeExistsInternal", "project.nameTooLong", "customer.codeEmpty", "service.inactive", "owner.empty", "owner.ambiguous"]) {
    for (const loc of ["vi", "en"] as const) assert.ok(k in PI_MESSAGES[loc], `${loc}: thiếu ${k}`);
  }
  for (const loc of ["vi", "en"] as const) {
    const t = piText(loc);
    for (const e of plan.entries) for (const i of e.reasons) assert.doesNotMatch(t(i.key, i.vars), /\{\w+\}/);
  }
});

test("báo cáo đối soát: mỗi dự án 1 dòng, đối soát x/y, bộ đếm + mã kế tiếp, trạng thái mặc định ghi rõ, ô chữ thoát công thức", () => {
  const plan = planProjects(rows(referenceXlsx(SAMPLE_LINES)), ctx());
  const view = {
    code: "IMP-20261210-001", fileName: "=SALES.xlsx", status: "DONE" as const, confirmedBy: "Admin", confirmedAt: "2026-12-10T03:00:00Z",
    rolledBackBy: null, rolledBackAt: null, crmSpace: CRM.label, totals: plan.totals, reconcile: { expected: 21, matched: 21 }, counterAfter: 21,
  };
  const [detail, info] = projectReconcileSheets(view, plan.entries, "vi");
  assert.equal(detail.rows.length, 22);
  assert.deepEqual(detail.rows[1].slice(1, 3), ["PRJ001", "PRJ001"]);
  assert.match(String(detail.rows[1][7]), /mặc định hệ thống/);
  const infoText = info.rows.map((r) => r.join(" | ")).join("\n");
  assert.match(infoText, /21\/21/);
  assert.match(infoText, /PRJ022/);
  assert.match(infoText, /'=SALES\.xlsx/);
  const t = piText("en");
  assert.equal(customerText({ customerMatched: null, customerCode: "CUS099", customerName: "X" }, t), "Not found (CUS099 – X)");
  assert.equal(serviceText({ service: { raw: "TikTok", matched: null } }, t), "Not in catalog (“TikTok”)");
});
