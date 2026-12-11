// Tách chữ hiển thị viết cứng trong component sang messages/vi.json (OGS-73). Dùng lại cho các đợt dịch sau.
// Chạy: node --import tsx scripts/i18n-extract.ts <file…>   (đường dẫn tính từ gốc repo)
//  - Nhận diện chữ bằng src/i18n/hardcoded-scan.ts (cùng luật với test quét chữ cứng).
//  - Chữ nằm trong component / hook → thay bằng t("khoá") (client / component thường: useTranslations; component async: await
//    getTranslations). Chữ JSX liền nhau + {biến} gộp thành 1 câu có tham số.
//  - Chữ ngoài component (hằng cấp module, tham số mặc định…) KHÔNG tự đổi — in ra danh sách để sửa tay.
//  - Ghi bản gốc vào messages/vi.json (chữ gốc tiếng Anh cũng ghi tạm vào vi.json, đánh dấu ở file báo cáo để dịch lại),
//    báo cáo ở tmp/i18n-extract-report.json. en.json do người / agent dịch rồi điền, test so khoá bắt khoá thiếu.

import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript";
import { scanSourceFile, type Finding } from "../src/i18n/hardcoded-scan";

type Tree = { [k: string]: string | Tree };

const ROOT = process.cwd();
const AGAIN = process.argv.includes("--again");
const files = process.argv.includes("--lib-labels") ? [] : process.argv.slice(2).filter((a) => !a.startsWith("--"));

function readJson(path: string): Tree {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Tree;
  } catch {
    return {};
  }
}

const viPath = join(ROOT, "messages/vi.json");
const vi = readJson(viPath);

interface ReportEntry {
  ns: string;
  key: string;
  text: string;
  lang: "vi" | "en";
}
const extracted: ReportEntry[] = [];
const manual: { file: string; line: number; text: string; reason: string }[] = [];

// ---------- namespace + khoá ----------

function camel(s: string): string {
  const parts = s.split(/[^A-Za-z0-9]+/).filter(Boolean);
  return parts.map((p, i) => (i === 0 ? p.charAt(0).toLowerCase() + p.slice(1) : p.charAt(0).toUpperCase() + p.slice(1))).join("");
}

export function namespaceOf(file: string): string {
  const rel = relative(join(ROOT, "src"), join(ROOT, file)).replace(/\.(tsx?|mts)$/, "");
  return rel
    .split("/")
    .map((seg) => camel(seg.replace(/[()[\]]/g, "")))
    .filter(Boolean)
    .join(".");
}

function deaccent(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
}

function slug(text: string): string {
  const words = deaccent(text.replace(/\{[^}]*\}/g, " "))
    .split(/[^A-Za-z]+/) // tên khoá không chứa số (OGS-130)
    .filter(Boolean)
    .slice(0, 5);
  let s = camel(words.join(" ")).slice(0, 32);
  if (!s) s = "text";
  if (/^[0-9]/.test(s)) s = "k" + s;
  return s;
}

function nsNode(ns: string): Tree {
  let node = vi;
  for (const seg of ns.split(".")) {
    const next = node[seg];
    if (typeof next === "object") node = next;
    else {
      const created: Tree = {};
      // Khoá trùng tên namespace con → đổi tên khoá cũ không xảy ra ở đây (namespace mới), chỉ tạo.
      node[typeof next === "string" ? `${seg}Ns` : seg] = created;
      node = created;
    }
  }
  return node;
}

/** 1 → "B", 2 → "C", … 25 → "Z", 26 → "BA"… */
function letterSuffix(i: number): string {
  let n = i;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26);
  } while (n > 0);
  return out;
}

function keyFor(ns: string, message: string, lang: "vi" | "en"): string {
  const node = nsNode(ns);
  for (const [k, v] of Object.entries(node)) if (v === message) return k;
  const base = slug(message);
  let key = base;
  // Trùng tên khoá → thêm hậu tố chữ (B, C…, rồi BA, BB…) — tên khoá không chứa số (OGS-130).
  for (let i = 1; key in node; i++) key = `${base}${letterSuffix(i)}`;
  node[key] = message;
  extracted.push({ ns, key, text: message, lang });
  return key;
}

/** Thoát ký tự cú pháp ICU trong phần chữ thường. */
function icu(text: string): string {
  return text.replace(/'(?=[{}<>#])/g, "''").replace(/[{}<>]/g, (c) => `'${c}'`);
}

// ---------- component chứa chữ ----------

type Fn = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration;

function fnName(fn: Fn): string | null {
  if ((ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) && fn.name) return fn.name.getText();
  let p: ts.Node = fn.parent;
  // memo(…), forwardRef(…), React.memo(…)
  while (p && ts.isCallExpression(p)) p = p.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (ts.isFunctionDeclaration(fn) && !fn.name && fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) return "Default";
  if (p && ts.isExportAssignment(p)) return "Default";
  return null;
}

function isComponentLike(fn: Fn): boolean {
  if (ts.isMethodDeclaration(fn)) return false;
  const name = fnName(fn);
  return !!name && ((/^[A-Z]/.test(name) && !/^[A-Z0-9_]+$/.test(name)) || /^use[A-Z]/.test(name) || name === "generateMetadata");
}

function isAsync(fn: Fn): boolean {
  return !!fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
}

function ownerComponent(node: ts.Node): Fn | null {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p)) {
      if (isComponentLike(p)) {
        // Chữ trong tham số (giá trị mặc định) chạy trước khi khai báo t.
        if (!p.body || node.getStart() < p.body.getStart()) return null;
        return p;
      }
    }
    if (ts.isClassDeclaration(p)) return null;
  }
  return null;
}

