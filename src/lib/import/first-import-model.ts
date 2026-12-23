// Hệ thống → Nhập dữ liệu lần đầu (OGS-206) — THUẦN (test: first-import-model.test.ts). Lần này chỉ loại Khách hàng (SALES Master),
// dùng lại mẫu file + bộ đọc của màn Nhập khách OGS-92 (customer-import-model.ts parseReferenceFile: tab "Customer & Deal Reference"
// hoặc .csv, 2 MB / 500 dòng) và luật ghép Phụ trách / Nguồn của OGS-92 (matchOwner / matchLeadSource).
// Khác OGS-92 (Anna chốt 21/12): xét TỪNG DÒNG; dòng lệch KHÔNG chặn cả lô — chỉ dòng hợp lệ được nhập, dòng lệch bỏ qua, không ghi đè /
// sửa khách đã có. Dòng lệch = thiếu ô bắt buộc · sai định dạng · trùng khách đã có · trùng khách trong cùng file (dòng sau là dòng lệch).
// Mỗi loại dữ liệu chỉ 1 lô "Đã nhập" — kiểm ở máy chủ trong transaction (first-import-db.ts) + index duy nhất trong DB.

import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { valueKey } from "@/lib/import/import-model";
import { matchLeadSource, matchOwner, REFERENCE_CODE_RE, type NewCustomerData, type ReferenceContext, type ReferenceRow } from "@/lib/import/customer-import-model";
import type { FirstImportEntry, FirstImportIssue, FirstImportReason, FirstImportTotals } from "@/lib/import/first-import-view";

export * from "@/lib/import/first-import-view";

/** import_batch.kind của lô Nhập dữ liệu lần đầu — loại Khách hàng. */
export const FIRST_IMPORT_KIND = "CUSTOMER";

export interface PlannedFirstEntry extends FirstImportEntry {
  /** Chỉ dòng hợp lệ: dữ liệu ghi khách. */
  data: NewCustomerData | null;
}

export interface FirstImportPlan {
  entries: PlannedFirstEntry[];
  totals: FirstImportTotals;
}

/** Tên khách tối đa (cột crm_customer.name). */
const NAME_MAX = 200;

const osLabel = (c: { code: string | null; name: string }) => `${c.code ?? "—"} – ${c.name}`;

function findByName<T extends { name: string; active: boolean }>(list: readonly T[], name: string): T | undefined {
  const k = valueKey(name);
  const hits = list.filter((x) => valueKey(x.name) === k);
  return hits.find((x) => x.active) ?? hits[0];
}

/**
 * Phân loại từng dòng (theo thứ tự file). `ctx` đọc từ OS: lúc tải file (xem trước) và đọc lại trong transaction lúc CEO xác nhận —
 * khách mới tạo giữa 2 lúc đó làm dòng thành "trùng khách đã có" (không bao giờ sửa khách cũ).
 */
