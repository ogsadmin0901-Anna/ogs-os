import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { createTranslator } from "next-intl";
import vi from "../../messages/vi.json";
import en from "../../messages/en.json";
import { SERVER_ERROR_SOURCES } from "./server-error-sources";
import { createServerErrorMatcher, localizeServerText, SERVER_ERRORS_NS } from "./server-errors";
import { SERVER_ERROR_DEFERRED_ACTIONS } from "./i18n-scope";
import { actionErrorMessage, ActionError, setActionErrorLocalizer } from "@/lib/action-error";
import type { Translate } from "./translate";

// OGS-130: câu lỗi server hiện theo ngôn ngữ người dùng — bảng câu gốc → khoá serverErrors (vi + en).

const ROOT = join(__dirname, "..", "..");
const match = createServerErrorMatcher(SERVER_ERROR_SOURCES);
const translator = (messages: unknown, locale: string): Translate => {
  const t = createTranslator({ locale, messages: messages as never, namespace: SERVER_ERRORS_NS as never });
  return (key, values) => (t as unknown as Translate)(key, values);
};
const tVi = translator(vi, "vi");
const tEn = translator(en, "en");
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

test("mọi câu gốc có bản vi + en, dựng được với giá trị mẫu", () => {
  const viErrors = (vi as unknown as Record<string, Record<string, string>>)[SERVER_ERRORS_NS];
  const enErrors = (en as unknown as Record<string, Record<string, string>>)[SERVER_ERRORS_NS];
  assert.deepEqual(Object.keys(viErrors).sort(), Object.keys(SERVER_ERROR_SOURCES).sort(), "khoá vi.json ≠ bảng câu gốc");
  assert.deepEqual(Object.keys(enErrors).sort(), Object.keys(SERVER_ERROR_SOURCES).sort(), "khoá en.json ≠ bảng câu gốc");
  for (const [key, source] of Object.entries(SERVER_ERROR_SOURCES)) {
    assert.ok(!/\d/.test(key), `khoá có số: ${key}`);
    const values = Object.fromEntries(placeholders(source).map((p) => [p, "X"]));
    assert.doesNotThrow(() => tVi(key, values), key);
    assert.doesNotThrow(() => tEn(key, values), key);
    for (const p of placeholders(source)) {
      assert.ok(tVi(key, { ...values, [p]: "§§" }).includes("§§"), `${key}: bản vi bỏ mất {${p}}`);
      assert.ok(tEn(key, { ...values, [p]: "§§" }).includes("§§"), `${key}: bản en bỏ mất {${p}}`);
    }
  }
});

test("khớp câu gốc: nguyên văn, có phần thay đổi, câu lạ giữ nguyên", () => {
  assert.equal(localizeServerText("Không tìm thấy dự án", match, tEn), "Project not found");
  assert.equal(localizeServerText('Đã có thư mục "Báo giá" ở đây — đặt tên khác', match, tEn), 'A folder "Báo giá" already exists here — pick another name');
  assert.equal(localizeServerText("Unauthorized", match, tVi), "Bạn cần đăng nhập lại");
  assert.equal(localizeServerText("Câu do người dùng nhập", match, tEn), "Câu do người dùng nhập");
});

test("actionErrorMessage dịch câu ActionError khi đã đăng ký hàm dịch", () => {
  setActionErrorLocalizer((text) => localizeServerText(text, match, tEn));
  try {
    assert.equal(actionErrorMessage(new ActionError("Không tìm thấy khách hàng — tải lại trang"), "x"), "Customer not found — reload the page");
    assert.equal(actionErrorMessage(new Error("Failed to fetch"), "x"), "No connection, try again");
    assert.equal(actionErrorMessage(null, "Couldn't save"), "Couldn't save");
  } finally {
    setActionErrorLocalizer(null);
  }
  assert.equal(actionErrorMessage(new ActionError("Không tìm thấy dự án"), "x"), "Không tìm thấy dự án");
});

// Câu lỗi viết thẳng trong action (ActionError("…") / zod .min(1, "…")) phải có trong bảng — thêm câu mới mà quên dịch → đỏ.
const ZOD_METHODS = /^(min|max|length|regex|refine|superRefine|email|url|int|positive|nonnegative|nonempty|gte|lte|gt|lt|startsWith|endsWith|multipleOf)$/;
const VI_TEXT = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

function literalText(node: ts.Expression, sf: ts.SourceFile): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    // Phần thay đổi → "{x}" (mọi tên đều khớp được vì mẫu nhận chữ bất kỳ ở chỗ đó).
    return node.head.text + node.templateSpans.map((span) => `\u0000${span.literal.text}`).join("");
  }
  void sf;
  return null;
}

function matchesTemplate(text: string): boolean {
  if (!text.includes("\u0000")) return match(text) !== null;
  const parts = text.split("\u0000");
  return Object.values(SERVER_ERROR_SOURCES).some((source) => {
    const re = new RegExp(`^${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\S]*?")}$`);
    return re.test(source) || re.test(source.replace(/\{\w+\}/g, ""));
  });
}

test("câu lỗi viết thẳng trong các action phạm vi 00–09 đều có trong bảng serverErrors", () => {
  for (const p of SERVER_ERROR_DEFERRED_ACTIONS) assert.ok(existsSync(join(ROOT, p)), `không thấy ${p}`);
  const dir = join(ROOT, "src", "actions");
  const files = readdirSync(dir)
    .filter((name) => /\.ts$/.test(name) && !/\.test\.ts$/.test(name))
    .map((name) => `src/actions/${name}`)
    .filter((rel) => !SERVER_ERROR_DEFERRED_ACTIONS.includes(rel));
  const missing: string[] = [];
  for (const rel of files) {
    const sf = ts.createSourceFile(rel, readFileSync(join(ROOT, rel), "utf8"), ts.ScriptTarget.Latest, true);
    const check = (arg: ts.Expression | undefined, node: ts.Node) => {
      const text = arg ? literalText(arg, sf) : null;
      if (!text || !VI_TEXT.test(text) || matchesTemplate(text)) return;
      missing.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${text.replace(/\u0000/g, "{…}").slice(0, 80)}`);
    };
    const visit = (node: ts.Node) => {
      if (ts.isNewExpression(node) && node.expression.getText(sf) === "ActionError") check(node.arguments?.[0], node);
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ZOD_METHODS.test(node.expression.name.text)) {
        for (const arg of node.arguments) check(arg, node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  assert.deepEqual(missing.slice(0, 30), [], `${missing.length} câu lỗi chưa có trong src/i18n/server-error-sources.ts + messages serverErrors`);
});