/** Chuỗi nằm trong schema zod (z.string().min(1, "…")) — câu lỗi kiểm dữ liệu, làm ở đợt lỗi server. */
function inZod(node: ts.Node): boolean {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (ts.isCallExpression(p) && /^z\./.test(p.expression.getText())) return true;
    if (ts.isStatement(p)) return false;
  }
  return false;
}

/** Chữ nằm trong tham số (giá trị mặc định) của 1 component — không tự sửa được. */
function inComponentParams(node: ts.Node): boolean {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if ((ts.isFunctionDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && isComponentLike(p)) return true;
  }
  return false;
}

/** Component có tham số chứa binding này (giá trị mặc định của prop). */
function paramOwner(node: ts.Node): Fn | null {
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (ts.isParameter(p)) {
      const fn = p.parent;
      if ((ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && isComponentLike(fn)) return fn;
      return null;
    }
  }
  return null;
}

/** Câu lệnh cấp module chứa node. */
function topStatement(node: ts.Node): ts.Statement | null {
  let n: ts.Node = node;
  while (n.parent && !ts.isSourceFile(n.parent)) n = n.parent;
  return n.parent && ts.isSourceFile(n.parent) ? (n as ts.Statement) : null;
}

interface Lift {
  kind: "fn" | "value";
  name: string;
  fn?: ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;
  decl?: ts.VariableDeclaration;
}

/** Hằng / hàm cấp module nhận thêm tham số t được không (không phải component / hook). */
function liftOf(stmt: ts.Statement): Lift | null {
  if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
    if (isComponentLike(stmt)) return null;
    return { kind: "fn", name: stmt.name.text, fn: stmt };
  }
  if (ts.isVariableStatement(stmt) && stmt.declarationList.declarations.length === 1) {
    const decl = stmt.declarationList.declarations[0];
    if (!ts.isIdentifier(decl.name) || !decl.initializer) return null;
    const init = decl.initializer;
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
      if (isComponentLike(init)) return null;
      return { kind: "fn", name: decl.name.text, fn: init };
    }
    // memo(function X…) / forwardRef(…) / PascalCase → component, không nâng.
    if (/^[A-Z][a-z]/.test(decl.name.text) || /^use[A-Z]/.test(decl.name.text)) return null;
    return { kind: "value", name: decl.name.text, decl };
  }
  return null;
}

/** Identifier là chỗ dùng giá trị (không phải tên khai báo / tên thuộc tính / kiểu / import). */
function isValueRef(n: ts.Identifier): boolean {
  const p = n.parent;
  if ((ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isParameter(p) || ts.isBindingElement(p)) && p.name === n) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === n) return false;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === n) return false;
  if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p) || ts.isImportClause(p) || ts.isJsxAttribute(p)) return false;
  for (let a: ts.Node | undefined = p; a; a = a.parent) if (ts.isTypeNode(a) && !ts.isExpressionWithTypeArguments(a)) return false;
  return true;
}

function referencesAny(node: ts.Node, names: Set<string>): boolean {
  let found = false;
  const walk = (n: ts.Node) => {
    if (found) return;
    if (ts.isIdentifier(n) && names.has(n.text) && isValueRef(n)) found = true;
    else ts.forEachChild(n, walk);
  };
  walk(node);
  return found;
}

// ---------- biểu thức gộp được vào câu ----------

function inlineable(e: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) return inlineable(e.expression);
  if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) return true;
  if (ts.isNumericLiteral(e) || ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isTemplateExpression(e)) return true;
  if (ts.isCallExpression(e)) {
    const callee = e.expression.getText();
    return !/(\.(map|filter|flatMap|reduce)|^render\w*|^[A-Z]\w*)$/.test(callee);
  }
  if (ts.isBinaryExpression(e)) {
    const op = e.operatorToken.kind;
    return [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken, ts.SyntaxKind.AsteriskToken, ts.SyntaxKind.SlashToken, ts.SyntaxKind.PercentToken].includes(op) ||
      ((op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken) && inlineable(e.left) && inlineable(e.right));
  }
  if (ts.isConditionalExpression(e)) return inlineable(e.whenTrue) && inlineable(e.whenFalse);
  return false;
}

function paramBase(e: ts.Expression): string {
  if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) return paramBase(e.expression);
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(toString|trim|toLocaleString)$/.test(e.expression.name.text))
    return paramBase(e.expression.expression);
  return "value";
}

// ---------- sửa file ----------

interface Edit {
  start: number;
  end: number;
  /** Dựng chữ thay thế; inner(a, b) trả đoạn nguồn [a, b) đã áp các sửa con. */
  render: (inner: (a: number, b: number) => string) => string;
}

function applyEdits(source: string, edits: Edit[]): string {
  const isInsert = (e: Edit) => e.start === e.end;
  // Chèn (độ dài 0) đứng trước sửa cùng điểm đầu; sửa dài hơn bọc sửa ngắn.
  const sorted = [...edits].sort((a, b) => a.start - b.start || Number(isInsert(b)) - Number(isInsert(a)) || b.end - a.end);
  // Cây lồng nhau: sửa nằm trọn trong sửa khác là con.
  type NodeE = Edit & { children: NodeE[] };
  const roots: NodeE[] = [];
  const stack: NodeE[] = [];
  for (const e of sorted) {
    const n: NodeE = { ...e, children: [] };
    const inside = (top: Edit) =>
      isInsert(e) ? e.start > top.start && e.start < top.end : e.start >= top.start && e.end <= top.end && !isInsert(top);
    while (stack.length && !inside(stack[stack.length - 1])) stack.pop();
    if (stack.length) {
      const top = stack[stack.length - 1];
      // Trùng hẳn phạm vi (vd chữ JSX trong 1 câu đã gộp) → bỏ.
      if (top.start === e.start && top.end === e.end) continue;
      const last = top.children[top.children.length - 1];
      if (last && e.start < last.end) continue; // chồng lấn → bỏ
      top.children.push(n);
    } else {
      const last = roots[roots.length - 1];
      if (last && e.start < last.end) continue;
      roots.push(n);
    }
    stack.push(n);
  }
  const textOf = (a: number, b: number, list: NodeE[]): string => {
    let out = "";
    let pos = a;
    for (const c of list) {
      if (c.start < a || c.end > b) continue;
      out += source.slice(pos, c.start) + c.render((x, y) => textOf(x, y, c.children));
      pos = c.end;
    }
    return out + source.slice(pos, b);
  };
  return textOf(0, source.length, roots);
}

