// Sinh danh mục chức năng OS (trước dùng cho cổng "toàn quyền" của Agent Kế Toán — cổng đã gỡ cùng module tài chính): quét MỌI file "use server" trong
// src/actions (server action = endpoint public, đã tự kiểm quyền người gọi), lấy hàm export async + tham số (kiểu mở rộng) + chú thích,
// phân loại đọc / ghi theo tên, bỏ nhóm bị chặn (os-actions-model.ts). Ghi ra src/lib/agent/os-actions.generated.ts.
// Chạy: npx tsx scripts/gen-agent-os-actions.ts (tự chạy trước `npm run build` — "prebuild"). Dev thêm action mới → bot dùng được
// ngay ở lần build sau, không phải sửa gì cho bot.

import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { classifyOsAction, isBlockedOsAction, OS_DOC_HINTS, OS_PARAMS_MAX_CHARS, OS_DOC_MAX_CHARS } from "../src/lib/agent/os-actions-model";

const ROOT = process.cwd(); // chạy ở thư mục gốc repo (npm run …)
const ACTIONS_DIR = join(ROOT, "src/actions");
const OUT = join(ROOT, "src/lib/agent/os-actions.generated.ts");

const configPath = ts.findConfigFile(ROOT, ts.sys.fileExists, "tsconfig.json");
if (!configPath) throw new Error("Không thấy tsconfig.json");
const parsed = ts.parseJsonConfigFileContent(ts.readConfigFile(configPath, ts.sys.readFile).config, ts.sys, ROOT);
const files = parsed.fileNames.filter((f) => f.startsWith(ACTIONS_DIR) && !f.endsWith(".test.ts") && f.endsWith(".ts"));
const program = ts.createProgram(files, parsed.options);
const checker = program.getTypeChecker();

const FLAGS = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseSingleQuotesForStringLiteralType;
const UNSUPPORTED = /\b(FormData|File|Blob|ReadableStream|Buffer|Uint8Array)\b/;

/** Kiểu tham số → chữ, mở object 2 tầng (để AI biết trường), còn lại typeToString. */
function describe(type: ts.Type, depth: number): string {
  if (type.isUnion()) {
    const parts = [...new Set(type.types.map((t) => describe(t, depth)))];
    return parts.join(" | ");
  }
  const text = checker.typeToString(type, undefined, FLAGS);
  if (depth >= 2 || checker.isArrayType(type) || /^(string|number|boolean|null|undefined|Date|unknown|any)$/.test(text)) {
    if (checker.isArrayType(type)) {
      const [el] = checker.getTypeArguments(type as ts.TypeReference);
      return el ? `${describe(el, depth + 1)}[]` : text;
    }
    return text;
  }
  const props = type.getProperties();
  if (!(type.flags & ts.TypeFlags.Object) || props.length === 0 || props.length > 40) return text;
  const fields = props.map((p) => {
    const decl = p.valueDeclaration ?? p.declarations?.[0];
    const pt = decl ? checker.getTypeOfSymbolAtLocation(p, decl) : checker.getDeclaredTypeOfSymbol(p);
    const optional = (p.flags & ts.SymbolFlags.Optional) !== 0;
    return `${p.name}${optional ? "?" : ""}: ${describe(pt, depth + 1)}`;
  });
  return `{ ${fields.join("; ")} }`;
}

/** Kiểu ĐẦU VÀO của 1 biểu thức zod (schema `_zod.input`) — null nếu không phải schema zod. */
function schemaInput(expr: ts.Expression): ts.Type | null {
  const t = checker.getTypeAtLocation(expr);
  const internals = t.getProperty("_zod");
  if (!internals) return null;
  const input = checker.getTypeOfSymbolAtLocation(internals, expr).getProperty("input");
  return input ? checker.getTypeOfSymbolAtLocation(input, expr) : null;
}

/** Hàm (khai báo / const = arrow / function) của 1 symbol được gọi. */
function functionOf(sym: ts.Symbol | undefined): ts.SignatureDeclaration | null {
  const target = sym && sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  const decl = target?.valueDeclaration;
  if (!decl) return null;
  if (ts.isFunctionDeclaration(decl) || ts.isMethodDeclaration(decl)) return decl;
  if (ts.isVariableDeclaration(decl) && decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) return decl.initializer;
  return null;
}

/**
 * Tham số khai `unknown` / `any` (hàm tự kiểm bên trong): lần theo thân hàm tìm bộ kiểm zod nhận đúng tham số đó — `X.parse(p)`,
 * `X.safeParse(p)`, `parseInput(X, p)`, hoặc qua hàm phụ `parseCreate(p)` (tối đa 3 tầng) → kiểu đầu vào của schema. Không thấy → null.
 */
