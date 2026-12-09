// Gói bối cảnh của công cụ connector get_context (spec docs/superpowers/specs/2026-11-22-agent-context-design.md Phần C). THUẦN — có test
// (context-pack.test.ts). Đọc dữ liệu + kiểm quyền: lib/mcp/get-context.ts.

export const CONTEXT_PACK_MAX = 20_000;
export const TASK_DESCRIPTION_CHARS = 1_500;
/** File Tổng quan (người viết, ~2.500 ký tự) / Tình hình hiện tại (≤ 3.000) — trần phòng khi file dài bất thường. */
export const OVERVIEW_CHARS = 5_000;
export const SITUATION_CHARS = 4_000;
const CUT_MARK = "…(đã cắt bớt — đọc đủ bằng read_memory)";

export interface PackFile {
  path: string;
  content: string;
}

export interface PackTask {
  code: string;
  title: string;
  status: string;
  stage: string | null;
  description: string | null;
}

export interface ContextPackInput {
  /** "Dự án X" / "Sản phẩm Y" / "Việc EXC-12". */
  subject: string;
  task: PackTask | null;
  corpOverview: readonly PackFile[];
  productOverview: readonly PackFile[];
  situation: readonly PackFile[];
  /** Câu báo phần không có (vd chưa có Tổng quan sản phẩm). */
  notes: readonly string[];
}

/** Cắt `text` còn ≤ `max` ký tự (kể cả dấu cắt), ưu tiên cắt ở cuối dòng. */
export function clip(text: string, max: number, mark: string = CUT_MARK): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const room = Math.max(0, max - mark.length - 1);
  const cut = t.slice(0, room);
  const at = cut.lastIndexOf("\n");
  return `${(at > room / 2 ? cut.slice(0, at) : cut).trimEnd()}\n${mark}`;
}

const STATUS_LABEL: Readonly<Record<string, string>> = {
  TODO: "Chưa làm", IN_PROGRESS: "Đang làm", IN_REVIEW: "Chờ duyệt", DONE: "Xong", BLOCKED: "Bị chặn", CANCELLED: "Hủy",
};

function taskBlock(task: PackTask): string[] {
  const status = STATUS_LABEL[task.status] ?? task.status;
  return [
    `## Việc ${task.code}: ${task.title.replace(/\s+/g, " ").trim()}`,
    `- Trạng thái: ${status}${task.stage ? ` · ${task.stage}` : ""}`,
    ...(task.description?.trim() ? ["", clip(task.description, TASK_DESCRIPTION_CHARS)] : []),
    "",
  ];
}

function fileBlocks(heading: string, files: readonly PackFile[], max: number): string[] {
  if (files.length === 0) return [];
  return [`## ${heading}`, ...files.flatMap((f) => [`### ${f.path}`, "", clip(f.content, max), ""])];
}

/** Ghép gói Markdown: việc (nếu có) → Tình hình hiện tại → Tổng quan sản phẩm → Tổng quan công ty; tổng ≤ `max`. */
export function buildContextPack(input: ContextPackInput, max: number = CONTEXT_PACK_MAX): string {
  const lines = [
    `# Bối cảnh — ${input.subject}`,
    "",
    ...(input.task ? taskBlock(input.task) : []),
    ...fileBlocks("Tình hình hiện tại (máy dựng từ dữ liệu OS)", input.situation, SITUATION_CHARS),
    ...fileBlocks("Tổng quan sản phẩm", input.productOverview, OVERVIEW_CHARS),
    ...fileBlocks("Tổng quan công ty", input.corpOverview, OVERVIEW_CHARS),
    ...(input.notes.length > 0 ? ["## Còn thiếu", ...input.notes.map((n) => `- ${n}`), ""] : []),
  ];
  return clip(lines.join("\n"), max);
}