function processFile(file: string) {
  const abs = join(ROOT, file);
  const source = readFileSync(abs, "utf8");
  if (!AGAIN && /from "next-intl(\/server)?"/.test(source)) {
    console.warn(`bỏ qua (đã dùng next-intl): ${file}`);
    return;
  }
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true, kind);
  const findings = scanSourceFile(sf);
  if (!findings.length) return;
  const ns = namespaceOf(file);

  // Tên hàm dịch: "t" nếu file chưa khai báo t.
  const declared = new Set<string>();
  const collect = (n: ts.Node) => {
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name))
      declared.add(n.name.text);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  // Chạy lại trên file đã dịch (--again): dùng lại tên hàm dịch đã có của namespace file.
  const existingT = new RegExp(`const (\\w+) = (?:useTranslations|await getTranslations)\\("${ns.replace(/\./g, "\\.")}"\\)`).exec(source)?.[1];
  const T = existingT ?? ["t", "tr", "tx", "tl"].find((n) => !declared.has(n))!;

  const edits: Edit[] = [];
  const usedFns = new Set<Fn>();
  const extraAfterDecl = new Map<Fn, string[]>();
  const done = new Set<ts.Node>();

  const call = (key: string, params: [string, string][], inner: (a: number, b: number) => string, ranges: Map<string, [number, number]>) => {
    if (!params.length) return `${T}("${key}")`;
    const body = params
      .map(([name]) => {
        const [a, b] = ranges.get(name)!;
        const text = inner(a, b);
        return text === name ? name : `${name}: ${text}`;
      })
      .join(", ");
    return `${T}("${key}", { ${body} })`;
  };

  const skip = (f: Finding, reason: string) => manual.push({ file, line: f.line, text: f.text, reason });

  // Hằng / hàm cấp module có chữ → nhận thêm tham số t (cả hằng / hàm cấp module dùng chúng, lan tới khi đủ).
  const liftMap = new Map<ts.Statement, Lift>();
  for (const f of findings) {
    if (ownerComponent(f.node) || inComponentParams(f.node) || inZod(f.node)) continue;
    const stmt = topStatement(f.node);
    const l = stmt && liftOf(stmt);
    if (stmt && l) liftMap.set(stmt, l);
  }
  for (let changed = liftMap.size > 0; changed; ) {
    changed = false;
    const names = new Set([...liftMap.values()].map((l) => l.name));
    for (const stmt of sf.statements) {
      if (liftMap.has(stmt)) continue;
      const l = liftOf(stmt);
      if (l && referencesAny(stmt, names)) {
        liftMap.set(stmt, l);
        changed = true;
      }
    }
  }

  for (const f of findings) {
    if (done.has(f.node)) continue;
    if (inZod(f.node)) {
      skip(f, "thông báo kiểm tra dữ liệu (zod) — đợt lỗi server");
      continue;
    }
    const owner = ownerComponent(f.node);
    // Giá trị mặc định của prop: ({ label = "Đang tải…" }) → ({ label: labelProp }) + const label = labelProp ?? t("…").
    const be = f.node.parent;
    if (!owner && f.kind === "string" && be && ts.isBindingElement(be) && be.initializer === f.node && ts.isIdentifier(be.name)) {
      const fn = paramOwner(be);
      if (fn && fn.body && ts.isBlock(fn.body)) {
        const local = be.name.text;
        const arg = `${local}Prop`;
        const key = keyFor(ns, icu(f.text), f.lang);
        const prop = be.propertyName ? be.propertyName.getText(sf) : local;
        edits.push({ start: be.getStart(sf), end: be.getEnd(), render: () => `${prop}: ${arg}` });
        if (!extraAfterDecl.has(fn)) extraAfterDecl.set(fn, []);
        extraAfterDecl.get(fn)!.push(`const ${local} = ${arg} ?? ${T}("${key}");`);
        usedFns.add(fn);
        continue;
      }
    }
    if (!owner) {
      const stmt = topStatement(f.node);
      if (inComponentParams(f.node) || !stmt || !liftMap.has(stmt)) {
        skip(f, "ngoài component");
        continue;
      }
    }

    if (f.kind === "jsx-text") {
      // Gộp chữ liền kề + {biểu thức đơn giản} thành 1 câu.
      const parent = f.node.parent as ts.JsxElement | ts.JsxFragment;
      const kids = parent.children;
      const idx = kids.indexOf(f.node as ts.JsxChild);
      const ok = (c: ts.JsxChild) =>
        ts.isJsxText(c) || (ts.isJsxExpression(c) && !!c.expression && !c.dotDotDotToken && inlineable(c.expression));
      let a = idx;
      let b = idx;
      while (a > 0 && ok(kids[a - 1])) a--;
      while (b < kids.length - 1 && ok(kids[b + 1])) b++;
      // Bỏ chữ toàn khoảng trắng ở 2 đầu.
      const blank = (c: ts.JsxChild) => ts.isJsxText(c) && !c.text.trim();
      while (a < idx && blank(kids[a])) a++;
      while (b > idx && blank(kids[b])) b--;
      const run = kids.slice(a, b + 1);
      for (const c of run) done.add(c);
      for (const g of findings) if (g.kind === "jsx-text" && run.includes(g.node as ts.JsxChild)) done.add(g.node);

      const params: [string, string][] = [];
      const ranges = new Map<string, [number, number]>();
      const exprParam = new Map<string, string>();
      let msg = "";
      run.forEach((c, i) => {
        if (ts.isJsxText(c)) {
          let raw = c.text;
          const lines = raw.split(/\r?\n/);
          // Luật khoảng trắng JSX + bỏ khoảng trắng 2 đầu câu.
          raw = lines
            .map((l, j) => {
              let s = l;
              if (j > 0) s = s.replace(/^\s+/, "");
              if (j < lines.length - 1) s = s.replace(/\s+$/, "");
              return s;
            })
            .filter(Boolean)
            .join(" ");
          if (i === 0) raw = raw.replace(/^\s+/, "");
          if (i === run.length - 1) raw = raw.replace(/\s+$/, "");
          msg += icu(decodeEntities(raw));
          return;
        }
        const e = (c as ts.JsxExpression).expression!;
        if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
          msg += icu(e.text);
          return;
        }
        const src = e.getText(sf);
        let name = exprParam.get(src);
        if (!name) {
          const base = paramBase(e);
          name = base;
          for (let n = 2; ranges.has(name); n++) name = `${base}${n}`;
          exprParam.set(src, name);
          ranges.set(name, [e.getStart(sf), e.getEnd()]);
          params.push([name, src]);
        }
        msg += `{${name}}`;
      });
      const first = run[0];
      const last = run[run.length - 1];
      const start = ts.isJsxText(first) ? first.pos + (first.text.length - first.text.trimStart().length) : first.getStart(sf);
      const end = ts.isJsxText(last) ? last.getEnd() - (last.text.length - last.text.trimEnd().length) : last.getEnd();
      const key = keyFor(ns, msg, f.lang);
      if (owner) usedFns.add(owner);
      edits.push({ start, end, render: (inner) => `{${call(key, params, inner, ranges)}}` });
      continue;
    }

    if (f.kind === "attr") {
      const key = keyFor(ns, icu(f.text), f.lang);
      if (owner) usedFns.add(owner);
      edits.push({ start: f.start, end: f.end, render: () => `{${T}("${key}")}` });
      continue;
    }

    if (f.kind === "string") {
      const key = keyFor(ns, icu(f.text), f.lang);
      if (owner) usedFns.add(owner);
      edits.push({ start: f.start, end: f.end, render: () => `${T}("${key}")` });
      continue;
    }

    if (f.kind === "template") {
      const node = f.node as ts.TemplateExpression;
      const params: [string, string][] = [];
      const ranges = new Map<string, [number, number]>();
      const exprParam = new Map<string, string>();
      let msg = icu(node.head.text);
      for (const span of node.templateSpans) {
        const e = span.expression;
        const src = e.getText(sf);
        let name = exprParam.get(src);
        if (!name) {
          const base = paramBase(e);
          name = base;
          for (let n = 2; ranges.has(name); n++) name = `${base}${n}`;
          exprParam.set(src, name);
          ranges.set(name, [e.getStart(sf), e.getEnd()]);
          params.push([name, src]);
        }
        msg += `{${name}}` + icu(span.literal.text);
      }
      const key = keyFor(ns, msg, f.lang);
      if (owner) usedFns.add(owner);
      edits.push({ start: f.start, end: f.end, render: (inner) => call(key, params, inner, ranges) });
    }
  }

  // Sửa khai báo được nâng: thêm tham số t.
  for (const l of liftMap.values()) {
    if (l.kind === "fn" && l.fn!.parameters[0]?.type?.getText(sf) === "Translate") continue; // đã nhận t từ lần trước
    if (l.kind === "fn") {
      const fn = l.fn!;
      const params = fn.parameters;
      const parenless = ts.isArrowFunction(fn) && params.length === 1 && source[params.pos - 1] !== "(" && source.slice(fn.getStart(sf), params[0].getStart(sf)).indexOf("(") < 0;
      if (parenless) {
        const a = params[0].getStart(sf);
        const b = params[0].getEnd();
        edits.push({ start: a, end: a, render: () => `(${T}: Translate, ` });
        edits.push({ start: b, end: b, render: () => `)` });
      } else {
        const at = params.pos;
        edits.push({ start: at, end: at, render: () => (params.length ? `${T}: Translate, ` : `${T}: Translate`) });
      }
    } else {
      const decl = l.decl!;
      const init = decl.initializer!;
      const type = decl.type ? `: ${decl.type.getText(sf)}` : "";
      const a = decl.name.getEnd();
      const b = init.getStart(sf);
      const e = init.getEnd();
      edits.push({ start: a, end: b, render: () => ` = (${T}: Translate)${type} => (` });
      edits.push({ start: e, end: e, render: () => `)` });
    }
  }
  // Chỗ dùng trong cùng file: f(x) → f(t, x); HANG → HANG(t).
  const lifted = new Map([...liftMap.values()].map((l) => [l.name, l]));
  if (lifted.size) {
    const visitRef = (n: ts.Node) => {
      if (ts.isIdentifier(n) && lifted.has(n.text) && isValueRef(n)) {
        const l = lifted.get(n.text)!;
        const comp = ownerComponent(n);
        const stmt = topStatement(n);
        const inLift = !!stmt && liftMap.has(stmt);
        const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
        if (!comp && !inLift) manual.push({ file, line, text: n.text, reason: "dùng hằng/hàm đã thêm t ngoài component" });
        else {
          if (comp) usedFns.add(comp);
          const p = n.parent;
          const firstArg = ts.isCallExpression(p) && p.expression === n ? p.arguments[0] : undefined;
          if (firstArg && ts.isIdentifier(firstArg) && firstArg.text === T) {
            /* đã truyền t */
          } else if (l.kind === "fn") {
            if (ts.isCallExpression(p) && p.expression === n) {
              const at = p.arguments.pos;
              edits.push({ start: at, end: at, render: () => (p.arguments.length ? `${T}, ` : T) });
            } else manual.push({ file, line, text: n.text, reason: "hàm đã thêm t dùng không qua lời gọi" });
          } else if (ts.isShorthandPropertyAssignment(p)) {
            const e = n.getEnd();
            edits.push({ start: e, end: e, render: () => `: ${n.text}(${T})` });
          } else {
            edits.push({ start: n.getStart(sf), end: n.getEnd(), render: () => `${n.text}(${T})` });
          }
        }
      }
      ts.forEachChild(n, visitRef);
    };
    visitRef(sf);
    for (const [stmt, l] of liftMap) {
      const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
      if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
        const k = abs.replace(/\.(tsx?)$/, "");
        if (!liftedExports.has(k)) liftedExports.set(k, new Map());
        liftedExports.get(k)!.set(l.name, { kind: l.kind, ns });
      }
    }
  }

  if (!usedFns.size && !liftMap.size) return;

  // Khai báo t ở đầu thân component.
  let needUse = false;
  let needGet = false;
  for (const fn of usedFns) {
    const body = fn.body!;
    const asyncFn = isAsync(fn);
    if (asyncFn) needGet = true;
    else needUse = true;
    const decl = asyncFn ? `const ${T} = await getTranslations("${ns}");` : `const ${T} = useTranslations("${ns}");`;
    const extra = extraAfterDecl.get(fn) ?? [];
    if (body.getText(sf).includes(`const ${T} = `)) {
      if (extra.length && ts.isBlock(body)) {
        const st = body.statements.find((x) => x.getText(sf).startsWith(`const ${T} = `));
        if (st) {
          const indent = source.slice(0, st.getStart(sf)).match(/[ \t]*$/)?.[0] ?? "  ";
          edits.push({ start: st.getEnd(), end: st.getEnd(), render: () => extra.map((l) => `\n${indent}${l}`).join("") });
        }
      }
      continue;
    }
    if (ts.isBlock(body)) {
      const firstStmt = body.statements[0];
      const indent = firstStmt ? (source.slice(0, firstStmt.getStart(sf)).match(/[ \t]*$/)?.[0] ?? "  ") : "  ";
      const at = body.getStart(sf) + 1;
      edits.push({ start: at, end: at, render: () => `\n${indent}${decl}` + extra.map((l) => `\n${indent}${l}`).join("") });
    } else {
      const lineStart = source.lastIndexOf("\n", fn.getStart(sf)) + 1;
      const baseIndent = source.slice(lineStart).match(/^[ \t]*/)?.[0] ?? "";
      const start = body.getStart(sf);
      const end = body.getEnd();
      edits.push({
        start,
        end,
        render: (inner) => `{\n${baseIndent}  ${decl}\n${baseIndent}  return ${inner(start, end)};\n${baseIndent}}`,
      });
    }
  }

  // import
  const imports = sf.statements.filter(ts.isImportDeclaration);
  const at = imports.length ? imports[imports.length - 1].getEnd() : (() => {
    const first = sf.statements[0];
    return first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) ? first.getEnd() : 0;
  })();
  const lines: string[] = [];
  if (needUse && !/import \{[^}]*\buseTranslations\b[^}]*\} from "next-intl"/.test(source)) lines.push(`import { useTranslations } from "next-intl";`);
  if (needGet && !/import \{[^}]*\bgetTranslations\b[^}]*\} from "next-intl\/server"/.test(source)) lines.push(`import { getTranslations } from "next-intl/server";`);
  if (liftMap.size && !source.includes(`import type { Translate } from "@/i18n/translate";`)) lines.push(`import type { Translate } from "@/i18n/translate";`);
  if (lines.length) edits.push({ start: at, end: at, render: () => (at === 0 ? lines.join("\n") + "\n" : "\n" + lines.join("\n")) });

  writeFileSync(abs, applyEdits(source, edits));
}

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  hellip: "…",
  rarr: "→",
  larr: "←",
  middot: "·",
  mdash: "—",
  ndash: "–",
  times: "×",
  rsquo: "’",
  lsquo: "‘",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, name: string) => {
    if (name.startsWith("#x")) return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? m;
  });
}

