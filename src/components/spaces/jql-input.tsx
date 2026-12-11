"use client";

import { useState, useRef, useEffect, useCallback, useMemo, useLayoutEffect } from "react";
import { INTAKE_LABEL, WORK_ITEM_INTAKES } from "@/lib/intake";
import { OptionAvatar } from "@/components/ui/person-option";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// ─── Types ──────────────────────────────────────────────────
interface JQLField {
  name: string;
  label: string;
  type: "enum" | "user" | "text" | "date" | "number" | "space";
  /** `avatarUrl` chỉ có ở field người (assignee / reporter). */
  values?: { value: string; label: string; icon?: string; avatarUrl?: string | null }[];
}

interface JQLInputProps {
  value: string;
  onChange: (value: string) => void;
  onApply: () => void;
  fields: JQLField[];
  valid?: boolean;
  error?: string | null;
  disabled?: boolean;
}

type SuggestionContext =
  | { type: "field" }
  | { type: "operator"; field: string }
  | { type: "value"; field: string; inList: boolean }
  | { type: "combinator" }
  | { type: "sort_field" }
  | { type: "sort_dir" };

type Suggestion = {
  value: string;
  label: string;
  desc?: string;
  icon?: string;
  /** Gợi ý là một người → hiện avatar trước tên. */
  avatar?: { name: string; avatarUrl?: string | null };
  category: string;
  insertSuffix?: string;
  moveCaret?: number;
};

// ─── Grammar tables ─────────────────────────────────────────
// i18n-ignore — toán tử / tên trường JQL là cú pháp, giữ nguyên ở 2 ngôn ngữ; mô tả dịch qua DESC_KEYS.
const OPERATORS: Suggestion[] = [
  { value: "=",        label: "=",        desc: "Equals",                   category: "OPERATORS", insertSuffix: ' "' },
  { value: "!=",       label: "!=",       desc: "Not equals",               category: "OPERATORS", insertSuffix: ' "' },
  { value: "in",       label: "in",       desc: "In list",                  category: "OPERATORS", insertSuffix: ' ("', moveCaret: 0 },
  { value: "not in",   label: "not in",   desc: "Not in list",              category: "OPERATORS", insertSuffix: ' ("', moveCaret: 0 },
  { value: "~",        label: "~",        desc: "Contains text",            category: "OPERATORS", insertSuffix: ' "' },
  { value: "!~",       label: "!~",       desc: "Does not contain",         category: "OPERATORS", insertSuffix: ' "' },
  { value: "is",       label: "is",       desc: "Is EMPTY / NOT EMPTY",     category: "OPERATORS", insertSuffix: " " },
  { value: ">",        label: ">",        desc: "Greater than (number)",    category: "OPERATORS", insertSuffix: " " },
  { value: "<",        label: "<",        desc: "Less than (number)",       category: "OPERATORS", insertSuffix: " " },
  { value: ">=",       label: ">=",       desc: "Greater or equal",         category: "OPERATORS", insertSuffix: " " },
  { value: "<=",       label: "<=",       desc: "Less or equal",            category: "OPERATORS", insertSuffix: " " },
];

// i18n-ignore — mô tả dịch qua DESC_KEYS lúc hiển thị
const COMBINATORS: Suggestion[] = [
  { value: "AND",      label: "AND",      desc: "Combine with AND",         category: "COMBINATION", insertSuffix: " " },
  { value: "OR",       label: "OR",       desc: "Combine with OR",          category: "COMBINATION", insertSuffix: " " },
  { value: "ORDER BY", label: "ORDER BY", desc: "Sort results",             category: "SORTING",     insertSuffix: " " },
];

