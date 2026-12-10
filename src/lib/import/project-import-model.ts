// Màn "Nhập dự án" (Cài đặt space → Nhập dự án, chỉ Admin — OGS-112) — THUẦN (test: project-import-model.test.ts).
// Đọc tab "Customer & Deal Reference" của SALES Sheet: MỖI DÒNG = 1 dự án, Project_ID = mã dự án chính thức (không cấp mã khác, không
// ghi "Mã cũ"). Không gộp dòng (2 dự án cùng khách + cùng dịch vụ vẫn là 2 dự án — định danh bằng Project_ID).
// Mỗi dòng: Tạo hoặc Lỗi. Lỗi ở BẤT KỲ dòng nào → khoá nút Nhập cả lô (không ghi đè, không tự bỏ dòng):
// - Project_ID trống / sai dạng (PRJ + 3 chữ số, như mã OS tự cấp) / trùng trong file / đã có trên OS (kể cả dự án nội bộ PRJ001).
// - Customer_ID trống / sai dạng / không có trong space CRM / tên trong file khác tên khách trên OS.
// - Dịch vụ trống / không có trong danh mục Service Category của space CRM.
// - PIC không ghép được / ghép ra hơn 1 người / chưa là thành viên space đích. PIC trống → cảnh báo (dự án không có PIC).
// Tên dự án = "Tên khách – Dịch vụ" (file không có cột tên — PO chốt Q2). Trạng thái = mặc định hệ thống (file không có cột trạng thái),
// ngày bắt đầu / kết thúc trống, cột Giá trị bỏ qua.

import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { valueKey } from "@/lib/import/import-model";
import { findSheet, parseCsv, readXlsx, type Table } from "@/lib/import/table-reader";
import { headerKey, REFERENCE_CODE_RE } from "@/lib/import/sales-reference-model";
import { matchOwner } from "@/lib/import/customer-import-model";
import { formatProjectCode } from "@/lib/projects/project-code-model";
import {
  projectTotalsOf,
  REFERENCE_SHEET_NAME,
  type Issue,
  type ProjectEntry,
  type ProjectTotals,
} from "@/lib/import/project-import-view";

// ---------- File nguồn ----------

/** Giới hạn file: 2 MB, 500 dòng dữ liệu (như màn Nhập khách). Kiểm ở máy chủ. */
export const PROJECT_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const PROJECT_IMPORT_MAX_ROWS = 500;

/** Tên dự án tối đa (cột space_project.name). */
export const PROJECT_NAME_MAX = 160;

export type ProjectField = "projectCode" | "customerCode" | "customerName" | "service" | "owner";

/** Cột đọc (các cột khác — Ngành, Đầu mối, Nguồn, Giá trị… — bỏ qua). Cột hai thứ tiếng khớp cả tên đầy đủ lẫn từng nửa. */
export const PROJECT_COLUMNS: readonly { field: ProjectField; headers: readonly string[] }[] = [
  { field: "projectCode", headers: ["Project_ID"] },
  { field: "customerCode", headers: ["Customer_ID"] },
  { field: "customerName", headers: ["Tên khách hàng"] },
  { field: "service", headers: ["Dịch vụ / Service Category"] },
  { field: "owner", headers: ["Phụ trách / Account Owner", "PIC"] },
];

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

function headerVariants(raw: string): { full: string; parts: string[] } {
  const full = headerKey(raw);
  const parts = full.includes("/") ? full.split("/").map((p) => p.trim()).filter(Boolean) : [];
  return { full, parts };
}

/** Dòng tiêu đề → vị trí từng cột (khớp tên đầy đủ trước, rồi tới từng nửa); thiếu cột → `missing`. */
export function matchProjectColumns(header: readonly string[]): { colOf: Map<ProjectField, number>; missing: string[] } {
  const cells = header.map((h) => headerVariants(String(h ?? "")));
  const colOf = new Map<ProjectField, number>();
  const missing: string[] = [];
  const used = new Set<number>();
  for (const col of PROJECT_COLUMNS) {
    const names = new Set(col.headers.flatMap((h) => { const v = headerVariants(h); return [v.full, ...v.parts]; }));
    let idx = cells.findIndex((c, i) => !used.has(i) && c.full !== "" && names.has(c.full));
    if (idx < 0) idx = cells.findIndex((c, i) => !used.has(i) && c.parts.some((p) => names.has(p)));
    if (idx >= 0) { colOf.set(col.field, idx); used.add(idx); }
    else missing.push(col.headers[0]);
  }
  return { colOf, missing };
}

