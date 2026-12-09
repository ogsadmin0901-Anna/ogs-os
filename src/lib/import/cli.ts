// 2 lệnh của công cụ import một lần (OGS-70) — phần chung, test được (cli.test.ts). Script: scripts/import-legacy.ts,
// scripts/import-rollback.ts. Kiểm cờ --confirm-fake-db / NODE_ENV TRƯỚC khi mở DB: bị từ chối thì không kết nối, không ghi gì.
//
//   npm run import:legacy -- --dir <thư mục> --sources sales,hr --confirm-fake-db [--crm-space <key>] [--out <thư mục báo cáo>] [--by <tên>]
//   npm run import:rollback -- --batch <mã lô> --confirm-fake-db

import path from "node:path";
import { IMPORT_SOURCES } from "@/lib/import/mapping";
import { importRefusal, parseArgs, parseSources } from "@/lib/import/import-model";
import { runImport, rollbackBatch } from "@/lib/import/engine";
import { buildReportXlsx } from "@/lib/import/report";
import { readSourceFiles, type Table } from "@/lib/import/table-reader";
import { ENTITY_LABEL, type ImportStore } from "@/lib/import/store";
import type { EntityType, SourceKey } from "@/lib/import/types";

export interface CliDeps {
  env: Readonly<Record<string, string | undefined>>;
  /** Mở DB — CHỈ gọi sau khi đã qua bước kiểm cờ. */
  openStore: () => Promise<{ store: ImportStore; close: () => Promise<void> }>;
  /** Đọc file nguồn trong thư mục (mặc định đọc đĩa). */
  readSource?: (dir: string, source: SourceKey) => { sheets: Map<string, Table>; files: string[] };
  writeFile: (file: string, data: Buffer) => Promise<void>;
  log: (line: string) => void;
  /** Mô tả DB đang trỏ (không kèm mật khẩu). */
  dbLabel?: string;
}

const LEGACY_USAGE = "Cách dùng: npm run import:legacy -- --dir <thư mục> --sources sales,hr --confirm-fake-db [--crm-space <key>] [--out <thư mục>] [--by <tên người chạy>]";
const ROLLBACK_USAGE = "Cách dùng: npm run import:rollback -- --batch <mã lô> --confirm-fake-db";

const created = (c: Partial<Record<EntityType, number>>) =>
  (Object.entries(c) as [EntityType, number][]).map(([t, n]) => `${ENTITY_LABEL[t]} ${n}`).join(", ") || "0";

/** Lệnh import. Trả mã thoát (0 = xong). */
export async function legacyImportCli(args: readonly string[], deps: CliDeps): Promise<number> {
  const refusal = importRefusal(args, deps.env);
  if (refusal) { deps.log(`❌ Từ chối chạy: ${refusal}. Không ghi gì.`); return 2; }
  const opt = parseArgs(args);
  if (!opt.dir || opt.dir === "true") { deps.log(`❌ Thiếu --dir. ${LEGACY_USAGE}`); return 2; }
  const { sources, error } = parseSources(opt.sources);
  if (error) { deps.log(`❌ ${error}. ${LEGACY_USAGE}`); return 2; }

  const dir = path.resolve(opt.dir);
  const read = deps.readSource ?? ((d: string, s: SourceKey) => readSourceFiles(d, IMPORT_SOURCES[s]));
  const files = new Map<SourceKey, Map<string, Table>>();
  for (const s of sources) {
    const r = read(dir, s);
    files.set(s, r.sheets);
    deps.log(`• ${s}: ${r.files.length ? r.files.join(", ") : "(không thấy file)"}`);
  }
  const outDir = path.resolve(opt.out && opt.out !== "true" ? opt.out : dir);
  if (deps.dbLabel) deps.log(`• DB: ${deps.dbLabel}`);

  const { store, close } = await deps.openStore();
  try {
    let reportFile = "";
    const result = await runImport(store, {
      sources,
      files,
      createdBy: (opt.by && opt.by !== "true" ? opt.by : deps.env.USER) || "không rõ",
      crmSpace: opt["crm-space"] && opt["crm-space"] !== "true" ? opt["crm-space"] : null,
      writeReport: async (summary) => {
        reportFile = path.join(outDir, `${summary.code}.xlsx`);
        await deps.writeFile(reportFile, buildReportXlsx(summary));
      },
    });
    if (!result.ok) {
      deps.log("❌ Dừng trước khi tạo lô — không ghi gì:");
      for (const e of result.errors) deps.log(`   - ${e}`);
      return 1;
    }
    const s = result.summary;
    deps.log(`${s.status === "DONE" ? "✅" : "❌"} Lô ${s.code}: ${s.status === "DONE" ? "Xong" : `Lỗi — ${s.error}`}`);
    for (const src of s.sources) {
      if (src.status === "FAILED") { deps.log(`   ${src.source}: LỖI, đã huỷ phần đã ghi của nguồn này — ${src.error}`); continue; }
      for (const st of src.sheets) {
        deps.log(`   ${st.source} / ${st.sheet}: đọc ${st.read} · nhập ${st.imported} · đã có từ lô trước ${st.already} · bị loại ${st.rejected} · chờ duyệt ${st.pending}`);
      }
      deps.log(`   ${src.source} đã tạo: ${created(src.created)}`);
      const off = src.money.filter((m) => m.diff !== 0);
      if (src.money.length) deps.log(`   ${src.source} tổng tiền theo tháng: ${off.length ? `LỆCH ${off.map((m) => m.month).join(", ")}` : "khớp"}`);
    }
    if (reportFile) deps.log(`   Báo cáo: ${reportFile}`);
    deps.log(`   Hoàn tác: npm run import:rollback -- --batch ${s.code} --confirm-fake-db`);
    return s.status === "DONE" ? 0 : 1;
  } finally {
    await close();
  }
}

/** Lệnh hoàn tác. Trả mã thoát (0 = đã hoàn tác). */
export async function rollbackCli(args: readonly string[], deps: CliDeps): Promise<number> {
  const refusal = importRefusal(args, deps.env);
  if (refusal) { deps.log(`❌ Từ chối chạy: ${refusal}. Không xoá gì.`); return 2; }
  const opt = parseArgs(args);
  if (!opt.batch || opt.batch === "true") { deps.log(`❌ Thiếu --batch. ${ROLLBACK_USAGE}`); return 2; }
  if (deps.dbLabel) deps.log(`• DB: ${deps.dbLabel}`);
  const { store, close } = await deps.openStore();
  try {
    const r = await rollbackBatch(store, opt.batch);
    if (!r.ok) {
      deps.log(`❌ ${r.error}`);
      for (const b of r.blockers) deps.log(`   - ${ENTITY_LABEL[b.entityType]} ${b.sourceKey} (${b.source} / ${b.sheet}, id ${b.entityId}): ${b.reason}`);
      return 1;
    }
    deps.log(`✅ Đã hoàn tác lô ${r.batch.code}: xoá ${created(r.deleted)}${r.alreadyGone ? ` · ${r.alreadyGone} bản ghi đã bị xoá trước đó (bỏ qua)` : ""}. Bộ đếm mã giữ nguyên.`);
    return 0;
  } finally {
    await close();
  }
}