// i18n-ignore — như OPERATORS
const SORT_FIELDS: Suggestion[] = [
  { value: "createdDate", label: "createdDate",  desc: "Created date",     category: "SORT FIELDS", insertSuffix: " " },
  { value: "updatedDate", label: "updatedDate",  desc: "Last updated",     category: "SORT FIELDS", insertSuffix: " " },
  { value: "dueDate",     label: "dueDate",      desc: "Due date",         category: "SORT FIELDS", insertSuffix: " " },
  { value: "priority",    label: "priority",     desc: "Priority",         category: "SORT FIELDS", insertSuffix: " " },
  { value: "status",      label: "status",       desc: "Status",           category: "SORT FIELDS", insertSuffix: " " },
  { value: "summary",     label: "summary",      desc: "Title",            category: "SORT FIELDS", insertSuffix: " " },
  { value: "points",      label: "points",       desc: "Story points",     category: "SORT FIELDS", insertSuffix: " " },
  { value: "estimate",    label: "estimate",     desc: "Estimate (hours)", category: "SORT FIELDS", insertSuffix: " " },
];

// i18n-ignore — mô tả dịch qua DESC_KEYS lúc hiển thị
const SORT_DIRS: Suggestion[] = [
  { value: "ASC",  label: "ASC",  desc: "Ascending",  category: "DIRECTION", insertSuffix: " " },
  { value: "DESC", label: "DESC", desc: "Descending", category: "DIRECTION", insertSuffix: " " },
];

// i18n-ignore — mô tả dịch qua DESC_KEYS lúc hiển thị
const IS_VALUES: Suggestion[] = [
  { value: "EMPTY",     label: "EMPTY",     desc: "No value",  category: "EMPTY STATES", insertSuffix: " " },
  { value: "NOT EMPTY", label: "NOT EMPTY", desc: "Has value", category: "EMPTY STATES", insertSuffix: " " },
];

/**
 * Mô tả gợi ý của bảng cú pháp (cột phải danh sách gợi ý) → khoá chữ (OGS-130). Từ khoá JQL (in, AND, ORDER BY, createdDate…) là cú
 * pháp người dùng gõ nên giữ nguyên ở 2 ngôn ngữ; chỉ dịch phần mô tả.
 */
// i18n-ignore — bảng tra khoá, không phải chữ hiển thị
const DESC_KEYS: Record<string, string> = {
  Equals: "desc.equals",
  "Not equals": "desc.notEquals",
  "In list": "desc.inList",
  "Not in list": "desc.notInList",
  "Contains text": "desc.contains",
  "Does not contain": "desc.notContains",
  "Is EMPTY / NOT EMPTY": "desc.isEmpty",
  "Greater than (number)": "desc.greater",
  "Less than (number)": "desc.less",
  "Greater or equal": "desc.greaterOrEqual",
  "Less or equal": "desc.lessOrEqual",
  "Combine with AND": "desc.and",
  "Combine with OR": "desc.or",
  "Sort results": "desc.orderBy",
  "Created date": "desc.createdDate",
  "Last updated": "desc.updatedDate",
  "Due date": "desc.dueDate",
  Priority: "desc.priority",
  Status: "desc.status",
  Title: "desc.title",
  "Story points": "desc.points",
  "Estimate (hours)": "desc.estimate",
  Ascending: "desc.asc",
  Descending: "desc.desc",
  "No value": "desc.empty",
  "Has value": "desc.notEmpty",
};

const KEYWORDS = new Set([
  "AND", "OR", "NOT", "ORDER", "BY", "ASC", "DESC", "IN", "IS", "EMPTY", "NULL",
]);

// ─── Tokenizer (for syntax highlighting) ────────────────────
type Tok = { type: "field" | "operator" | "value" | "keyword" | "paren" | "number" | "text" | "space"; text: string };