function zodInputOf(fn: ts.SignatureDeclaration, paramName: string, depth = 0): ts.Type | null {
  const body = (fn as ts.FunctionLikeDeclarationBase).body;
  if (!body || depth > 3) return null;
  let found: ts.Type | null = null;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (ts.isCallExpression(node)) {
      const argIdx = node.arguments.findIndex((a) => ts.isIdentifier(a) && a.text === paramName);
      if (argIdx >= 0) {
        const callee = node.expression;
        if (ts.isPropertyAccessExpression(callee) && /^(safe)?[pP]arse(Async)?$/.test(callee.name.text)) found = schemaInput(callee.expression);
        if (!found && argIdx > 0 && node.arguments[0]) found = schemaInput(node.arguments[0]);
        if (!found) {
          const helper = functionOf(checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee) ? callee.name : callee));
          const p = helper?.parameters[argIdx];
          if (helper && p && ts.isIdentifier(p.name)) found = zodInputOf(helper, p.name.text, depth + 1);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return found;
}

function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/** Chú thích đầu file (các dòng // trước import đầu tiên hoặc sau "use server"). */
function moduleDoc(source: string): string {
  const lines = source.split("\n");
  const out: string[] = [];
  for (const line of lines.slice(0, 40)) {
    const t = line.trim();
    if (t.startsWith("//")) out.push(t.replace(/^\/\/\s?/, ""));
    else if (out.length > 0 && !t) break;
  }
  return clip(out.join(" "), 240);
}

interface Entry {
  id: string;
  module: string;
  name: string;
  kind: "read" | "write";
  doc: string;
  params: string;
}

const entries: Entry[] = [];
const modules = new Map<string, string>();

for (const file of files.sort()) {
  const source = readFileSync(file, "utf8");
  if (!/^\s*["']use server["'];?/.test(source)) continue;
  const sf = program.getSourceFile(file);
  if (!sf) continue;
  const mod = relative(ACTIONS_DIR, file).replace(/\.ts$/, "");
  const fileSymbol = checker.getSymbolAtLocation(sf);
  if (!fileSymbol) continue;
  let added = 0;
  for (const sym of checker.getExportsOfModule(fileSymbol)) {
    const decl = sym.valueDeclaration;
    if (!decl || !ts.isFunctionDeclaration(decl) || !decl.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) continue;
    const name = sym.name;
    const kind = classifyOsAction(name);
    if (isBlockedOsAction(mod, name, kind)) continue;
    const params = decl.parameters.map((p) => {
      let t = checker.getTypeAtLocation(p);
      // `input: unknown` (vd createSalesOrder) → lấy kiểu từ bộ kiểm zod bên trong để bot biết cần trường nào.
      if (t.flags & (ts.TypeFlags.Unknown | ts.TypeFlags.Any) && ts.isIdentifier(p.name)) t = zodInputOf(decl, p.name.text) ?? t;
      return `${p.name.getText(sf)}${p.questionToken || p.initializer ? "?" : ""}: ${describe(t, 0)}`;
    });
    const paramText = params.join(", ");
    if (UNSUPPORTED.test(paramText)) continue;
    const id = `${mod}#${name}`;
    // Gợi ý nghiệp vụ (OS_DOC_HINTS) đặt TRƯỚC chú thích code — không bị cắt mất.
    const doc = [OS_DOC_HINTS[id], ts.displayPartsToString(sym.getDocumentationComment(checker))].filter(Boolean).join(" — ");
    entries.push({ id, module: mod, name, kind, doc: clip(doc, OS_DOC_MAX_CHARS + (OS_DOC_HINTS[id]?.length ?? 0)), params: clip(paramText, OS_PARAMS_MAX_CHARS) });
    added++;
  }
  if (added > 0) modules.set(mod, moduleDoc(source));
}

const ident = (mod: string) => `m_${mod.replace(/[^a-zA-Z0-9]/g, "_")}`;
const out = [
  "// TỰ SINH bởi scripts/gen-agent-os-actions.ts (chạy trước mỗi `npm run build`). KHÔNG sửa tay.",
  "// Danh mục chức năng OS (server action) — sinh bởi scripts/gen-agent-os-actions.ts.",
  "/* eslint-disable */",
  'import type { OsActionMeta } from "./os-actions-model";',
  "",
  ...[...modules.keys()].map((m) => `const ${ident(m)} = () => import("@/actions/${m}") as Promise<Record<string, unknown>>;`),
  "",
  "/** Mã chức năng → nạp module. */",
  "export const OS_ACTION_MODULES: Readonly<Record<string, () => Promise<Record<string, unknown>>>> = {",
  ...[...modules.keys()].map((m) => `  ${JSON.stringify(m)}: ${ident(m)},`),
  "};",
  "",
  "/** Mô tả từng nhóm chức năng (chú thích đầu file action). */",
  `export const OS_MODULE_DOCS: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(modules), null, 2)};`,
  "",
  `export const OS_ACTIONS: readonly OsActionMeta[] = ${JSON.stringify(entries, null, 1)};`,
  "",
].join("\n");
writeFileSync(OUT, out);
const reads = entries.filter((e) => e.kind === "read").length;
console.log(`os-actions: ${entries.length} chức năng (${reads} đọc, ${entries.length - reads} ghi) từ ${modules.size} nhóm → ${relative(ROOT, OUT)}`);