/** Hằng / hàm export đã thêm tham số t: file (bỏ đuôi) → tên → loại + namespace. */
const liftedExports = new Map<string, Map<string, { kind: "fn" | "value"; ns: string }>>();

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...listSources(p));
    else if (/\.(tsx?)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function resolveImport(spec: string, from: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(ROOT, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = join(dirname(from), spec);
  else return null;
  return base.replace(/\.(tsx?)$/, "");
}

function pascal(s: string): string {
  const c = camel(s);
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/** Pha 2: file khác dùng hằng / hàm export đã thêm t → truyền hàm dịch của namespace file khai báo. */
function fixImporters() {
  if (!liftedExports.size) return;
  for (const abs of listSources(join(ROOT, "src"))) {
    const source = readFileSync(abs, "utf8");
    const kind = abs.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true, kind);
    const locals = new Map<string, { kind: "fn" | "value"; ns: string }>();
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings || !ts.isNamedImports(st.importClause.namedBindings)) continue;
      const target = resolveImport((st.moduleSpecifier as ts.StringLiteral).text, abs);
      const exp = target ? (liftedExports.get(target) ?? liftedExports.get(join(target, "index"))) : undefined;
      if (!exp) continue;
      for (const el of st.importClause.namedBindings.elements) {
        const orig = (el.propertyName ?? el.name).text;
        const info = exp.get(orig);
        if (info) locals.set(el.name.text, info);
      }
    }
    if (!locals.size) continue;
    const file = relative(ROOT, abs);
    const isTest = /\.test\.tsx?$/.test(abs);
    const declared = new Set<string>();
    const collect = (n: ts.Node) => {
      if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name))
        declared.add(n.name.text);
      ts.forEachChild(n, collect);
    };
    collect(sf);
    const varOf = new Map<string, string>();
    const tVar = (ns: string) => {
      let v = varOf.get(ns);
      if (!v) {
        const base = `t${pascal(ns.split(".").pop()!)}`;
        v = base;
        for (let i = 2; declared.has(v) || [...varOf.values()].includes(v); i++) v = `${base}${i}`;
        varOf.set(ns, v);
      }
      return v;
    };
    const edits: Edit[] = [];
    const declAt = new Map<string, Edit>();
    let needUse = false;
    let needGet = false;
    let needTest = false;
    const declare = (fn: Fn | null, ns: string, v: string) => {
      if (isTest || !fn) return;
      const body = fn.body;
      if (!body || !ts.isBlock(body)) return;
      const key = `${body.getStart(sf)}:${ns}`;
      if (declAt.has(key)) return;
      const firstStmt = body.statements[0];
      const indent = firstStmt ? (source.slice(0, firstStmt.getStart(sf)).match(/[ \t]*$/)?.[0] ?? "  ") : "  ";
      const asyncFn = isAsync(fn);
      if (asyncFn) needGet = true;
      else needUse = true;
      const decl = asyncFn ? `const ${v} = await getTranslations("${ns}");` : `const ${v} = useTranslations("${ns}");`;
      const at = body.getStart(sf) + 1;
      const e: Edit = { start: at, end: at, render: () => `\n${indent}${decl}` };
      declAt.set(key, e);
      edits.push(e);
    };
    const enclosingAsync = (n: ts.Node): Fn | null => {
      for (let p: ts.Node | undefined = n.parent; p; p = p.parent)
        if ((ts.isFunctionDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && isAsync(p) && p.body && ts.isBlock(p.body)) return p;
      return null;
    };
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && locals.has(n.text) && isValueRef(n) && !ts.isImportSpecifier(n.parent)) {
        const info = locals.get(n.text)!;
        const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
        let owner: Fn | null = null;
        if (!isTest) {
          const comp = ownerComponent(n);
          owner = comp && ts.isBlock(comp.body!) ? comp : enclosingAsync(n);
        }
        const pp = n.parent;
        const first = ts.isCallExpression(pp) && pp.expression === n ? pp.arguments[0] : undefined;
        const handled =
          (!!first && ts.isIdentifier(first) && /^t[A-Z0-9]?\w*$|^tr$|^tx$/.test(first.text)) ||
          (info.kind === "value" && ts.isCallExpression(pp) && pp.expression === n);
        if (handled) {
          /* đã truyền hàm dịch */
        } else if (!isTest && !owner) manual.push({ file, line, text: n.text, reason: "dùng export đã thêm t ngoài component (file khác)" });
        else {
          const v = tVar(info.ns);
          if (isTest) needTest = true;
          declare(owner, info.ns, v);
          const p = n.parent;
          const a0 = ts.isCallExpression(p) && p.expression === n ? p.arguments[0] : undefined;
          const already = !!a0 && ts.isIdentifier(a0) && /^t[A-Z0-9]?\w*$|^tr$|^tx$/.test(a0.text);
          if (info.kind === "fn") {
            if (already) {
              /* đã truyền t */
            } else if (ts.isCallExpression(p) && p.expression === n) {
              const at = p.arguments.pos;
              edits.push({ start: at, end: at, render: () => (p.arguments.length ? `${v}, ` : v) });
            } else manual.push({ file, line, text: n.text, reason: "hàm đã thêm t dùng không qua lời gọi (file khác)" });
          } else if (already || (ts.isCallExpression(p) && p.expression === n)) {
            /* đã gọi X(t) */
          } else if (ts.isShorthandPropertyAssignment(p)) {
            const e = n.getEnd();
            edits.push({ start: e, end: e, render: () => `: ${n.text}(${v})` });
          } else edits.push({ start: n.getStart(sf), end: n.getEnd(), render: () => `${n.text}(${v})` });
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    if (!edits.length) continue;
    const imports = sf.statements.filter(ts.isImportDeclaration);
    const at = imports.length ? imports[imports.length - 1].getEnd() : 0;
    const lines: string[] = [];
    if (needUse && !/import \{[^}]*\buseTranslations\b[^}]*\} from "next-intl"/.test(source)) lines.push(`import { useTranslations } from "next-intl";`);
    if (needGet && !/import \{[^}]*\bgetTranslations\b[^}]*\} from "next-intl\/server"/.test(source)) lines.push(`import { getTranslations } from "next-intl/server";`);
    if (needTest) {
      lines.push(`import { testTranslator } from "@/i18n/test-translator";`);
      for (const [ns, v] of varOf) lines.push(`const ${v} = testTranslator("${ns}");`);
    }
    if (lines.length) edits.push({ start: at, end: at, render: () => "\n" + lines.join("\n") });
    writeFileSync(abs, applyEdits(source, edits));
  }
}

