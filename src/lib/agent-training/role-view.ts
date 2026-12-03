// Hồ sơ vai của agent (Users → Agent AI → chọn 1 agent → "Xem khung vai trò"): kiểu dữ liệu trả về từ src/actions/agent-roles.ts
// + hàm thuần để hiện — nhãn công cụ / giới hạn, độ mới của lần báo, đếm kiến thức theo vai, gom các bản chạy, đọc Markdown khung vai
// trò thành khối (component tự dựng thẻ React — không chèn HTML). THUẦN — có test (role-view.test.ts). Client lẫn server dùng chung.

import { AGENT_ROLES, normalizeRole, normalizeRoles, type AgentRoleName, type MemoryContextItem, type MemoryKind, type MemoryStatus } from "@/lib/agent/memory-model";
import { ROLE_PROFILE_REPORT_HOURS, type RoleProfileLimits } from "@/lib/agent/role-profile-model";
import { vnParts } from "@/lib/vn-time";
import { turnCapOf } from "@/lib/agent/model-label";

/** Quá chừng này giờ chưa báo hồ sơ → "Lâu chưa báo". */
export const ROLE_PROFILE_STALE_HOURS = 2 * ROLE_PROFILE_REPORT_HOURS;
const HOUR_MS = 60 * 60 * 1000;

/** Việc mỗi vai làm — 1 dòng trên thẻ vai. */
export const ROLE_DUTY: Readonly<Record<AgentRoleName, string>> = {
  po: "Lên kế hoạch, viết spec cho từng việc",
  dev: "Code theo spec, mở PR",
  review: "Đọc lại code của Dev, nhận xét",
  uiux: "Soát giao diện so với spec",
  tester: "Chạy thử bản của Dev, báo kết quả",
  research: "Tìm thông tin trên web cho PO",
  marketing: "Viết bài đăng cho chiến dịch truyền thông",
  meeting: "Đọc bản chép lời cuộc họp, lập danh sách việc cần làm",
  cskh: "Trả lời vận hành về sự cố bảng điểm trong nhóm chat",
  ketoan: "Báo cáo, nhắc thu nợ, làm thao tác thu chi khi kế toán nhờ",
};

/** Ảnh đại diện của vai — đầu robot theo màu + biểu tượng vai (public/agents/<vai>.svg, cũng là avatarUrl của bot agent-<vai>). */
export function roleAvatarUrl(role: AgentRoleName): string {
  return `/agents/${role}.svg`;
}

// ---------- Dữ liệu trả về ----------

export type ReportFreshness = "never" | "fresh" | "stale";

export interface RoleKnowledgeCounts {
  /** Đang dùng. */
  active: number;
  /** Đang dùng + Luôn đưa. */
  pinned: number;
  /** Chờ duyệt. */
  draft: number;
}

/** 1 bản chạy (AGENT_NAME) đã báo hồ sơ. */
export interface RoleInstanceView {
  id: string;
  agentName: string;
  /** Tên tài khoản bot báo hồ sơ. */
  botName: string | null;
  model: string;
  effort: string | null;
  /** Trần lượt (limits.maxTurns); null = không đọc được. */
  maxTurns: number | null;
  runnerVersion: string | null;
  /** Bản file vai trò sửa trên OS bản chạy đang dùng (id phiên bản); null = file gốc / bản chạy cũ chưa báo. */
  promptVersion: string | null;
  reportedAt: string;
  freshness: Exclude<ReportFreshness, "never">;
  /** Khung vai trò giống bản báo mới nhất (null khi không so — trang tổng quan). */
  samePromptAsLatest: boolean | null;
}

export interface RoleCardView {
  role: AgentRoleName;
  /** Bản báo mới nhất; null = chưa chạy lần nào. */
  latest: RoleInstanceView | null;
  /** Số bản chạy (AGENT_NAME khác nhau). */
  instanceCount: number;
  counts: RoleKnowledgeCounts;
}

/** Hồ sơ đầy đủ của bản báo mới nhất. */
export interface RoleProfileView extends RoleInstanceView {
  promptMd: string;
  tools: string[];
  browser: boolean;
  /** null = dữ liệu giới hạn hỏng. */
  limits: RoleProfileLimits | null;
  knowledgeSource: string;
}