export interface ProjectRow {
  /** Số dòng trên tab (dòng 1 = dòng đầu của tab). */
  rowNumber: number;
  projectCode: string;
  customerCode: string;
  customerName: string;
  service: string;
  owner: string;
}

export type ProjectReadResult = { rows: ProjectRow[]; error: null } | { rows: null; error: Issue };

/** Bảng của tab (dòng tiêu đề có thể không phải dòng 1) → dòng dữ liệu. Thiếu cột / không có dòng / quá số dòng → `error`. */
export function readProjectTable(table: Table): ProjectReadResult {
  let headerIdx = -1;
  let cols = matchProjectColumns(table[0] ?? []);
  for (let i = 0; i < Math.min(10, table.length); i++) {
    const m = matchProjectColumns(table[i] ?? []);
    if (m.missing.length === 0) { headerIdx = i; cols = m; break; }
  }
  if (headerIdx < 0) return { rows: null, error: { key: "file.missingColumns", vars: { tab: REFERENCE_SHEET_NAME, columns: cols.missing.map((c) => `“${c}”`).join(", ") } } };
  const rows: ProjectRow[] = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !clean(c))) continue;
    const get = (f: ProjectField) => clean(cells[cols.colOf.get(f)!]);
    rows.push({
      rowNumber: i + 1,
      projectCode: get("projectCode").toUpperCase(),
      customerCode: get("customerCode").toUpperCase(),
      customerName: get("customerName"),
      service: get("service"),
      owner: get("owner"),
    });
  }
  if (rows.length === 0) return { rows: null, error: { key: "file.noRows", vars: { tab: REFERENCE_SHEET_NAME } } };
  if (rows.length > PROJECT_IMPORT_MAX_ROWS) return { rows: null, error: { key: "file.tooManyRows", vars: { max: PROJECT_IMPORT_MAX_ROWS, count: rows.length } } };
  return { rows, error: null };
}

/**
 * File tải lên → dòng của tab. .xlsx: tìm đúng tab; .csv (Google Sheets tải 1 tab): cả file là tab đó. Kiểm đuôi file, 2 MB, đọc được,
 * tab, cột, 500 dòng. Không ném lỗi — trả Issue để màn hình báo đúng lý do.
 */
export function parseProjectFile(fileName: string, buf: Uint8Array): ProjectReadResult {
  const lower = fileName.toLowerCase();
  const kind = lower.endsWith(".xlsx") ? "xlsx" : lower.endsWith(".csv") ? "csv" : null;
  if (!kind) return { rows: null, error: { key: "file.type" } };
  if (buf.byteLength > PROJECT_IMPORT_MAX_BYTES) return { rows: null, error: { key: "file.tooBig", vars: { max: 2 } } };
  if (buf.byteLength === 0) return { rows: null, error: { key: "file.empty" } };
  try {
    if (kind === "csv") return readProjectTable(parseCsv(new TextDecoder("utf-8").decode(buf)));
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) return { rows: null, error: { key: "file.unreadable" } };
    const sheets = readXlsx(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
    const table = findSheet(sheets, REFERENCE_SHEET_NAME);
    if (!table) {
      const names = [...sheets.keys()].map((n) => `“${n}”`).join(", ");
      return { rows: null, error: { key: "file.missingTab", vars: { tab: REFERENCE_SHEET_NAME, tabs: names || "—" } } };
    }
    return readProjectTable(table);
  } catch {
    return { rows: null, error: { key: "file.unreadable" } };
  }
}

// ---------- Dữ liệu OS ----------

export interface ProjectImportContext {
  /** Space CRM tra khách + danh mục dịch vụ. */
  crmSpace: { id: string; label: string };
  /** Mọi dự án có mã của space đích (kể cả dự án nội bộ). */
  projects: { id: string; projectCode: string; name: string; isInternal: boolean }[];
  /** Mọi khách của space CRM. */
  customers: { id: string; code: string | null; name: string }[];
  /** Danh mục Service Category của space CRM. */
  services: { id: string; name: string; active: boolean }[];
  /** Người dùng OS (người thật, chưa khoá); isMember = thành viên space ĐÍCH. */
  users: { id: string; username: string; name: string; isMember: boolean }[];
}

