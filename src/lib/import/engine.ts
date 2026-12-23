// Khung import một lần (OGS-70 DATA-02): kiểm cột → tạo lô → chạy từng nguồn (1 transaction / nguồn) → xuất báo cáo → chốt lô.
// Hoàn tác theo mã lô: cả lô hoặc không xoá gì. Không đụng DB trực tiếp — mọi thao tác qua ImportStore (store.ts).
// Thêm nguồn mới (FIN sau OGS-69): thêm sheet vào mapping.ts + 1 mục trong SOURCE_RUNNERS, không sửa phần còn lại.

import { IMPORT_SOURCES, SOURCE_ORDER } from "@/lib/import/mapping";
import { matchColumns, sheetRows, type SheetRow, type SourceRunInput } from "@/lib/import/import-model";
import { findSheet, type Table } from "@/lib/import/table-reader";
import { importSales } from "@/lib/import/sales";
import { importHr } from "@/lib/import/hr";
import type { BatchRow, CrmSpaceRef, ImportStore, ImportTx, RollbackBlocker, RollbackOutcome } from "@/lib/import/store";
import type { BatchSummary, SourceKey, SourceResult } from "@/lib/import/types";
import { DATA_FIX_KIND } from "@/lib/import/data-fix-model";

/** Chuẩn bị chạy 1 nguồn (trước khi tạo lô): lỗi cấu hình → dừng, không ghi gì. Trả hàm ghi trong transaction. */
type SourceRunner = (
  store: ImportStore,
  opts: { crmSpace: string | null },
) => Promise<{ error: string } | { run: (tx: ImportTx, input: SourceRunInput) => Promise<SourceResult> }>;

const SOURCE_RUNNERS: Record<SourceKey, SourceRunner> = {
  SALES: async (store, opts) => {
    const space: CrmSpaceRef | string = await store.resolveCrmSpace(opts.crmSpace);
    if (typeof space === "string") return { error: `SALES: ${space}` };
    return { run: (tx, input) => importSales(tx, space, input) };
  },
  HR: async () => ({ run: (tx, input) => importHr(tx, input) }),
};

/** Kiểm file của các nguồn: thiếu sheet / thiếu cột bắt buộc → danh sách lỗi; đủ → dòng dữ liệu theo sheet. */
export function checkSourceTables(
  sources: readonly SourceKey[],
  files: ReadonlyMap<SourceKey, ReadonlyMap<string, Table>>,
): { errors: string[]; tables: Map<SourceKey, Map<string, SheetRow<string>[]>> } {
  const errors: string[] = [];
  const tables = new Map<SourceKey, Map<string, SheetRow<string>[]>>();
  for (const source of sources) {
    const spec = IMPORT_SOURCES[source];
    const sheets = files.get(source);
    const byName = new Map<string, SheetRow<string>[]>();
    if (!sheets || sheets.size === 0) {
      errors.push(`${source}: không thấy file ${spec.file}.xlsx (hoặc "${spec.file} - <tên sheet>.csv") trong thư mục`);
      continue;
    }
    for (const sheetSpec of spec.sheets) {
      const table = findSheet(sheets, sheetSpec.sheet);
      if (!table) { errors.push(`${source}: không thấy sheet "${sheetSpec.sheet}"`); continue; }
      if (table.length === 0) { errors.push(`${source} / ${sheetSpec.sheet}: sheet trống (không có dòng tiêu đề)`); continue; }
      const cols = matchColumns(sheetSpec, table[0]);
      if (cols.missing.length) { errors.push(`${source} / ${sheetSpec.sheet}: thiếu cột bắt buộc ${cols.missing.map((c) => `"${c}"`).join(", ")}`); continue; }
      byName.set(sheetSpec.sheet, sheetRows(table, cols));
    }
    tables.set(source, byName);
  }
  return { errors, tables };
}

export interface RunOptions {
  sources: readonly SourceKey[];
  /** Nguồn → (tên sheet → bảng) đọc từ thư mục (table-reader.ts). */
  files: ReadonlyMap<SourceKey, ReadonlyMap<string, Table>>;
  createdBy: string;
  /** Key / id space CRM nhận khách + deal (bỏ trống = space CRM duy nhất). */
  crmSpace?: string | null;
  /** Xuất báo cáo Excel <mã lô>.xlsx — gọi trước khi chốt lô "Xong". */
  writeReport: (summary: BatchSummary) => Promise<void>;
  now?: () => Date;
}

export type RunResult =
  | { ok: false; errors: string[] }
  | { ok: true; batch: BatchRow; summary: BatchSummary };

const message = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 2000);