function tokenize(input: string, fields: Set<string>): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < input.length) {
    const c = input[i];
    if (/\s/.test(c)) {
      let j = i;
      while (j < input.length && /\s/.test(input[j])) j++;
      out.push({ type: "space", text: input.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < input.length && input[j] !== '"') j++;
      if (j < input.length) j++;
      out.push({ type: "value", text: input.slice(i, j) });
      i = j;
      continue;
    }
    if (c === "(" || c === ")" || c === ",") {
      out.push({ type: "paren", text: c });
      i++;
      continue;
    }
    const rest = input.slice(i);
    const op = rest.match(/^(!=|>=|<=|!~|~|=|>|<)/);
    if (op) {
      out.push({ type: "operator", text: op[0] });
      i += op[0].length;
      continue;
    }
    const word = rest.match(/^[\w\-.]+/);
    if (word) {
      const w = word[0];
      const upper = w.toUpperCase();
      let type: Tok["type"] = "text";
      if (KEYWORDS.has(upper)) type = "keyword";
      else if (fields.has(w.toLowerCase())) type = "field";
      else if (/^-?\d+(?:\.\d+)?$/.test(w)) type = "number";
      out.push({ type, text: w });
      i += w.length;
      continue;
    }
    out.push({ type: "text", text: c });
    i++;
  }
  return out;
}

const TOKEN_CLASS: Record<Tok["type"], string> = {
  field:    "text-blue-700 font-semibold",
  operator: "text-pink-600",
  value:    "text-emerald-700",
  keyword:  "text-violet-700 font-semibold",
  paren:    "text-slate-400",
  number:   "text-emerald-700",
  text:     "text-slate-800",
  space:    "",
};

// ─── Cursor context parsing ─────────────────────────────────
function getCursorContext(text: string, cursorPos: number, fields: JQLField[]): SuggestionContext {
  const before = text.slice(0, cursorPos);
  const trimmed = before.trimEnd();

  // Inside `in (` or `not in (` list — keep suggesting values until `)`
  const inListMatch = trimmed.match(/(\w+)\s+(?:not\s+)?in\s*\(([^)]*)$/i);
  if (inListMatch) {
    const fname = inListMatch[1].toLowerCase();
    if (fields.some((f) => f.name.toLowerCase() === fname)) {
      return { type: "value", field: fname, inList: true };
    }
  }

  // After `is` or `is not` → suggest EMPTY / NOT EMPTY
  if (/\bis\s+(?:not\s+)?$/i.test(trimmed)) {
    return { type: "value", field: "", inList: false };
  }

  // After ORDER BY <field> → suggest direction
  if (/ORDER\s+BY\s+\w+\s*$/i.test(trimmed)) {
    return { type: "sort_dir" };
  }

  // After ORDER BY → suggest sort fields
  if (/ORDER\s+BY\s*$/i.test(trimmed)) {
    return { type: "sort_field" };
  }

  // Completed condition → suggest combinator / ORDER BY
  const lastCondition = trimmed.match(
    /(?:=|!=|~|!~)\s*"[^"]*"\s*$|(?:not\s+)?in\s*\([^)]*\)\s*$|is\s+(?:not\s+)?(?:EMPTY|NULL)\s*$|(?:>|<|>=|<=)\s*\S+\s*$/i
  );
  if (lastCondition) {
    return { type: "combinator" };
  }

  // After AND/OR/NOT → suggest field
  if (/(?:AND|OR|NOT)\s*$/i.test(trimmed)) {
    return { type: "field" };
  }

  // After field → suggest operator
  const fieldOpMatch = trimmed.match(/(\w+)\s*(?:=|!=|~|!~|>=|<=|>|<|\bin\b|\bis\b|\bnot\s+in\b|\bis\s+not\b)\s*"?[^"]*$/i);
  if (fieldOpMatch) {
    const fname = fieldOpMatch[1].toLowerCase();
    if (fields.some((f) => f.name.toLowerCase() === fname)) {
      return { type: "value", field: fname, inList: false };
    }
  }

  const fieldMatch = trimmed.match(/(\w+)\s*$/);
  if (fieldMatch) {
    const name = fieldMatch[1].toLowerCase();
    const isField = fields.some((f) => f.name.toLowerCase() === name);
    if (isField) return { type: "operator", field: name };
  }

  return { type: "field" };
}