/** Project_ID hợp lệ = đúng cách viết mã OS tự cấp (PRJ001, PRJ1234) — để bộ đếm và mã không lệch nhau. */
export function isValidProjectCode(code: string): boolean {
  const m = /^PRJ(\d{1,9})$/.exec(code);
  if (!m) return false;
  const n = Number(m[1]);
  return n > 0 && formatProjectCode(n) === code;
}

/** Số lớn nhất trong các mã PRJ hợp lệ; không có → 0. */
export function maxProjectNumber(codes: readonly string[]): number {
  let max = 0;
  for (const c of codes) if (isValidProjectCode(c)) max = Math.max(max, Number(c.slice(3)));
  return max;
}

/** Tên dự án ghép: "Tên khách – Dịch vụ" (thiếu 1 vế thì chỉ vế còn lại). */
export const projectNameOf = (customerName: string, service: string) => [customerName, service].filter(Boolean).join(" – ");

// ---------- Phân loại ----------

export interface NewProjectData {
  projectCode: string;
  name: string;
  customerId: string;
  serviceCategoryId: string;
  ownerId: string | null;
}

export interface PlannedProject extends ProjectEntry {
  /** Chỉ khi action = CREATE. */
  data: NewProjectData | null;
}

export interface ProjectPlan {
  entries: PlannedProject[];
  totals: ProjectTotals;
}

function findService(list: ProjectImportContext["services"], raw: string) {
  const k = valueKey(raw);
  const hits = list.filter((x) => valueKey(x.name) === k);
  return hits.find((x) => x.active) ?? hits[0];
}

/**
 * Phân loại từng dòng. `ctx` đọc từ OS (xem trước: chỉ đọc; bấm Nhập: đọc lại trong transaction, có khoá). Ghi đủ MỌI xung đột của dòng
 * (không dừng ở lỗi đầu). Cùng đầu vào → cùng kết quả (để so "kết quả đã thay đổi" giữa xem trước và lúc bấm Nhập).
 */