/** Mục "Luôn đưa" đang dùng của vai. */
export interface RoleCoreItem {
  id: string;
  title: string;
  summary: string | null;
  kind: MemoryKind;
  roles: string[];
  spaceKey: string | null;
}

export interface RoleProjectOption {
  id: string;
  name: string;
  spaceKey: string;
}

export interface RoleDetailView {
  card: RoleCardView;
  latest: RoleProfileView | null;
  /** Mới báo trước. */
  instances: RoleInstanceView[];
  core: RoleCoreItem[];
  projects: RoleProjectOption[];
}

/** Kết quả "Xem trước agent nhận gì". */
export interface RolePreviewView {
  pinned: MemoryContextItem[];
  related: MemoryContextItem[];
  /** Có mục Luôn đưa bị bỏ bớt vì quá dài. */
  truncated: boolean;
}

// ---------- Độ mới của lần báo ----------

/** Chưa báo / mới báo / lâu chưa báo (quá ROLE_PROFILE_STALE_HOURS). */
export function reportFreshness(reportedAt: Date | string | null, now: Date): ReportFreshness {
  if (reportedAt === null) return "never";
  const at = new Date(reportedAt).getTime();
  if (Number.isNaN(at)) return "never";
  return now.getTime() - at > ROLE_PROFILE_STALE_HOURS * HOUR_MS ? "stale" : "fresh";
}

/** "14:05 10/11/2026" theo giờ Việt Nam (không phụ thuộc múi giờ máy chủ / trình duyệt). */
export function reportTimeLabel(iso: string): string {
  const p = vnParts(new Date(iso));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(p.hour)}:${pad(p.minute)} ${pad(p.day)}/${pad(p.month)}/${p.year}`;
}

// ---------- Công cụ / giới hạn / cấu hình ----------

export interface ToolChip {
  label: string;
  /** Tên công cụ gốc gộp vào chip này. */
  tools: string[];
}

const BROWSER_LABEL = "Mở trình duyệt";
const TOOL_GROUPS: ReadonlyArray<{ label: string; tools: readonly string[] }> = [
  { label: "Đọc code", tools: ["Read", "Grep", "Glob", "LS"] },
  { label: "Sửa code", tools: ["Edit", "Write", "MultiEdit", "NotebookEdit"] },
  { label: "Chạy lệnh", tools: ["Bash"] },
  { label: "Tìm trên web", tools: ["WebSearch", "WebFetch"] },
];

/** Tên gốc không kèm phần trong ngoặc: "Bash(npm test:*)" → "Bash". */
const baseTool = (tool: string) => tool.replace(/\(.*$/, "").trim();
const isBrowserTool = (tool: string) => /^mcp__(browser|playwright)/i.test(tool);

/** Công cụ → chip dễ hiểu (gộp cùng nhóm, theo thứ tự cố định); trình duyệt = cờ browser hoặc công cụ mcp__browser__*; lạ → tên gốc. */
export function toolChips(tools: readonly string[], browser: boolean): ToolChip[] {
  const grouped = TOOL_GROUPS.map((g) => ({ label: g.label, tools: tools.filter((t) => g.tools.includes(baseTool(t))) }));
  const browserTools = tools.filter(isBrowserTool);
  const known = new Set([...grouped.flatMap((g) => g.tools), ...browserTools]);
  const unknown = [...new Set(tools.filter((t) => !known.has(t)))].map((t) => ({ label: t, tools: [t] }));
  const browserChip = browser || browserTools.length > 0 ? [{ label: BROWSER_LABEL, tools: browserTools }] : [];
  return [...grouped.filter((g) => g.tools.length > 0), ...browserChip, ...unknown];
}

const isPositive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** Cột `limits` (JSON) → giới hạn; thiếu / sai kiểu → null. */
export function parseLimits(value: unknown): RoleProfileLimits | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isPositive(v.maxTurns) || !isPositive(v.maxBudgetUsd) || !isPositive(v.runTimeoutMin)) return null;
  const daily = v.dailyBudgetUsd;
  if (daily !== null && daily !== undefined && !isPositive(daily)) return null;
  return { maxTurns: v.maxTurns, maxBudgetUsd: v.maxBudgetUsd, runTimeoutMin: v.runTimeoutMin, dailyBudgetUsd: isPositive(daily) ? daily : null };
}

/** "$2", "$0.5", "$1.25". */
export function formatUsd(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}`;
}