// ─── Client-side validation (best-effort) ───────────────────
function validateJQL(tr: (key: string, values?: Record<string, string>) => string, text: string, fields: JQLField[]): string | null {
  const t = text.trim();
  if (!t) return null;
  // Strip ORDER BY
  const orderMatch = t.match(/^(.*?)\s*ORDER\s+BY\s+(.+)$/i);
  const body = orderMatch ? orderMatch[1].trim() : t;
  const sortPart = orderMatch ? orderMatch[2].trim() : "";

  if (body) {
    // Simple check: quotes balanced
    const dq = (body.match(/"/g) ?? []).length;
    if (dq % 2 !== 0) return tr("loiChuoiChuaDong");
    const op = (body.match(/\(/g) ?? []).length;
    const cp = (body.match(/\)/g) ?? []).length;
    if (op !== cp) return tr("loiNgoacChuaKhop");
    // Each condition must have valid field
    const fieldNames = new Set(fields.map((f) => f.name.toLowerCase()));
    const usedFields = [...body.matchAll(/(?:^|\s|\()(\w+)\s*(?:=|!=|~|!~|>=|<=|>|<|\bin\b|\bis\b|\bnot\s+in\b)/gi)];
    for (const m of usedFields) {
      const f = m[1].toLowerCase();
      if (!fieldNames.has(f) && !KEYWORDS.has(f.toUpperCase())) {
        return tr("loiTruongKhongCo", { field: m[1] });
      }
    }
  }

  if (sortPart) {
    const sortField = sortPart.match(/^(\w+)/)?.[1];
    if (!sortField) return tr("loiThieuTruongSapXep");
  }
  return null;
}

// ─── Component ──────────────────────────────────────────────
export function JQLInput({ value, onChange, onApply, fields, valid = true, error = null, disabled = false }: JQLInputProps) {
  const tr = useTranslations("components.spaces.jqlInput");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [cursorPos, setCursorPos] = useState(value.length);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayRef = useRef<HTMLPreElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const fieldNameSet = useMemo(() => new Set(fields.map((f) => f.name.toLowerCase())), [fields]);
  const tokens = useMemo(() => tokenize(value, fieldNameSet), [value, fieldNameSet]);

  // Client-side validation
  const clientError = useMemo(() => validateJQL(tr, value, fields), [tr, value, fields]);
  const effectiveError = error ?? clientError;
  const isValid = valid && !effectiveError;

  // Current word under cursor (for filtering suggestions).
  // Ignore JQL keywords like ORDER/BY/AND so the dropdown stays open when cursor is on them.
  const currentWord = useMemo(() => {
    const before = value.slice(0, cursorPos);
    const match = before.match(/([\w.-]+)$/);
    if (!match) return "";
    const w = match[1];
    if (KEYWORDS.has(w.toUpperCase())) return "";
    return w;
  }, [value, cursorPos]);

  const context = useMemo(() => getCursorContext(value, cursorPos, fields), [value, cursorPos, fields]);

  const suggestions: Suggestion[] = useMemo(() => {
    const word = currentWord.toLowerCase().replace(/"/g, "");

    switch (context.type) {
      case "field": {
        const items: Suggestion[] = fields.map((f) => ({
          value: f.name,
          label: f.name,
          desc: f.label,
          category: "FIELDS",
          insertSuffix: " ",
        }));
        if (!word) return items;
        const filtered = items.filter((i) => i.value.toLowerCase().includes(word));
        return filtered.length > 0 ? filtered : items;
      }
      case "operator": {
        return OPERATORS;
      }
      case "value": {
        // "is" context — suggest EMPTY / NOT EMPTY
        if (context.field === "") {
          return IS_VALUES;
        }
        const field = fields.find((f) => f.name.toLowerCase() === context.field);
        const suffix = context.inList ? '", "' : '" ';
        const items: Suggestion[] = (field?.values ?? []).map((v) => ({
          value: v.value,
          label: v.label,
          icon: v.icon,
          ...(field?.type === "user" ? { avatar: { name: v.label, avatarUrl: v.avatarUrl } } : {}),
          category: "FIELD VALUES",
          insertSuffix: suffix,
        }));
        const unset: Suggestion[] = [
          { value: "EMPTY", label: "EMPTY", desc: "No value", category: "EMPTY STATES", insertSuffix: " " }, // i18n-ignore — dịch qua DESC_KEYS
        ];
        const all = [...items, ...unset];
        return word ? all.filter((i) => i.label.toLowerCase().includes(word) || i.value.toLowerCase().includes(word)) : all;
      }
      case "combinator": {
        const items = COMBINATORS;
        return word ? items.filter((i) => i.value.toLowerCase().includes(word)) : items;
      }
      case "sort_field": {
        return word ? SORT_FIELDS.filter((i) => i.value.toLowerCase().includes(word)) : SORT_FIELDS;
      }
      case "sort_dir": {
        return SORT_DIRS;
      }
    }
  }, [context, fields, currentWord]);

  // Group suggestions by category for display
  const grouped = useMemo(() => {
    const groups = new Map<string, Suggestion[]>();
    for (const s of suggestions) {
      const g = groups.get(s.category) ?? [];
      g.push(s);
      groups.set(s.category, g);
    }
    return groups;
  }, [suggestions]);

  // Insert a suggestion at the cursor
  const insertSuggestion = useCallback((s: Suggestion) => {
    const before = value.slice(0, cursorPos);
    const after = value.slice(cursorPos);

    // Replace the current partial word
    const wordMatch = before.match(/([\w.-]+)$/);
    const prefixEnd = wordMatch ? before.slice(0, before.length - wordMatch[1].length) : before;

    // For value suggestions outside an `in (...)` list, wrap the value
    let insert = s.value;
    const needsQuote = context.type === "value" && context.field !== "" && s.value !== "EMPTY" && s.value !== "NOT EMPTY";
    if (needsQuote && !context.inList) {
      insert = `"${s.value}"`;
    } else if (needsQuote && context.inList) {
      insert = `"${s.value}"`;
    }
    const suffix = s.insertSuffix ?? " ";
    const fullInsert = insert + suffix;

    const next = prefixEnd + fullInsert + after;
    onChange(next);

    const newPos = prefixEnd.length + fullInsert.length + (s.moveCaret ?? 0);
    setCursorPos(newPos);
    setShowSuggestions(true);
    setSelectedIdx(0);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(newPos, newPos);
      }
    }, 0);
  }, [value, cursorPos, context, onChange]);

  // Keyboard
  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter") {
      if (e.shiftKey) return;
      if (showSuggestions && suggestions.length > 0) {
        e.preventDefault();
        insertSuggestion(suggestions[selectedIdx]);
      } else {
        e.preventDefault();
        onApply();
      }
      return;
    }
    if (e.key === "Escape") { setShowSuggestions(false); return; }
    if (e.key === "ArrowDown") { e.preventDefault(); setSelectedIdx((i) => Math.min(i + 1, suggestions.length - 1)); return; }
    if (e.key === "ArrowUp")   { e.preventDefault(); setSelectedIdx((i) => Math.max(i - 1, 0)); return; }
    if (e.key === "Tab" && showSuggestions && suggestions.length > 0) {
      e.preventDefault();
      insertSuggestion(suggestions[selectedIdx]);
    }
  }

  // Click outside closes
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as Node;
      if (dropdownRef.current?.contains(target)) return;
      if (textareaRef.current?.contains(target)) return;
      setShowSuggestions(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => { setSelectedIdx(0); }, [suggestions]);

  // Scroll selected row into view
  useEffect(() => {
    if (!dropdownRef.current) return;
    const el = dropdownRef.current.querySelector(`[data-idx="${selectedIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIdx]);

  // Auto-grow textarea to match content
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [value]);

  // Sync overlay scroll with textarea
  function syncScroll() {
    if (overlayRef.current && textareaRef.current) {
      overlayRef.current.scrollTop = textareaRef.current.scrollTop;
      overlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }
  }

  let flat = -1;

  return (
    <div className="relative flex-1 min-w-0">
      <div className={`relative rounded-md border transition-colors ${
        disabled
          ? "border-slate-200 bg-slate-100"
          : isValid
            ? "border-slate-300 bg-white focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-200"
            : "border-red-300 bg-red-50/50 focus-within:ring-1 focus-within:ring-red-200"
      }`}>
        {/* Status icon */}
        <div className="pointer-events-none absolute left-2.5 top-[9px] z-10">
          {isValid ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round"><path d="M20 6L9 17l-5-5" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
          )}
        </div>

        {/* Syntax-highlighted overlay */}
        <pre
          ref={overlayRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words pl-8 pr-3 py-2 text-[13px] font-mono leading-5"
        >
          {tokens.map((t, i) => (
            <span key={i} className={TOKEN_CLASS[t.type]}>{t.text}</span>
          ))}
          {/* trailing space so caret at end has room */}
          <span>{"\u200B"}</span>
        </pre>

        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setCursorPos(e.target.selectionStart ?? e.target.value.length);
            setShowSuggestions(true);
          }}
          onFocus={() => setShowSuggestions(true)}
          onClick={(e) => {
            setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? value.length);
            setShowSuggestions(true);
          }}
          onSelect={(e) => setCursorPos((e.target as HTMLTextAreaElement).selectionStart ?? value.length)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          spellCheck={false}
          rows={1}
          // i18n-ignore — ví dụ cú pháp JQL (từ khoá giữ nguyên ở 2 ngôn ngữ)
          placeholder='status = "TODO" AND type in ("Bug","Story") ORDER BY createdDate DESC'
          className="relative z-[1] block w-full resize-none overflow-hidden bg-transparent pl-8 pr-10 py-2 text-[13px] font-mono leading-5 text-transparent caret-slate-900 placeholder:text-slate-400 focus:outline-none disabled:cursor-not-allowed"
        />

        {/* Dropdown chevron — clickable affordance */}
        {!disabled && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setShowSuggestions((s) => !s);
              textareaRef.current?.focus();
            }}
            title={tr("showSuggestions")}
            className={`absolute right-1.5 top-1.5 z-10 flex h-6 w-6 items-center justify-center rounded text-slate-400 transition-transform hover:bg-slate-100 hover:text-slate-600 ${showSuggestions ? "rotate-180" : ""}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
          </button>
        )}
      </div>

      {/* Error banner */}
      {effectiveError && !disabled && (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-red-600">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>
          <span>{effectiveError}</span>
        </div>
      )}

      {/* Suggestions dropdown */}
      {showSuggestions && !disabled && suggestions.length > 0 && (
        <div
          ref={dropdownRef}
          className="absolute left-0 top-full z-50 mt-1 w-[min(100%,560px)] max-h-[360px] overflow-auto rounded-lg border border-slate-200 bg-white shadow-xl"
        >
          {[...grouped.entries()].map(([category, items]) => (
            <div key={category}>
              <div className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50 px-3 py-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{category}</span>
              </div>
              {items.map((item) => {
                flat++;
                const idx = flat;
                return (
                  <button
                    type="button"
                    key={`${category}-${item.value}`}
                    data-idx={idx}
                    onMouseDown={(e) => { e.preventDefault(); insertSuggestion(item); }}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors ${
                      idx === selectedIdx ? "bg-blue-50" : "hover:bg-slate-50"
                    }`}
                  >
                    {item.icon && <span className="shrink-0 text-[14px]">{item.icon}</span>}
                    {item.avatar && <OptionAvatar name={item.avatar.name} avatarUrl={item.avatar.avatarUrl} />}
                    <span className={`flex-1 text-[13px] font-mono ${idx === selectedIdx ? "text-blue-700 font-semibold" : "text-slate-800"}`}>
                      {item.label}
                    </span>
                    {item.desc && (
                      <span className="shrink-0 text-[11px] text-slate-400">{DESC_KEYS[item.desc] ? tr(DESC_KEYS[item.desc]) : item.desc}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {/* Hint footer */}
          <div className="sticky bottom-0 flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-3 py-1.5 text-[10px] text-slate-500">
            <span>
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[9px]">↑↓</kbd> {tr("navigate")}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[9px]">Tab</kbd> {tr("select")}{/* i18n-ignore — tên phím */}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[9px]">Enter</kbd> {tr("run")}
            </span>
            <span className="italic">{tr("result", { count: suggestions.length })}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Build fields from space data ───────────────────────────
export function buildJQLFields(tr: Translate, opts: {
  workItemTypes: { id: string; name: string; icon: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  epics: { id: string; title: string }[];
  sprints?: { id: string; name: string }[];
  releases?: { id: string; name: string }[];
  /** Tên trạng thái Discovery theo ngôn ngữ (common.intake.label.<mã>) — OGS-130. */
  intakeLabel?: (intake: string) => string;
}): JQLField[] {
  return [
    {
      name: "status", label: tr("statusB"), type: "enum",
      values: [
        { value: "TODO", label: tr("toDo") },
        { value: "IN_PROGRESS", label: tr("iNPROGRESS") },
        { value: "DONE", label: tr("doneStatus") },
      ],
    },
    {
      name: "type", label: tr("workType"), type: "enum",
      values: opts.workItemTypes.map((t) => ({ value: t.name, label: t.name, icon: t.icon })),
    },
    {
      name: "priority", label: tr("priorityB"), type: "enum",
      values: [
        { value: "HIGH", label: tr("high") },
        { value: "MEDIUM", label: tr("medium") },
        { value: "LOW", label: tr("low") },
      ],
    },
    { name: "assignee", label: tr("assignee"), type: "user",
      values: opts.members.map((m) => ({ value: m.name, label: m.name, avatarUrl: m.avatarUrl })) },
    { name: "reporter", label: tr("reporter"), type: "user",
      values: opts.members.map((m) => ({ value: m.name, label: m.name, avatarUrl: m.avatarUrl })) },
    { name: "parent",   label: tr("epicParent"), type: "text",
      values: opts.epics.map((e) => ({ value: e.title, label: e.title })) },
    ...(opts.sprints ? [{
      name: "sprint", label: tr("sprint"), type: "text" as const,
      values: opts.sprints.map((s) => ({ value: s.name, label: s.name })),
    }] : []),
    ...(opts.releases ? [{
      name: "release", label: tr("release"), type: "text" as const,
      values: opts.releases.map((r) => ({ value: r.name, label: r.name })),
    }] : []),
    { name: "summary",     label: tr("title"),       type: "text" },
    { name: "description", label: tr("description"), type: "text" },
    { name: "environment", label: tr("environment"), type: "text" },
    { name: "severity",    label: tr("severity"),    type: "enum", values: [
      { value: "CRITICAL", label: tr("critical") },
      { value: "MAJOR",    label: tr("major") },
      { value: "MINOR",    label: tr("minor") },
      { value: "TRIVIAL",  label: tr("trivial") },
    ] },
    { name: "points",   label: tr("storyPoints"), type: "number" },
    { name: "estimate", label: tr("estimateH"), type: "number" },
    { name: "dueDate",  label: tr("dueDateB"),     type: "date" },
    // Discovery: sheet mặc định chỉ hiện việc đã quyết định làm; lọc intake để xem đề xuất / Không làm.
    { name: "intake", label: tr("discovery"), type: "enum",
      values: WORK_ITEM_INTAKES.map((intake) => ({ value: intake, label: opts.intakeLabel?.(intake) ?? INTAKE_LABEL[intake] })) },
  ];
}