/** Chạy import 1 lô. Lỗi cột / cấu hình → { ok: false } và KHÔNG tạo lô, không ghi gì. */
export async function runImport(store: ImportStore, opts: RunOptions): Promise<RunResult> {
  const now = opts.now ?? (() => new Date());
  const sources = SOURCE_ORDER.filter((s) => opts.sources.includes(s));
  if (sources.length === 0) return { ok: false, errors: ["Chưa chọn nguồn nào"] };
  const { errors, tables } = checkSourceTables(sources, opts.files);
  if (errors.length) return { ok: false, errors };

  const runners = new Map<SourceKey, (tx: ImportTx, input: SourceRunInput) => Promise<SourceResult>>();
  for (const s of sources) {
    const prepared = await SOURCE_RUNNERS[s](store, { crmSpace: opts.crmSpace ?? null });
    if ("error" in prepared) errors.push(prepared.error);
    else runners.set(s, prepared.run);
  }
  if (errors.length) return { ok: false, errors };

  const batch = await store.createBatch({ sources, createdBy: opts.createdBy, now: now() });
  const summary: BatchSummary = {
    code: batch.code,
    status: "RUNNING",
    startedAt: batch.startedAt.toISOString(),
    finishedAt: null,
    createdBy: batch.createdBy,
    sources: [],
    error: null,
  };
  for (const source of sources) {
    try {
      const result = await store.transaction((tx) => runners.get(source)!(tx, { batchId: batch.id, batchCode: batch.code, tables: tables.get(source)! }));
      summary.sources.push(result);
    } catch (err) {
      // Transaction của nguồn đã huỷ — không còn gì của nguồn này trong DB. Dừng các nguồn sau.
      summary.sources.push({ source, status: "FAILED", sheets: [], money: [], rows: [], created: {}, error: message(err) });
      summary.error = `${source}: ${message(err)}`;
      break;
    }
  }

  summary.status = summary.error ? "FAILED" : "DONE";
  summary.finishedAt = now().toISOString();
  try {
    await opts.writeReport(summary);
  } catch (err) {
    summary.status = "FAILED";
    summary.error = [summary.error, `Không xuất được báo cáo: ${message(err)}`].filter(Boolean).join(" · ");
  }
  await store.updateBatch(batch.id, { status: summary.status, finishedAt: new Date(summary.finishedAt), summary });
  return { ok: true, batch: { ...batch, status: summary.status }, summary };
}

export type RollbackResult =
  | { ok: false; error: string; blockers: RollbackBlocker[] }
  | ({ ok: true; batch: BatchRow } & RollbackOutcome);

/**
 * Hoàn tác lô theo mã: cả lô hoặc không xoá gì. Lô "Xong" (và lô "Lỗi" — phần nguồn đã ghi xong trước khi lỗi) hoàn tác được.
 * Bản ghi đã bị sửa sau import / đang bị dữ liệu ngoài lô trỏ tới → dừng, trả danh sách bản ghi chặn. Bộ đếm mã không lùi.
 */
export async function rollbackBatch(store: ImportStore, code: string, now: Date = new Date(), by: string | null = null): Promise<RollbackResult> {
  const batch = await store.findBatch(code.trim());
  if (!batch) return { ok: false, error: `Không có lô ${code}`, blockers: [] };
  if (batch.status === "ROLLED_BACK") {
    return { ok: false, error: `Lô ${batch.code} đã hoàn tác lúc ${batch.rolledBackAt?.toISOString() ?? "?"}`, blockers: [] };
  }
  if (batch.status === "RUNNING") return { ok: false, error: `Lô ${batch.code} đang chạy — chờ chạy xong rồi hoàn tác`, blockers: [] };
  // OGS-206: lô Nhập dữ liệu lần đầu chưa nhập (Chờ xác nhận) / đã huỷ — không có bản ghi nào để hoàn tác.
  if (batch.status === "PENDING" || batch.status === "CANCELLED") return { ok: false, error: `Lô ${batch.code} chưa nhập — không có gì để hoàn tác`, blockers: [] };
  // Lô chuyển dữ liệu V6.3 (OGS-182) chỉ sửa giá trị ô, không tạo bản ghi → hoàn tác bằng lệnh riêng (trả ô về giá trị cũ, có người duyệt).
  if (batch.kind === DATA_FIX_KIND) {
    return { ok: false, error: `Lô ${batch.code} là lô chuyển dữ liệu V6.3 — hoàn tác bằng: npm run data:v63 -- rollback --batch ${batch.code} --approved-by "<tên người duyệt>"`, blockers: [] };
  }
  const outcome = await store.rollback(batch.id, now, by);
  if (outcome.blockers.length) {
    return { ok: false, error: `Không hoàn tác lô ${batch.code}: ${outcome.blockers.length} bản ghi đã bị sửa / đang được dùng — không xoá gì`, blockers: outcome.blockers };
  }
  return { ok: true, batch: { ...batch, status: "ROLLED_BACK", rolledBackAt: now }, ...outcome };
}