/** Giới hạn mỗi lượt / mỗi ngày bằng lời. */
export function limitLines(limits: RoleProfileLimits): string[] {
  return [
    `Tối đa ${limits.maxTurns} bước`,
    `${formatUsd(limits.maxBudgetUsd)} mỗi lượt`,
    `${limits.runTimeoutMin} phút mỗi lượt`,
    limits.dailyBudgetUsd === null ? "Không giới hạn ngày" : `${formatUsd(limits.dailyBudgetUsd)} mỗi ngày`,
  ];
}

/** Mức suy nghĩ bằng lời — dùng chung với Agent Control (lib/agent/model-label.ts). */
export { effortLabel } from "@/lib/agent/model-label";

export function knowledgeSourceLabel(source: string): string {
  if (source === "os") return "Lấy từ OS";
  if (source === "file") return "Lấy từ file";
  return source;
}

// ---------- Đếm kiến thức / gom bản chạy ----------

/** Mục áp cho vai: không ghi vai (= mọi vai) hoặc có vai đó ("pm" cũ = "po"). */
export function roleApplies(roles: readonly string[], role: AgentRoleName): boolean {
  const own = normalizeRoles(roles);
  return own.length === 0 || own.includes(role);
}

export interface KnowledgeCountRow {
  roles: string[];
  status: MemoryStatus;
  pinned: boolean;
}

/** Đang dùng / Luôn đưa (đang dùng) / Chờ duyệt của 1 vai. */
export function countRoleKnowledge(rows: readonly KnowledgeCountRow[], role: AgentRoleName): RoleKnowledgeCounts {
  const counts: RoleKnowledgeCounts = { active: 0, pinned: 0, draft: 0 };
  for (const row of rows) {
    if (!roleApplies(row.roles, role)) continue;
    if (row.status === "ACTIVE") {
      counts.active += 1;
      if (row.pinned) counts.pinned += 1;
    } else if (row.status === "DRAFT") counts.draft += 1;
  }
  return counts;
}

/** 1 dòng agent_role_profile đã nạp (promptMd chỉ có ở trang chi tiết). */
export interface ProfileRow {
  id: string;
  agentName: string;
  botName: string | null;
  role: string;
  model: string;
  effort: string | null;
  runnerVersion: string | null;
  promptVersion?: string | null;
  reportedAt: Date;
  /** Cột JSON `limits` ({ maxTurns, … }) — thiếu → không biết trần lượt. */
  limits?: unknown;
  promptMd?: string;
}

/** Các bản chạy của 1 vai, mới báo trước; có promptMd thì đánh dấu bản nào khác khung vai trò của bản mới nhất. */
export function roleInstances(rows: readonly ProfileRow[], role: AgentRoleName, now: Date): RoleInstanceView[] {
  const own = rows
    .filter((r) => normalizeRole(r.role) === role)
    .sort((a, b) => b.reportedAt.getTime() - a.reportedAt.getTime() || a.agentName.localeCompare(b.agentName));
  const latestPrompt = own[0]?.promptMd;
  return own.map((r) => ({
    id: r.id,
    agentName: r.agentName,
    botName: r.botName,
    model: r.model,
    effort: r.effort,
    maxTurns: turnCapOf(r.limits),
    runnerVersion: r.runnerVersion,
    promptVersion: r.promptVersion ?? null,
    reportedAt: r.reportedAt.toISOString(),
    freshness: reportFreshness(r.reportedAt, now) === "stale" ? "stale" : "fresh",
    samePromptAsLatest: latestPrompt === undefined || r.promptMd === undefined ? null : r.promptMd === latestPrompt,
  }));
}

/** Thẻ 1 vai: bản báo mới nhất, số bản chạy (AGENT_NAME khác nhau), số kiến thức. */
export function roleCard(role: AgentRoleName, instances: readonly RoleInstanceView[], knowledge: readonly KnowledgeCountRow[]): RoleCardView {
  return {
    role,
    latest: instances[0] ?? null,
    instanceCount: new Set(instances.map((i) => i.agentName)).size,
    counts: countRoleKnowledge(knowledge, role),
  };
}

/** 6 thẻ vai theo thứ tự cố định. */
export function roleCards(profiles: readonly ProfileRow[], knowledge: readonly KnowledgeCountRow[], now: Date): RoleCardView[] {
  return AGENT_ROLES.map((role) => roleCard(role, roleInstances(profiles, role, now), knowledge));
}

