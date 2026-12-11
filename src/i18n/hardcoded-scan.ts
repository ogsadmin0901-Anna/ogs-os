// Quét chữ hiển thị viết cứng trong component (OGS-73 AC4). THUẦN (chỉ dùng TypeScript compiler API) — test:
// hardcoded-scan.test.ts quét các thư mục đã dịch (I18N_SCANNED); scripts/i18n-extract.ts dùng chung bộ nhận diện này để tách
// chuỗi sang messages/*.json.
//
// Báo lỗi khi gặp:
//  - chữ trong JSX (<p>Lưu</p>, <p>Save</p>);
//  - thuộc tính hiển thị là chuỗi (placeholder / title / aria-label / label…), hoặc bất kỳ thuộc tính nào có tiếng Việt;
//  - chuỗi có tiếng Việt ở chỗ hiển thị / trong code (trừ chỗ chỉ so sánh, khoá, giá trị dữ liệu);
//  - chuỗi tiếng Anh ở chỗ chắc chắn hiển thị: toast(...), confirm(...), con của JSX, thuộc tính hiển thị;
//  - trong component (.tsx), chuỗi tiếng Anh dạng nhãn ở vế `?? "…"` / `|| "…"`, `return "…"`, hằng `const X_LABEL = "…"`, mảng nhãn (OGS-130).
// Bỏ qua: chú thích, tên thương hiệu / mã (BRAND_WORDS), dòng có chú thích `i18n-ignore` (cùng dòng hoặc dòng trên).

import ts from "typescript";

export const VI_CHARS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

/** Tên thương hiệu, mã, đơn vị — giữ nguyên ở cả 2 ngôn ngữ. */
export const BRAND_WORDS = [
  "macOS",
  "Windows",
  "OGS OS",
  "Ogs OS",
  "OGS",
  "Ogs",
  "Data Hub",
  "Company Hub",
  "Commerce Operations",
  "Claude",
  "Google",
  "GitHub",
  "Excel",
  "MCP",
  "OAuth",
  "Cloudflare",
  "Android",
  "iOS",
  "Safari",
  "Chrome",
  "Zalo",
  "Facebook",
  "TikTok",
  "Shopee",
  "Lazada",
  "VND",
];

/** Thuộc tính JSX hiển thị chữ (chuỗi tiếng Anh ở đây cũng phải dịch). */
const DISPLAY_ATTR = /^(placeholder|title|alt|label|aria-label|aria-description|aria-valuetext|description|tooltip|hint|caption|heading|subtitle|message|text|content|empty.*|.*(Label|Title|Text|Placeholder|Hint|Message|Description|Caption|Heading|Tooltip))$/;
/**
 * Thuộc tính JSX không phải chữ hiển thị (giá trị dữ liệu / CSS / định danh). Không có `action`: ngoài `<form action>` (URL / hàm),
 * nhiều component nhận chữ hiển thị qua prop `action` (PanelSection…) → chuỗi tiếng Việt ở đó vẫn báo lỗi.
 */
const NON_DISPLAY_ATTR = /^(className|.*ClassName|key|id|htmlFor|href|src|type|name|value|defaultValue|role|variant|size|align|side|method|target|rel|form|accept|autoComplete|inputMode|pattern|data-.*|style|lang|dir|tone|color|icon|mode|kind|as|view|param|field|status|tab)$/;
/** Thuộc tính object chứa giá trị dữ liệu (không dịch: value: "Nam" là dữ liệu lưu DB). */
const DATA_PROP = /^(value|id|key|code|type|status|kind|slug|href|path|field|name|param|icon|color|tone|variant|className|query|sort|tab|view|mode|unit|role)$/;
/** Thuộc tính object hiển thị chữ (chuỗi tiếng Anh ở đây cũng dịch). */
const DISPLAY_PROP = /^(label|title|placeholder|description|desc|hint|text|message|caption|heading|subtitle|tooltip|empty.*|.*(Label|Title|Text|Placeholder|Hint|Message|Description))$/;
/** Hàm nhận chữ hiển thị (actionErrorMessage: câu dự phòng khi lỗi — OGS-130). */
const DISPLAY_CALL = /^(toast(\.\w+)?|confirm|window\.confirm|alert|window\.alert|prompt|window\.prompt|actionErrorMessage)$/;
/** Hàm nhận chuỗi kỹ thuật (lớp CSS, log, regex, so khớp…). */
const NON_DISPLAY_CALL = /(^|\.)(cn|clsx|cva|twMerge|log|warn|error|info|debug|includes|startsWith|endsWith|indexOf|split|replace|replaceAll|match|test|localeCompare|get|has|getAll|set|delete|querySelector|querySelectorAll|getItem|setItem|removeItem|addEventListener|removeEventListener|createElement|getElementById|t|tt|tx|useTranslations|getTranslations|redirect|notFound|require|fetch|useUrlState|useSearchParams|encodeURIComponent|Symbol|RegExp|Error|ActionError|TypeError|RangeError)$/;

