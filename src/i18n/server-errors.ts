// Dịch câu lỗi server theo ngôn ngữ người dùng (OGS-130) — THUẦN, dùng chung client (actionErrorMessage) và server
// (localizeServerError). Câu gốc (SERVER_ERROR_SOURCES) → khoá + giá trị phần thay đổi → t("serverErrors.<khoá>", giá trị).
// Câu không có trong bảng (dữ liệu người dùng, câu đã dịch sẵn) giữ nguyên.

import type { Translate } from "./translate";

export const SERVER_ERRORS_NS = "serverErrors";

export interface ServerErrorMatch {
  key: string;
  values: Record<string, string>;
}

export type ServerErrorMatcher = (text: string) => ServerErrorMatch | null;

const PLACEHOLDER = /\{(\w+)\}/g;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Bộ khớp câu gốc: câu không có `{tên}` khớp nguyên văn; câu có `{tên}` khớp theo mẫu (mẫu dài / cụ thể hơn được thử trước). */
export function createServerErrorMatcher(sources: Readonly<Record<string, string>>): ServerErrorMatcher {
  const exact = new Map<string, string>();
  const patterns: { key: string; re: RegExp; names: string[]; fixed: number }[] = [];
  for (const [key, source] of Object.entries(sources)) {
    const names: string[] = [];
    let last = 0;
    let re = "";
    for (const m of source.matchAll(PLACEHOLDER)) {
      re += escapeRe(source.slice(last, m.index)) + "([\\s\\S]*?)";
      names.push(m[1]);
      last = (m.index ?? 0) + m[0].length;
    }
    if (names.length === 0) {
      if (!exact.has(source)) exact.set(source, key);
      continue;
    }
    re += escapeRe(source.slice(last));
    patterns.push({ key, re: new RegExp(`^${re}$`), names, fixed: source.replace(PLACEHOLDER, "").length });
  }
  patterns.sort((a, b) => b.fixed - a.fixed);
  return (text) => {
    const key = exact.get(text);
    if (key) return { key, values: {} };
    for (const p of patterns) {
      const m = p.re.exec(text);
      if (!m) continue;
      const values: Record<string, string> = {};
      p.names.forEach((name, i) => {
        values[name] = m[i + 1];
      });
      return { key: p.key, values };
    }
    return null;
  };
}

/** Câu lỗi theo ngôn ngữ của `t` (namespace SERVER_ERRORS_NS); không khớp bảng → giữ nguyên. */
export function localizeServerText(text: string, match: ServerErrorMatcher, t: Translate): string {
  const found = text ? match(text) : null;
  if (!found) return text;
  try {
    return t(found.key, found.values);
  } catch {
    return text;
  }
}