// ---------- Xem trước ----------

const TASK_CODE_RE = /^[A-Z0-9]{1,10}-\d{1,9}$/;

/** Mã việc người gõ → "EXC-12" (chữ hoa, bỏ khoảng trắng); sai dạng → null. */
export function normalizeTaskCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, "").toUpperCase();
  return TASK_CODE_RE.test(code) ? code : null;
}

/** Câu báo lỗi xem trước dễ hiểu cho người dạy (câu gốc từ lib/agent/memory.ts nói kiểu API). */
export function previewErrorMessage(message: string, input: { task: string | null; project: string | null }): string {
  if (input.task && /^Task không tồn tại/i.test(message)) return `Không thấy việc ${input.task} — kiểm tra lại mã, hoặc bạn không có quyền xem việc này`;
  if (input.project && /^Dự án không tồn tại/i.test(message)) return "Không thấy dự án này — tải lại trang rồi chọn lại";
  return message;
}

// ---------- Markdown khung vai trò → khối (component dựng thẻ React; mọi chữ là text, không có HTML thô) ----------

export type MdInline =
  | { type: "text"; text: string }
  | { type: "code"; text: string }
  | { type: "strong"; children: MdInline[] }
  | { type: "em"; children: MdInline[] };

export interface MdListItem {
  content: MdInline[];
  /** Danh sách con / khối code / đoạn tiếp theo của mục. */
  blocks: MdBlock[];
}

export type MdBlock =
  | { type: "heading"; level: number; content: MdInline[] }
  | { type: "paragraph"; content: MdInline[] }
  | { type: "list"; ordered: boolean; start: number; items: MdListItem[] }
  | { type: "code"; text: string }
  | { type: "quote"; content: MdInline[] }
  | { type: "table"; rows: MdInline[][][] }
  | { type: "rule" };