export function planProjects(rows: readonly ProjectRow[], ctx: ProjectImportContext): ProjectPlan {
  const osProject = new Map<string, ProjectImportContext["projects"][number]>();
  for (const p of ctx.projects) if (!osProject.has(p.projectCode)) osProject.set(p.projectCode, p);
  const osCustomer = new Map<string, ProjectImportContext["customers"][number]>();
  for (const c of ctx.customers) if (c.code && !osCustomer.has(c.code)) osCustomer.set(c.code, c);
  const rowsOfCode = new Map<string, number[]>();
  for (const r of rows) if (r.projectCode) rowsOfCode.set(r.projectCode, [...(rowsOfCode.get(r.projectCode) ?? []), r.rowNumber]);
  const space = ctx.crmSpace.label;

  const entries = rows.map((r): PlannedProject => {
    const reasons: Issue[] = [];
    const warnings: Issue[] = [];

    // 1. Mã dự án.
    if (!r.projectCode) reasons.push({ key: "project.codeEmpty" });
    else if (!isValidProjectCode(r.projectCode)) reasons.push({ key: "project.codeInvalid", vars: { code: r.projectCode } });
    const dupRows = r.projectCode ? rowsOfCode.get(r.projectCode) ?? [] : [];
    if (dupRows.length > 1) reasons.push({ key: "project.codeDupFile", vars: { rows: dupRows.join(", ") } });
    const os = r.projectCode ? osProject.get(r.projectCode) : undefined;
    if (os) reasons.push({ key: os.isInternal ? "project.codeExistsInternal" : "project.codeExists", vars: { code: os.projectCode, name: os.name } });

    // 2. Khách (chỉ tra, không tạo / sửa).
    let customer: ProjectImportContext["customers"][number] | undefined;
    if (!r.customerCode) reasons.push({ key: "customer.codeEmpty" });
    else if (!REFERENCE_CODE_RE.test(r.customerCode)) reasons.push({ key: "customer.codeInvalid", vars: { code: r.customerCode } });
    else {
      customer = osCustomer.get(r.customerCode);
      if (!customer) reasons.push({ key: "customer.notFound", vars: { code: r.customerCode, space } });
      else if (r.customerName && normalizeCustomerName(r.customerName) !== normalizeCustomerName(customer.name)) {
        reasons.push({ key: "customer.mismatch", vars: { code: r.customerCode, file: r.customerName, os: customer.name } });
        customer = undefined;
      }
    }

    // 3. Dịch vụ — giữ đúng dữ liệu nguồn, phải có trong danh mục.
    let service: ProjectImportContext["services"][number] | undefined;
    if (!r.service) reasons.push({ key: "service.empty" });
    else {
      service = findService(ctx.services, r.service);
      if (!service) reasons.push({ key: "service.notFound", vars: { service: r.service, space } });
      else if (!service.active) warnings.push({ key: "service.inactive", vars: { service: service.name } });
    }

    // 4. PIC — thành viên space đích.
    let ownerId: string | null = null;
    let ownerMatched: string | null = null;
    if (!r.owner) warnings.push({ key: "owner.empty" });
    else {
      const m = matchOwner(r.owner, ctx.users);
      if (m.kind === "ok") { ownerId = m.user.id; ownerMatched = m.user.name; }
      else if (m.kind === "notFound") reasons.push({ key: "owner.notFound", vars: { owner: r.owner } });
      else if (m.kind === "ambiguous") reasons.push({ key: "owner.ambiguous", vars: { owner: r.owner, users: m.users.map((u) => `${u.name} (${u.username})`).join(", ") } });
      else reasons.push({ key: "owner.notMember", vars: { owner: r.owner, user: `${m.user.name} (${m.user.username})` } });
    }

    // 5. Tên dự án ghép.
    const name = projectNameOf(customer?.name ?? r.customerName, service?.name ?? r.service);
    if (name.length > PROJECT_NAME_MAX) reasons.push({ key: "project.nameTooLong", vars: { max: PROJECT_NAME_MAX } });

    const entry: PlannedProject = {
      rowNumber: r.rowNumber,
      projectCode: r.projectCode,
      name,
      customerCode: r.customerCode,
      customerName: r.customerName,
      customerMatched: customer ? `${customer.code} – ${customer.name}` : null,
      service: { raw: r.service, matched: service?.name ?? null },
      owner: { raw: r.owner, matched: ownerMatched },
      action: reasons.length ? "ERROR" : "CREATE",
      reasons,
      warnings,
      data: null,
    };
    if (!reasons.length && customer && service) {
      entry.data = { projectCode: r.projectCode, name, customerId: customer.id, serviceCategoryId: service.id, ownerId };
    }
    return entry;
  });

  return { entries, totals: projectTotalsOf(entries) };
}

/** Bỏ dữ liệu ghi (id) — phần gửi cho trình duyệt / lưu vào lô. */
export function projectEntryView(e: PlannedProject | ProjectEntry): ProjectEntry {
  return {
    rowNumber: e.rowNumber, projectCode: e.projectCode, name: e.name, customerCode: e.customerCode, customerName: e.customerName,
    customerMatched: e.customerMatched, service: e.service, owner: e.owner, action: e.action, reasons: e.reasons, warnings: e.warnings,
  };
}

/** Chuỗi đại diện kết quả xem trước (băm ra mã so sánh) — gồm cả id ghi, để OS đổi ngầm (vd khách khác id cùng mã) cũng bị phát hiện. */
export function projectPlanSignature(plan: ProjectPlan, crmSpaceId: string): string {
  return JSON.stringify({ crmSpaceId, totals: plan.totals, entries: plan.entries.map((e) => ({ ...projectEntryView(e), data: e.data })) });
}

/** Đọc lại sau khi ghi: dự án trên OS (theo mã) có đúng khách / dịch vụ / PIC như kế hoạch không. Trả số dự án khớp. */
export function reconcileProjects(
  planned: readonly NewProjectData[],
  saved: readonly { projectCode: string | null; serviceCategoryId: string | null; ownerId: string | null; customerIds: readonly string[] }[],
): number {
  const byCode = new Map(saved.map((s) => [s.projectCode, s]));
  let matched = 0;
  for (const p of planned) {
    const s = byCode.get(p.projectCode);
    if (s && s.serviceCategoryId === p.serviceCategoryId && s.ownerId === p.ownerId && s.customerIds.length === 1 && s.customerIds[0] === p.customerId) matched++;
  }
  return matched;
}
