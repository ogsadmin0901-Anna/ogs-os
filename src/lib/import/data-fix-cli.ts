// Lệnh chuyển dữ liệu cũ sang V6.3 có duyệt (OGS-182) — phần chung, test được (data-fix-cli.test.ts). Script: scripts/data-v63.ts.
// Kiểm tham số + người duyệt TRƯỚC khi mở DB: bị từ chối thì không kết nối, không ghi gì.
//
//   npm run data:v63 -- preview [--only invoice-revenue-type | OGS-180] [--out <thư mục>]
//   npm run data:v63 -- apply --file <file đã duyệt.xlsx> --approved-by "<người duyệt>" [--approved-at "YYYY-MM-DD HH:mm"] [--by "<người chạy>"]
//   npm run data:v63 -- rollback --batch IMP-YYYYMMDD-NNN --approved-by "<người duyệt hoàn tác>" [--by "<người chạy>"]

import { createHash } from "node:crypto";
import path from "node:path";
import { parseArgs } from "@/lib/import/import-model";
import { vnDateTime } from "@/lib/import/report";
import { findSheet, readXlsx, writeXlsx } from "@/lib/import/table-reader";
import { applyDataFix, previewDataFix, rollbackDataFix, type DataFixStore } from "@/lib/import/data-fix";
import {
  NAME_MAX,
  PREVIEW_ONLY_SHEET,
  REVIEW_SHEET,
  approvedByOf,
  dataFixRefusal,
  dbBanner,
  parseApprovedAt,
  parseReviewTable,
  reviewFileName,
  selectConversions,
  type Mismatch,
} from "@/lib/import/data-fix-model";

export interface DataFixCliDeps {
  env: Readonly<Record<string, string | undefined>>;
  /** Mở DB — CHỈ gọi sau khi đã qua bước kiểm tham số / người duyệt. */
  openStore: () => Promise<{ store: DataFixStore; close: () => Promise<void> }>;
  readFile: (file: string) => Promise<Buffer>;
  writeFile: (file: string, data: Buffer) => Promise<void>;
  log: (line: string) => void;
  now?: () => Date;
  cwd?: string;
}

export const DATA_FIX_USAGE = [
  "Cách dùng:",
  "  npm run data:v63 -- preview [--only <mã lần chuyển hoặc mã US,...>] [--out <thư mục>]",
  '  npm run data:v63 -- apply --file <file đã duyệt.xlsx> --approved-by "<người duyệt>" [--approved-at "YYYY-MM-DD HH:mm"] [--by "<người chạy>"]',
  '  npm run data:v63 -- rollback --batch <mã lô> --approved-by "<người duyệt hoàn tác>" [--by "<người chạy>"]',
].join("\n");

const flag = (opt: Record<string, string>, k: string) => (opt[k] && opt[k] !== "true" ? opt[k] : null);

function logMismatches(log: (l: string) => void, list: readonly Mismatch[]) {
  for (const m of list.slice(0, 200)) log(`   - Dòng ${m.rowNumber} · ${m.table} ${m.code ?? m.id}: ${m.reason}`);
  if (list.length > 200) log(`   … còn ${list.length - 200} dòng nữa`);
}