const FENCE_RE = /^\s*(```|~~~)/;
const HEADING_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE_RE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const TABLE_RE = /^\s*\|.*\|\s*$/;
const TABLE_DIVIDER_RE = /^\s*\|[\s:|-]+\|\s*$/;

const indentOf = (line: string) => (/^[ \t]*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length;
const isOrderedMarker = (marker: string) => /\d/.test(marker);
const startsBlock = (line: string) =>
  FENCE_RE.test(line) || HEADING_RE.test(line) || RULE_RE.test(line) || LIST_RE.test(line) || QUOTE_RE.test(line) || TABLE_RE.test(line);

function pushText(out: MdInline[], text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last?.type === "text") out[out.length - 1] = { type: "text", text: last.text + text };
  else out.push({ type: "text", text });
}

interface InlineMatch {
  index: number;
  length: number;
  token: MdInline;
}

function nextInline(s: string): InlineMatch | null {
  const found: InlineMatch[] = [];
  const code = /`([^`\n]+)`/.exec(s);
  if (code) found.push({ index: code.index, length: code[0].length, token: { type: "code", text: code[1] } });
  const strong = /\*\*(\S(?:[^\n]*?\S)?)\*\*/.exec(s);
  if (strong) found.push({ index: strong.index, length: strong[0].length, token: { type: "strong", children: parseInline(strong[1]) } });
  const em = /(^|[^\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])/.exec(s);
  if (em) {
    const lead = em[1].length;
    found.push({ index: em.index + lead, length: em[0].length - lead, token: { type: "em", children: parseInline(em[2]) } });
  }
  // Sớm nhất thắng; cùng chỗ thì code > đậm > nghiêng (thứ tự đẩy vào).
  return found.reduce<InlineMatch | null>((best, m) => (best === null || m.index < best.index ? m : best), null);
}

/** Chữ trong 1 dòng: `code`, **đậm**, *nghiêng*; còn lại là chữ thường (kể cả ký tự HTML — hiện nguyên văn). */
export function parseInline(text: string): MdInline[] {
  const out: MdInline[] = [];
  let rest = text;
  while (rest) {
    const m = nextInline(rest);
    if (!m) {
      pushText(out, rest);
      break;
    }
    pushText(out, rest.slice(0, m.index));
    out.push(m.token);
    rest = rest.slice(m.index + m.length);
  }
  return out;
}

function readFence(lines: readonly string[], start: number): { block: MdBlock; next: number } {
  const indent = indentOf(lines[start]);
  const marker = FENCE_RE.exec(lines[start])?.[1] ?? "```";
  const body: string[] = [];
  let i = start + 1;
  while (i < lines.length && !lines[i].trim().startsWith(marker)) {
    const line = lines[i];
    body.push(line.slice(Math.min(indent, indentOf(line))));
    i += 1;
  }
  return { block: { type: "code", text: body.join("\n") }, next: Math.min(i + 1, lines.length) };
}

const nextNonBlank = (lines: readonly string[], from: number) => {
  for (let i = from; i < lines.length; i += 1) if (lines[i].trim()) return i;
  return -1;
};

function readList(lines: readonly string[], start: number): { block: MdBlock; next: number } {
  const first = LIST_RE.exec(lines[start]);
  const base = indentOf(lines[start]);
  const ordered = isOrderedMarker(first?.[2] ?? "-");
  const items: MdListItem[] = [];
  let text: string[] = [];
  let blocks: MdBlock[] = [];
  const flush = () => {
    if (text.length || blocks.length) items.push({ content: parseInline(text.join(" ")), blocks });
  };

  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // Dòng trống: danh sách còn tiếp nếu dòng kế thụt vào (thuộc mục) hoặc là mục cùng cấp cùng kiểu.
      const n = nextNonBlank(lines, i);
      const after = n === -1 ? null : LIST_RE.exec(lines[n]);
      const continues = n !== -1 && (indentOf(lines[n]) > base || (indentOf(lines[n]) === base && after !== null && isOrderedMarker(after[2]) === ordered));
      if (!continues) break;
      i += 1;
      continue;
    }
    const indent = indentOf(line);
    const item = LIST_RE.exec(line);
    if (indent <= base) {
      if (indent !== base || !item || isOrderedMarker(item[2]) !== ordered) break;
      flush();
      text = [item[3].trim()];
      blocks = [];
      i += 1;
      continue;
    }
    // Thụt vào hơn mục → thuộc mục đang đọc.
    if (FENCE_RE.test(line)) {
      const r = readFence(lines, i);
      blocks.push(r.block);
      i = r.next;
    } else if (item) {
      const r = readList(lines, i);
      blocks.push(r.block);
      i = r.next;
    } else {
      if (blocks.length === 0) text.push(line.trim());
      else blocks.push({ type: "paragraph", content: parseInline(line.trim()) });
      i += 1;
    }
  }
  flush();
  const start1 = ordered ? Number.parseInt(first?.[2] ?? "1", 10) : 1;
  return { block: { type: "list", ordered, start: Number.isFinite(start1) ? start1 : 1, items }, next: i };
}

const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => parseInline(c.trim()));

/** Markdown → khối: tiêu đề, đoạn, danh sách (lồng nhau), khối code, trích dẫn, bảng, đường kẻ. */
export function parseMarkdown(markdown: string): MdBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (FENCE_RE.test(line)) {
      const r = readFence(lines, i);
      blocks.push(r.block);
      i = r.next;
      continue;
    }
    const heading = indentOf(line) === 0 ? HEADING_RE.exec(line) : null;
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, content: parseInline(heading[2]) });
      i += 1;
      continue;
    }
    if (RULE_RE.test(line)) {
      blocks.push({ type: "rule" });
      i += 1;
      continue;
    }
    if (LIST_RE.test(line)) {
      const r = readList(lines, i);
      blocks.push(r.block);
      i = r.next;
      continue;
    }
    if (QUOTE_RE.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && QUOTE_RE.test(lines[i])) {
        parts.push((QUOTE_RE.exec(lines[i])?.[1] ?? "").trim());
        i += 1;
      }
      blocks.push({ type: "quote", content: parseInline(parts.filter(Boolean).join(" ")) });
      continue;
    }
    if (TABLE_RE.test(line)) {
      const rows: MdInline[][][] = [];
      while (i < lines.length && TABLE_RE.test(lines[i])) {
        if (!TABLE_DIVIDER_RE.test(lines[i])) rows.push(tableCells(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", rows });
      continue;
    }
    const parts = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) {
      parts.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", content: parseInline(parts.join(" ")) });
  }
  return blocks;
}