export function planFirstImport(rows: readonly ReferenceRow[], ctx: ReferenceContext): FirstImportPlan {
  const osByCode = new Map<string, ReferenceContext["customers"][number]>();
  for (const c of ctx.customers) if (c.code && !osByCode.has(c.code)) osByCode.set(c.code, c);
  const osByName = new Map<string, ReferenceContext["customers"][number][]>();
  for (const c of ctx.customers) {
    const k = normalizeCustomerName(c.name);
    if (k) osByName.set(k, [...(osByName.get(k) ?? []), c]);
  }
  const seenCode = new Map<string, number>();
  const seenName = new Map<string, number>();

  const entries = rows.map((r): PlannedFirstEntry => {
    const reasons: FirstImportReason[] = [];
    const nameKey = normalizeCustomerName(r.name);
    // 1. Thiếu ô bắt buộc.
    if (!r.code) reasons.push({ kind: "missing", key: "missingCode" });
    if (!r.name) reasons.push({ kind: "missing", key: "missingName" });
    // 2. Sai định dạng.
    if (r.code && !REFERENCE_CODE_RE.test(r.code)) reasons.push({ kind: "format", key: "badCode", vars: { code: r.code } });
    if (r.name.length > NAME_MAX) reasons.push({ kind: "format", key: "nameTooLong", vars: { max: NAME_MAX } });
    let ownerId: string | null = null;
    let ownerName = r.owner;
    if (r.owner) {
      const m = matchOwner(r.owner, ctx.users);
      if (m.kind === "ok") {
        ownerId = m.user.id;
        ownerName = m.user.name;
      } else if (m.kind === "notFound") reasons.push({ kind: "format", key: "ownerNotFound", vars: { owner: r.owner } });
      else if (m.kind === "ambiguous") reasons.push({ kind: "format", key: "ownerAmbiguous", vars: { owner: r.owner, users: m.users.map((u) => `${u.name} (${u.username})`).join(", ") } });
      else reasons.push({ kind: "format", key: "ownerNotMember", vars: { user: `${m.user.name} (${m.user.username})` } });
    }
    let leadSourceId: string | null = null;
    let sourceName = r.source;
    if (r.source) {
      const s = matchLeadSource(r.source, ctx.leadSources);
      if (s) {
        leadSourceId = s.id;
        sourceName = s.name;
      } else reasons.push({ kind: "format", key: "sourceNotFound", vars: { source: r.source } });
    }
    // 3. Trùng khách đã có trên OS (mã hoặc tên) — không sửa / gộp khách cũ.
    const osSame = r.code ? osByCode.get(r.code) : undefined;
    if (osSame) reasons.push({ kind: "duplicate", key: "dupCode", vars: { os: osLabel(osSame) } });
    else if (nameKey && osByName.has(nameKey)) reasons.push({ kind: "duplicate", key: "dupName", vars: { os: osByName.get(nameKey)!.map(osLabel).join("; ") } });
    // 4. Trùng khách trong cùng file: dòng sau là dòng lệch.
    const earlier = (r.code && seenCode.get(r.code)) || (nameKey && seenName.get(nameKey)) || null;
    if (earlier) reasons.push({ kind: "duplicateFile", key: "dupFile", vars: { row: earlier } });
    if (r.code && !seenCode.has(r.code)) seenCode.set(r.code, r.rowNumber);
    if (nameKey && !seenName.has(nameKey)) seenName.set(nameKey, r.rowNumber);

    const valid = reasons.length === 0;
    const industry = valid && r.industry ? findByName(ctx.industries, r.industry) : undefined;
    const contact = r.contact.slice(0, 200);
    return {
      rowNumber: r.rowNumber,
      code: r.code,
      name: r.name,
      owner: ownerName,
      source: sourceName,
      contact,
      valid,
      reasons,
      data: valid ? { code: r.code, name: r.name, industryId: industry?.id ?? null, ownerId, leadSourceId, contactName: contact || null } : null,
    };
  });
  const valid = entries.filter((e) => e.valid).length;
  return { entries, totals: { rows: entries.length, valid, invalid: entries.length - valid } };
}

/** Bỏ dữ liệu ghi (id danh mục) — phần gửi trình duyệt / lưu vào lô. */
export function firstEntryView(e: PlannedFirstEntry | FirstImportEntry): FirstImportEntry {
  return { rowNumber: e.rowNumber, code: e.code, name: e.name, owner: e.owner, source: e.source, contact: e.contact, valid: e.valid, reasons: e.reasons };
}

/** Lưu vào ImportBatch.summary của lô Nhập dữ liệu lần đầu. `rows` = dòng đọc từ file (CEO xác nhận sau, không cần tải lại file). */
export interface FirstImportSummary {
  kind: typeof FIRST_IMPORT_KIND;
  spaceId: string;
  rows: ReferenceRow[];
  entries: FirstImportEntry[];
  totals: FirstImportTotals;
  uploadedById: string;
  /** Số khách đã tạo (lô Đã nhập). */
  created?: number;
  cancelledById?: string | null;
  /** Huỷ tự động vì lô khác vừa được nhập. */
  autoCancelled?: boolean;
}

/** Lỗi đọc file của OGS-92 ("file.type", "file.missingTab"…) → mã câu của tab này ("fileType", "fileMissingTab"…). */
export function fileIssueOf(issue: { key: string; vars?: Record<string, string | number> }): FirstImportIssue {
  const tail = issue.key.replace(/^file\./, "");
  return { key: `file${tail.charAt(0).toUpperCase()}${tail.slice(1)}`, vars: issue.vars };
}

export const FILE_ISSUE_KEYS = ["fileType", "fileTooBig", "fileEmpty", "fileUnreadable", "fileMissingTab", "fileMissingColumns", "fileTooManyRows"] as const;