export type FindingKind = "jsx-text" | "attr" | "string" | "template";

export interface Finding {
  kind: FindingKind;
  /** Vị trí trong file (đầu / cuối của chuỗi / đoạn chữ). */
  start: number;
  end: number;
  line: number;
  text: string;
  lang: "vi" | "en";
  /** Nút cú pháp (chuỗi / thuộc tính / chữ JSX) — công cụ tách chuỗi dùng. */
  node: ts.Node;
}

function stripBrands(text: string): string {
  let s = text;
  for (const b of BRAND_WORDS) s = s.split(b).join(" ");
  return s;
}

/** Có chữ tiếng Anh đáng dịch (≥ 1 từ ≥ 2 chữ cái, không phải toàn chữ HOA ngắn như mã / viết tắt). */
export function hasEnglishWords(text: string): boolean {
  const s = stripBrands(text);
  const words = s.match(/[A-Za-z][A-Za-z']+/g) ?? [];
  return words.some((w) => !(w.length <= 5 && w === w.toUpperCase()));
}

/** Chuỗi kỹ thuật không phải chữ hiển thị: lớp Tailwind ("bg-red-50 text-red-700"), mẫu số ("090-xxx-xxxx"). */
export function looksLikeCode(text: string): boolean {
  const toks = text.trim().split(/\s+/);
  return toks.length > 0 && toks.every((tok) => /^[a-z0-9:\-[\]\/.#%()_!,&>=*]+$/.test(tok)) && toks.some((tok) => tok.includes("-"));
}

export function langOf(text: string): "vi" | "en" | null {
  if (looksLikeCode(text)) return null;
  if (VI_CHARS.test(stripBrands(text))) return "vi";
  if (hasEnglishWords(text)) return "en";
  return null;
}

/** Chữ JSX theo luật khoảng trắng của JSX (bỏ dòng trống, nối dòng bằng 1 dấu cách). */
export function normalizeJsxText(raw: string): string {
  const lines = raw.split(/\r?\n/);
  const out: string[] = [];
  lines.forEach((line, i) => {
    let l = line.replace(/\t/g, " ");
    if (i > 0) l = l.replace(/^\s+/, "");
    if (i < lines.length - 1) l = l.replace(/\s+$/, "");
    if (l) out.push(l);
  });
  return out.join(" ");
}

function isIgnored(sf: ts.SourceFile, node: ts.Node, pos: number): boolean {
  const { line } = sf.getLineAndCharacterOfPosition(pos);
  const lines = sf.text.split("\n");
  if (/i18n-ignore/.test(lines[line] ?? "") || /i18n-ignore/.test(lines[line - 1] ?? "")) return true;
  // Chú thích i18n-ignore ngay trên câu lệnh cấp module (hằng dữ liệu) → bỏ qua cả câu lệnh.
  let top: ts.Node = node;
  while (top.parent && !ts.isSourceFile(top.parent)) top = top.parent;
  const ranges = ts.getLeadingCommentRanges(sf.text, top.pos) ?? [];
  return ranges.some((r) => /i18n-ignore/.test(sf.text.slice(r.pos, r.end)));
}

function calleeText(call: ts.CallExpression | ts.NewExpression): string {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) {
    const left = ts.isIdentifier(e.expression) ? e.expression.text : ts.isPropertyAccessExpression(e.expression) ? e.expression.name.text : "";
    return left ? `${left}.${e.name.text}` : e.name.text;
  }
  return "";
}

export interface LiteralContext {
  /** Chuỗi ở chỗ không bao giờ là chữ hiển thị (so sánh, khoá, import, lớp CSS…). */
  excluded: boolean;
  /** Chuỗi ở chỗ chắc chắn hiển thị (tiếng Anh cũng phải dịch). */
  display: boolean;
}

/** Hàm dịch của next-intl theo quy ước repo: t / tr / tt / tx / tCommon / tMyWorkFormat… */
const TRANSLATOR_CALL = /^(t|tr|tt|tx|t[A-Z]\w*)$/;

/**
 * Bảng nhãn đã dịch một phần: { overview: tr("tongQuan"), learnings: "Learnings" } — thuộc tính anh em gọi hàm dịch nghĩa là các giá trị
 * chuỗi còn lại cũng là chữ hiển thị (OGS-73: bắt nhãn tab / breadcrumb còn viết cứng).
 */
function hasTranslatedSibling(prop: ts.PropertyAssignment): boolean {
  const obj = prop.parent;
  if (!obj || !ts.isObjectLiteralExpression(obj)) return false;
  return obj.properties.some(
    (p) => p !== prop && ts.isPropertyAssignment(p) && ts.isCallExpression(p.initializer) && TRANSLATOR_CALL.test(calleeText(p.initializer)),
  );
}

/** Object chỉ gồm mã → nhãn (không có thuộc tính value / label / id / key của 1 lựa chọn) và đã dịch một phần. */
function isLabelMap(prop: ts.PropertyAssignment): boolean {
  const obj = prop.parent;
  if (!obj || !ts.isObjectLiteralExpression(obj) || !hasTranslatedSibling(prop)) return false;
  return !obj.properties.some((p) => p.name && /^(value|label|id|key|kind|type|path|href)$/.test(p.name.getText().replace(/^["']|["']$/g, "")));
}

/** Ngữ cảnh của 1 chuỗi trong biểu thức. */
export function literalContext(node: ts.Node): LiteralContext {
  let child: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;
  /** Chuỗi là vế dự phòng của `a ?? "…"` / `a || "…"` (OGS-130: `name ?? "Unassigned"`). */
  let fallback = false;
  // Đi qua các lớp bọc không đổi nghĩa: (…), a ? "x" : "y", a || "x", a ?? "x", "x" as const…
  while (parent) {
    if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent) || ts.isNonNullExpression(parent)) {
      child = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isConditionalExpression(parent) && child !== parent.condition) {
      child = parent;
      parent = parent.parent;
      continue;
    }
    if (ts.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (op === ts.SyntaxKind.AmpersandAmpersandToken && child === parent.left) break;
        if (op !== ts.SyntaxKind.AmpersandAmpersandToken && child === parent.right) fallback = true;
        child = parent;
        parent = parent.parent;
        continue;
      }
      if (op === ts.SyntaxKind.PlusToken) {
        child = parent;
        parent = parent.parent;
        continue;
      }
    }
    break;
  }
  if (!parent) return { excluded: true, display: false };
  const ctx = baseContext(node, child, parent);
  // Trong component (.tsx): chuỗi tiếng Anh dạng nhãn ở chỗ thường đem ra hiển thị cũng phải dịch (OGS-130 — các chỗ lọt của đợt 2):
  //  - vế dự phòng `?? "Unassigned"` / `|| "No Epic"`;
  //  - `return "Today"` của hàm trả chữ;
  //  - hằng nhãn `const UNASSIGNED_LABEL = "Unassigned"`;
  //  - mảng nhãn `["Jan", "Feb", …]`;
  //  - giá trị mặc định của tham số / prop `unassignedLabel = "Unassigned"`;
  //  - thuộc tính của object trong mảng lựa chọn `[{ v: "HIGH", l: "High" }]`.
  if (ctx.excluded || ctx.display || !node.getSourceFile().fileName.endsWith(".tsx") || !isLabelLike(node)) return ctx;
  if (fallback) return { excluded: false, display: true };
  if (ts.isReturnStatement(parent) || (ts.isArrowFunction(parent) && parent.body === child)) return { excluded: false, display: true };
  if (ts.isVariableDeclaration(parent) && parent.initializer === child && LABEL_CONST.test(parent.name.getText())) return { excluded: false, display: true };
  // Giá trị mặc định của tham số / prop: `function Picker({ emptyLabel = "Unassigned" })`.
  if ((ts.isParameter(parent) || ts.isBindingElement(parent)) && parent.initializer === child) return { excluded: false, display: true };
  // Danh sách lựa chọn viết tại chỗ: `[{ v: "HIGH", l: "High" }, …]` — thuộc tính của object nằm trong mảng.
  if (ts.isPropertyAssignment(parent) && parent.initializer === child && ts.isObjectLiteralExpression(parent.parent) && ts.isArrayLiteralExpression(parent.parent.parent))
    return { excluded: false, display: true };
  if (ts.isArrayLiteralExpression(parent) && parent.elements.length > 1 && parent.elements.every((e) => isLabelLike(e))) return { excluded: false, display: true };
  return ctx;
}

/** Tên hằng / biến chứa nhãn hiển thị. */
const LABEL_CONST = /(LABEL|TEXT|TITLE|MESSAGE|PLACEHOLDER|HINT|Label|Text|Title|Message|Placeholder|Hint)S?$/;

/**
 * Chuỗi trông như chữ hiển thị tiếng Anh (không phải mã / khoá / giá trị dữ liệu): viết hoa đầu rồi chữ thường ("Today", "No Epic",
 * "Unknown field: {}"), hoặc nhiều từ cách nhau ("missing sort field"). Mã ("TODO", "all", "in_progress", "Asia/Ho_Chi_Minh") không tính.
 */
export function isLabelLike(node: ts.Node): boolean {
  const text = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : ts.isTemplateExpression(node) ? templateText(node).replace(/\{\}/g, " ") : null;
  if (text === null || langOf(text) !== "en") return false;
  const s = text.trim();
  if (/[/_@#=<>{}\\]|^\w+:\/\//.test(s.replace(/\s\{\}\s/g, " "))) return false;
  if (/^[A-Z][a-z']+(\b|$)/.test(s)) return true;
  return /^[A-Za-z][a-z']*( [A-Za-z][a-z']*)+/.test(s);
}

function baseContext(node: ts.Node, child: ts.Node, parent: ts.Node): LiteralContext {
  // Khai báo / kiểu / import.
  if (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    ts.isLiteralTypeNode(parent) ||
    ts.isImportTypeNode(parent) ||
    ts.isModuleDeclaration(parent) ||
    ts.isEnumMember(parent)
  )
    return { excluded: true, display: false };
  // Tên thuộc tính: { "Tên": … }, a["x"].
  if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) && parent.name === child)
    return { excluded: true, display: false };
  if (ts.isElementAccessExpression(parent) && parent.argumentExpression === child) return { excluded: true, display: false };
  // So sánh / switch case / in.
  if (ts.isBinaryExpression(parent)) {
    const op = parent.operatorToken.kind;
    if (
      op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      op === ts.SyntaxKind.EqualsEqualsToken ||
      op === ts.SyntaxKind.ExclamationEqualsToken ||
      op === ts.SyntaxKind.InKeyword
    )
      return { excluded: true, display: false };
  }
  if (ts.isCaseClause(parent)) return { excluded: true, display: false };
  // "use client" / directive.
  if (ts.isExpressionStatement(parent)) return { excluded: true, display: false };
  // Tagged template.
  if (ts.isTaggedTemplateExpression(parent)) return { excluded: true, display: false };

  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
    const callee = calleeText(parent);
    if (parent.expression === child) return { excluded: true, display: false };
    if (DISPLAY_CALL.test(callee)) return { excluded: false, display: true };
    if (NON_DISPLAY_CALL.test(callee)) return { excluded: true, display: false };
    return { excluded: false, display: false };
  }
  if (ts.isJsxExpression(parent)) {
    const holder = parent.parent;
    if (holder && ts.isJsxAttribute(holder)) {
      const name = holder.name.getText();
      if (NON_DISPLAY_ATTR.test(name)) return { excluded: true, display: false };
      return { excluded: false, display: DISPLAY_ATTR.test(name) };
    }
    return { excluded: false, display: true }; // con của JSX
  }
  if (ts.isPropertyAssignment(parent)) {
    const name = parent.name.getText().replace(/^["']|["']$/g, "");
    // Giá trị dữ liệu dạng mã ({ tone: "error", text: t("…") }) — không phải chữ hiển thị dù object có thuộc tính đã dịch (OGS-130).
    const raw = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) ? node.text : null;
    if (DATA_PROP.test(name) && raw !== null && /^[A-Za-z][\w-]*$/.test(raw)) return { excluded: true, display: false };
    // Bảng mã → nhãn đã dịch một phần ({ status: "Theo trạng thái", manual: tr("…") }): tên khoá là mã, không phải trường dữ liệu.
    if (isLabelMap(parent)) return { excluded: false, display: true };
    if (DATA_PROP.test(name)) return { excluded: true, display: false };
    // Bảng mã → nhãn: { IN_PROGRESS: "In progress" } — khoá viết HOA kiểu enum, giá trị là chữ (có dấu cách / viết hoa đầu).
    const enumLabel = /^[A-Z][A-Z0-9_]+$/.test(name) && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /^[A-Z][a-z]|\s/.test(node.text);
    return { excluded: false, display: DISPLAY_PROP.test(name) || enumLabel };
  }
  if (ts.isArrayLiteralExpression(parent)) {
    // Mảng toàn chuỗi trong file .ts thường là danh sách giá trị dữ liệu (["Nam", "Nữ"]) → bỏ qua. Trong component (.tsx) đó thường là
    // nhãn hiển thị (các bước của wizard…) → chuỗi tiếng Việt vẫn báo lỗi; mảng giá trị dữ liệu thật thì ghi chú `i18n-ignore`.
    const inComponent = node.getSourceFile().fileName.endsWith(".tsx");
    if (!inComponent && parent.elements.every((e) => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)))
      return { excluded: true, display: false };
  }
  return { excluded: false, display: false };
}

/** Bộ phận chữ của 1 template `${a} việc`. */
function templateText(node: ts.TemplateExpression): string {
  return node.head.text + node.templateSpans.map((s) => "{}" + s.literal.text).join("");
}

/** Quét 1 file, trả mọi chữ hiển thị viết cứng. */
export function scanSource(fileName: string, source: string): Finding[] {
  const kind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return scanSourceFile(ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind));
}

/** Như scanSource, trên SourceFile đã parse (setParentNodes = true). */
export function scanSourceFile(sf: ts.SourceFile): Finding[] {
  const out: Finding[] = [];
  const push = (k: FindingKind, node: ts.Node, text: string, lang: "vi" | "en", start = node.getStart(sf), end = node.getEnd()) => {
    if (isIgnored(sf, node, start)) return;
    out.push({ kind: k, start, end, line: sf.getLineAndCharacterOfPosition(start).line + 1, text, lang, node });
  };

  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = normalizeJsxText(node.text);
      const lang = text ? langOf(text) : null;
      if (lang) {
        const lead = node.text.length - node.text.trimStart().length;
        const trail = node.text.length - node.text.trimEnd().length;
        push("jsx-text", node, text, lang, node.pos + lead, node.getEnd() - trail);
      }
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) {
      const name = node.name.getText();
      const text = node.initializer.text;
      const lang = langOf(text);
      if (lang && !NON_DISPLAY_ATTR.test(name) && (lang === "vi" || DISPLAY_ATTR.test(name))) push("attr", node.initializer, text, lang);
      return;
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const lang = langOf(node.text);
      if (lang) {
        const ctx = literalContext(node);
        if (!ctx.excluded && (lang === "vi" || ctx.display)) push("string", node, node.text, lang);
      }
      return;
    }
    if (ts.isTemplateExpression(node)) {
      const text = templateText(node);
      const lang = langOf(text.replace(/\{\}/g, " "));
      if (lang) {
        const ctx = literalContext(node);
        if (!ctx.excluded && (lang === "vi" || ctx.display)) push("template", node, text, lang);
      }
      node.templateSpans.forEach((s) => visit(s.expression));
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}