/** Lệnh chuyển dữ liệu. Trả mã thoát (0 = xong). */
export async function dataFixCli(argv: readonly string[], deps: DataFixCliDeps): Promise<number> {
  const now = deps.now ?? (() => new Date());
  const [command, ...rest] = argv;
  const opt = parseArgs(rest);
  const refusal = dataFixRefusal(command, opt, deps.env);
  if (refusal) {
    deps.log(`❌ Từ chối chạy: ${refusal}. Không ghi gì.`);
    deps.log(DATA_FIX_USAGE);
    return 2;
  }
  const runBy = (flag(opt, "by") ?? deps.env.USER ?? "không rõ").slice(0, NAME_MAX);
  const db = dbBanner(deps.env.DATABASE_URL);

  if (command === "preview") {
    const { conversions, error } = selectConversions(opt.only);
    if (error) { deps.log(`❌ ${error}`); return 2; }
    deps.log(`• DB: ${db} (chỉ đọc)`);
    const at = now();
    const { store, close } = await deps.openStore();
    try {
      const r = await previewDataFix(store, conversions, { at, db });
      const file = path.join(path.resolve(deps.cwd ?? ".", flag(opt, "out") ?? "."), reviewFileName(at));
      await deps.writeFile(file, writeXlsx(r.sheets));
      for (const c of r.conversions) {
        const mode = c.conv.previewOnly ? " (chỉ xem trước)" : "";
        const push = c.beforePush ? " — DB chưa có cột, giá trị cũ = giá trị db push điền" : "";
        deps.log(`   ${c.conv.ticket} · ${c.conv.key}${mode}: ${c.skipped ?? `${c.rows} dòng${push}`}`);
      }
      const changed = r.rows.filter((x) => x.oldValue !== x.newValue).length;
      deps.log(`✅ Xem trước xong — không ghi gì vào DB. ${r.rows.length} dòng, ${changed} dòng đề xuất đổi giá trị.`);
      deps.log(`   Bảng đối chiếu: ${file}`);
      if (conversions.some((c) => !c.previewOnly)) {
        deps.log(`   Gửi Anna duyệt (sửa cột "Giá trị mới" ở sheet "${REVIEW_SHEET}"), rồi áp bằng:`);
        deps.log(`   npm run data:v63 -- apply --file "<file đã duyệt>" --approved-by "<tên người duyệt>"`);
      }
      if (conversions.some((c) => c.previewOnly)) {
        const files = [...new Set(conversions.filter((c) => c.previewOnly).map((c) => c.sqlFile ?? c.ticket))];
        deps.log(`   Sheet "${PREVIEW_ONLY_SHEET}": ${r.previewOnlyRows.length} dòng file SQL sẽ tự đổi khi phát hành (${files.join(", ")}) — không áp bằng lệnh.`);
        deps.log("   Gửi Anna duyệt TRƯỚC khi phát hành: Anna đồng ý thì phát hành, không đồng ý thì hoãn phát hành.");
      }
      return 0;
    } finally {
      await close();
    }
  }

  const approvedBy = approvedByOf(opt)!;

  if (command === "apply") {
    const fileArg = flag(opt, "file");
    if (!fileArg) { deps.log(`❌ Thiếu --file <file đã duyệt.xlsx>. Không ghi gì.\n${DATA_FIX_USAGE}`); return 2; }
    const approvedAt = parseApprovedAt(opt["approved-at"], now());
    if (!approvedAt.ok) { deps.log(`❌ ${approvedAt.error}. Không ghi gì.`); return 2; }
    const file = path.resolve(deps.cwd ?? ".", fileArg);
    let buf: Buffer;
    try {
      buf = await deps.readFile(file);
    } catch (err) {
      deps.log(`❌ Không đọc được file ${file}: ${err instanceof Error ? err.message : String(err)}. Không ghi gì.`);
      return 2;
    }
    let parsed;
    try {
      parsed = parseReviewTable(findSheet(readXlsx(buf), REVIEW_SHEET));
    } catch (err) {
      deps.log(`❌ File không phải Excel đọc được: ${err instanceof Error ? err.message : String(err)}. Không ghi gì.`);
      return 2;
    }
    if (parsed.errors.length) {
      deps.log(`❌ File có ${parsed.errors.length} lỗi — dừng cả lô, không áp dòng nào:`);
      for (const e of parsed.errors.slice(0, 200)) deps.log(`   - ${e}`);
      return 1;
    }
    deps.log(`• DB: ${db}`);
    deps.log(`• File: ${file} (${parsed.rows.length} dòng) · Người duyệt: ${approvedBy} lúc ${vnDateTime(approvedAt.at.toISOString())} · Người chạy: ${runBy}`);
    const { store, close } = await deps.openStore();
    try {
      const r = await applyDataFix(store, {
        rows: parsed.rows,
        approvedBy,
        approvedAt: approvedAt.at,
        runBy,
        fileName: path.basename(file),
        fileHash: createHash("sha256").update(buf).digest("hex"),
        now: now(),
      });
      if (!r.ok) {
        deps.log(`❌ ${r.error}`);
        logMismatches(deps.log, r.mismatches);
        return 1;
      }
      const s = r.summary;
      deps.log(`✅ Lô ${s.code}: đã áp ${s.changes.length} dòng (${s.unchanged} dòng giữ nguyên — bỏ qua). Đã ghi audit_log.`);
      for (const c of s.tableCounts) deps.log(`   Số dòng ${c.table}: ${c.before} → ${c.after}`);
      deps.log(`   Hoàn tác: npm run data:v63 -- rollback --batch ${s.code} --approved-by "<tên người duyệt hoàn tác>"`);
      return 0;
    } finally {
      await close();
    }
  }

  // rollback
  const code = flag(opt, "batch");
  if (!code) { deps.log(`❌ Thiếu --batch <mã lô>. Không đổi gì.\n${DATA_FIX_USAGE}`); return 2; }
  deps.log(`• DB: ${db}`);
  const { store, close } = await deps.openStore();
  try {
    const r = await rollbackDataFix(store, { code, approvedBy, runBy, now: now() });
    if (!r.ok) {
      deps.log(`❌ ${r.error}`);
      logMismatches(deps.log, r.mismatches);
      return 1;
    }
    deps.log(`✅ Đã hoàn tác lô ${r.code}: trả ${r.restored} ô về giá trị cũ${r.alreadyGone ? ` · ${r.alreadyGone} dòng đã bị xoá trước đó (bỏ qua)` : ""}. Đã ghi audit_log.`);
    return 0;
  } finally {
    await close();
  }
}