/** Dựng lại danh sách export đã thêm t từ code hiện có (chạy lại pha 2 sau khi sửa tay: --fix-importers). */
function collectLiftedExports() {
  for (const abs of listSources(join(ROOT, "src"))) {
    const source = readFileSync(abs, "utf8");
    if (!source.includes("Translate")) continue;
    const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true, abs.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const ns = namespaceOf(relative(ROOT, abs));
    const firstIsT = (fn: ts.SignatureDeclarationBase) => {
      const p0 = fn.parameters[0];
      return !!p0 && !!p0.type && p0.type.getText(sf) === "Translate";
    };
    for (const st of sf.statements) {
      const mods = ts.canHaveModifiers(st) ? ts.getModifiers(st) : undefined;
      if (!mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      const k = abs.replace(/\.(tsx?)$/, "");
      // Namespace riêng ghi ở chú thích ngay trên khai báo: `// i18n-ns: common.workStatus`.
      const note = (ts.getLeadingCommentRanges(source, st.pos) ?? []).map((r) => source.slice(r.pos, r.end)).join(" ");
      const nsOverride = /i18n-ns:\s*([\w.]+)/.exec(note)?.[1];
      const add = (name: string, kind: "fn" | "value") => {
        if (!liftedExports.has(k)) liftedExports.set(k, new Map());
        liftedExports.get(k)!.set(name, { kind, ns: nsOverride ?? ns });
      };
      if (ts.isFunctionDeclaration(st) && st.name && firstIsT(st)) add(st.name.text, "fn");
      if (ts.isVariableStatement(st)) {
        for (const d of st.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue;
          const init = d.initializer;
          if ((ts.isArrowFunction(init) || ts.isFunctionExpression(init)) && firstIsT(init)) {
            // const X = (t: Translate) => (…) chỉ 1 tham số và không phải hàm thật → coi là hằng đã nâng khi thân là biểu thức.
            const value = init.parameters.length === 1 && ts.isArrowFunction(init) && !ts.isBlock(init.body) && ts.isParenthesizedExpression(init.body);
            add(d.name.text, value ? "value" : "fn");
          }
        }
      }
    }
  }
}

// ---------- Nhãn trong src/lib (bảng mã → nhãn) → dịch theo mã ở chỗ hiển thị (--lib-labels <config.json>) ----------

interface LabelSpec {
  module: string;
  name: string;
  kind: "map" | "fn" | "meta" | "options" | "keyed" | "const";
  ns: string;
  fields?: string[];
}

function setMsg(ns: string, key: string, value: string) {
  const node = nsNode(ns);
  if (!(key in node)) node[key] = icu(value);
}

async function libLabels(configPath: string) {
  const specs = JSON.parse(readFileSync(configPath, "utf8")) as LabelSpec[];
  // 1. Bản VI lấy thẳng từ module (nguồn sự thật hiện tại).
  for (const sp of specs) {
    const mod = (await import(join(ROOT, "src", sp.module.slice(2)))) as Record<string, unknown>;
    const v = mod[sp.name];
    if (sp.kind === "map") for (const [k, x] of Object.entries(v as Record<string, string>)) if (typeof x === "string") setMsg(sp.ns, k, x);
    if (sp.kind === "const") setMsg(sp.ns, sp.name, v as string);
    if (sp.kind === "options") for (const o of v as { value: string; label: string }[]) setMsg(sp.ns, o.value || "none", o.label);
    if (sp.kind === "keyed") for (const o of v as { key: string; label: string }[]) setMsg(sp.ns, o.key, o.label);
    if (sp.kind === "meta")
      for (const [k, o] of Object.entries(v as Record<string, Record<string, string>>))
        for (const f of sp.fields ?? []) if (typeof o[f] === "string") setMsg(`${sp.ns}.${k}`, f, o[f]);
  }
  // 2. Sửa chỗ dùng trong giao diện.
  const files = [...listSources(join(ROOT, "src/components")), ...listSources(join(ROOT, "src/app")), ...listSources(join(ROOT, "src/hooks"))].filter(
    (f) => !/\.test\.tsx?$/.test(f),
  );
  for (const abs of files) {
    const source = readFileSync(abs, "utf8");
    const sf = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true, abs.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const file = relative(ROOT, abs);
    const locals = new Map<string, LabelSpec>();
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings || !ts.isNamedImports(st.importClause.namedBindings)) continue;
      const spec = (st.moduleSpecifier as ts.StringLiteral).text;
      for (const el of st.importClause.namedBindings.elements) {
        const orig = (el.propertyName ?? el.name).text;
        const sp = specs.find((x) => x.module === spec && x.name === orig);
        if (sp) locals.set(el.name.text, sp);
      }
    }
    if (!locals.size) continue;
    const declared = new Set<string>();
    const collect = (n: ts.Node) => {
      if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name))
        declared.add(n.name.text);
      ts.forEachChild(n, collect);
    };
    collect(sf);
    const varOf = new Map<string, string>();
    const tVar = (ns: string) => {
      let v = varOf.get(ns);
      const existing = new RegExp(`const (\\w+) = (?:useTranslations|await getTranslations)\\("${ns.replace(/\./g, "\\.")}"\\)`).exec(source);
      if (!v && existing) {
        v = existing[1];
        varOf.set(ns, v);
      }
      if (!v) {
        const base = `tl${pascal(ns.split(".").slice(1).join(" "))}`;
        v = base;
        for (let i = 2; declared.has(v) || [...varOf.values()].includes(v); i++) v = `${base}${i}`;
        varOf.set(ns, v);
      }
      return v;
    };
    const edits: Edit[] = [];
    const declAt = new Set<string>();
    let needUse = false;
    let needGet = false;
    const declare = (fn: Fn, ns: string, v: string) => {
      const body = fn.body as ts.Block;
      const key = `${body.getStart(sf)}:${ns}`;
      if (declAt.has(key)) return;
      declAt.add(key);
      if (body.getText(sf).includes(`const ${v} = `)) return;
      const firstStmt = body.statements[0];
      const indent = firstStmt ? (source.slice(0, firstStmt.getStart(sf)).match(/[ \t]*$/)?.[0] ?? "  ") : "  ";
      const asyncFn = isAsync(fn);
      if (asyncFn) needGet = true;
      else needUse = true;
      const decl = asyncFn ? `const ${v} = await getTranslations("${ns}");` : `const ${v} = useTranslations("${ns}");`;
      const at = body.getStart(sf) + 1;
      edits.push({ start: at, end: at, render: () => `\n${indent}${decl}` });
    };
    const enclosingAsync = (n: ts.Node): Fn | null => {
      for (let p: ts.Node | undefined = n.parent; p; p = p.parent)
        if ((ts.isFunctionDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && isAsync(p) && p.body && ts.isBlock(p.body)) return p;
      return null;
    };
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && locals.has(n.text) && isValueRef(n) && !ts.isImportSpecifier(n.parent)) {
        const sp = locals.get(n.text)!;
        const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
        const comp = ownerComponent(n);
        const owner = comp && comp.body && ts.isBlock(comp.body) ? comp : enclosingAsync(n);
        const p = n.parent;
        const keyText = (e: ts.Expression, inner: (a: number, b: number) => string) =>
          ts.isStringLiteral(e) ? `"${e.text}"` : inner(e.getStart(sf), e.getEnd());
        let edit: Edit | null = null;
        const v = () => tVar(sp.ns);
        if ((sp.kind === "map" || sp.kind === "fn") && ts.isPropertyAccessExpression(p) && p.expression === n) {
          const k = p.name.text;
          edit = { start: p.getStart(sf), end: p.getEnd(), render: () => `${v()}("${k}")` };
        } else if (sp.kind === "map" && ts.isElementAccessExpression(p) && p.expression === n) {
          const e = p.argumentExpression;
          edit = { start: p.getStart(sf), end: p.getEnd(), render: (inner) => `${v()}(${keyText(e, inner)})` };
        } else if (sp.kind === "fn" && ts.isCallExpression(p) && p.expression === n && p.arguments.length >= 1) {
          const e = p.arguments[0];
          edit = { start: p.getStart(sf), end: p.getEnd(), render: (inner) => `${v()}(${keyText(e, inner)})` };
        } else if (sp.kind === "const") {
          edit = { start: n.getStart(sf), end: n.getEnd(), render: () => `${v()}("${sp.name}")` };
        } else if (sp.kind === "options" || sp.kind === "keyed") {
          const k = sp.kind === "options" ? `o.value || "none"` : "o.key";
          edit = { start: n.getStart(sf), end: n.getEnd(), render: () => `${n.text}.map((o) => ({ ...o, label: ${v()}(${k}) }))` };
        } else if (sp.kind === "meta" && ts.isElementAccessExpression(p) && p.expression === n && ts.isPropertyAccessExpression(p.parent) && (sp.fields ?? []).includes(p.parent.name.text)) {
          const e = p.argumentExpression;
          const field = p.parent.name.text;
          const outer = p.parent;
          edit = {
            start: outer.getStart(sf),
            end: outer.getEnd(),
            render: (inner) => (ts.isStringLiteral(e) ? `${v()}("${e.text}.${field}")` : `${v()}(\`\${${inner(e.getStart(sf), e.getEnd())}}.${field}\`)`),
          };
        } else if (sp.kind !== "meta") {
          manual.push({ file, line, text: n.text, reason: "nhãn lib dùng kiểu khác — sửa tay" });
        }
        if (edit) {
          if (!owner) manual.push({ file, line, text: n.text, reason: "nhãn lib dùng ngoài component" });
          else {
            declare(owner, sp.ns, tVar(sp.ns));
            edits.push(edit);
          }
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
    if (!edits.length) continue;
    const imports = sf.statements.filter(ts.isImportDeclaration);
    const at = imports.length ? imports[imports.length - 1].getEnd() : 0;
    const lines: string[] = [];
    if (needUse && !/import \{[^}]*\buseTranslations\b[^}]*\} from "next-intl"/.test(source)) lines.push(`import { useTranslations } from "next-intl";`);
    if (needGet && !/import \{[^}]*\bgetTranslations\b[^}]*\} from "next-intl\/server"/.test(source)) lines.push(`import { getTranslations } from "next-intl/server";`);
    if (lines.length) edits.push({ start: at, end: at, render: () => "\n" + lines.join("\n") });
    let out = applyEdits(source, edits);
    // Bỏ tên import không còn dùng.
    for (const name of locals.keys()) {
      const count = (out.match(new RegExp(`\\b${name}\\b`, "g")) ?? []).length;
      if (count === 1) {
        out = out
          .replace(new RegExp(`(import \\{[^}]*?)\\s*\\b(?:\\w+ as )?${name}\\b,?`), "$1")
          .replace(/import \{\s*,?\s*\} from "[^"]+";\n?/g, "")
          .replace(/\{\s*,/g, "{ ");
      }
    }
    writeFileSync(abs, out);
  }
}

async function main() {
if (process.argv.includes("--lib-labels")) {
  await libLabels(process.argv[process.argv.indexOf("--lib-labels") + 1]);
} else if (process.argv.includes("--fix-importers")) {
  collectLiftedExports();
  fixImporters();
} else {
  for (const f of files) processFile(f);
  fixImporters();
}

writeFileSync(viPath, JSON.stringify(vi, null, 2) + "\n");
mkdirSync(join(ROOT, "tmp"), { recursive: true });
writeFileSync(join(ROOT, "tmp/i18n-extract-report.json"), JSON.stringify({ extracted, manual }, null, 1));
console.log(`Đã tách ${extracted.length} câu; còn ${manual.length} chỗ cần sửa tay (tmp/i18n-extract-report.json).`);
}

main();
