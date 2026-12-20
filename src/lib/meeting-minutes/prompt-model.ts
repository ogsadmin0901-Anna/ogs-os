// Ghi biên bản họp (OGS-165) — chép lời → lời gọi Claude → biên bản Markdown. THUẦN, test: prompt-model.test.ts.
// Claude chỉ trả nội dung (JSON: tóm tắt, quyết định, danh sách việc, còn treo); phần "Thông tin cuộc họp" và khung các mục do code
// dựng từ dữ liệu sự kiện → biên bản luôn đủ mục, không phụ thuộc AI viết đúng tiêu đề.

import { formatBlockRange, formatMinutes, vnMinuteOfDay, vnYmd } from "@/lib/calendar-time";
import { normalizeFileName } from "@/lib/corp-memory/model";
import { MEETING_ERRORS, MeetingStepError } from "./status-model";

// ---------- Chép lời ----------

/** 1 mẩu chữ Soniox trả về (đã nối lại thành câu theo người nói). */
export interface TranscriptToken {
  text: string;
  /** Người nói ("1", "2"…) khi bật tách người nói; không có = không rõ. */
  speaker?: string | null;
}

/** Ghép mẩu chữ thành bản chép lời: mỗi lượt nói 1 dòng "Người 1: …" (không tách được người nói → 1 đoạn liền). */
export function transcriptFromTokens(tokens: readonly TranscriptToken[]): string {
  const lines: { speaker: string | null; text: string }[] = [];
  for (const token of tokens) {
    if (!token.text) continue;
    const speaker = token.speaker ? String(token.speaker) : null;
    const last = lines[lines.length - 1];
    if (last && last.speaker === speaker) last.text += token.text;
    else lines.push({ speaker, text: token.text });
  }
  return lines
    .map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
    .filter((line) => line.text)
    .map((line) => (line.speaker ? `Người ${line.speaker}: ${line.text}` : line.text))
    .join("\n");
}

/** Bản chép lời không có chữ nào (ghi phải lúc im lặng / micro tắt). */
export function isEmptyTranscript(text: string | null | undefined): boolean {
  return !text || text.replace(/[\s.,!?…-]+/g, "") === "";
}

// ---------- Lời gọi Claude ----------

export interface MeetingInfo {
  title: string;
  startAt: Date;
  endAt: Date;
  /** Tên người tham gia (chủ lịch + người được mời). */
  participants: readonly string[];
  /** Người bấm Ghi. */
  recordedBy: string;
  durationSec: number | null;
}

/** Bản chép lời đưa vào Claude tối đa (ký tự) — họp 3 giờ thường dưới mức này; dài hơn thì giữ đầu + cuối. */
export const TRANSCRIPT_PROMPT_MAX = 250_000;
const CUT_MARK = "\n[… lược bớt phần giữa vì bản chép lời quá dài …]\n";

export function clipTranscript(text: string, max = TRANSCRIPT_PROMPT_MAX): string {
  if (text.length <= max) return text;
  const keep = max - CUT_MARK.length;
  const head = Math.ceil(keep * 0.6);
  return text.slice(0, head) + CUT_MARK + text.slice(text.length - (keep - head));
}

export const MINUTES_SYSTEM_PROMPT = [
  "Bạn là thư ký cuộc họp của công ty OGS. Từ bản chép lời (tiếng Việt, do máy chép nên có thể sai chính tả, tên riêng), hãy viết biên bản ngắn gọn, đúng ý người nói.",
  "Chỉ dựa vào bản chép lời — không bịa thông tin. Người làm và hạn chót chỉ ghi khi trong cuộc họp nói rõ; không rõ thì để null.",
  "Trả về DUY NHẤT 1 đối tượng JSON (không thêm chữ nào khác), đúng mẫu:",
  '{"summary": "3–6 câu tóm tắt", "decisions": ["quyết định đã chốt"], "actionItems": [{"task": "việc cần làm", "owner": "tên người làm hoặc null", "due": "hạn chót hoặc null"}], "openIssues": ["vấn đề còn treo, chưa chốt"]}',
  "Mục nào không có thì để mảng rỗng. Viết tiếng Việt.",
].join("\n");

export function buildMinutesUserPrompt(info: MeetingInfo, transcript: string): string {
  return [
    `Cuộc họp: ${info.title}`,
    `Thời gian: ${formatBlockRange(info.startAt, info.endAt, "vi")}`,
    `Người tham gia: ${info.participants.join(", ") || "không rõ"}`,
    "",
    "<transcript>",
    clipTranscript(transcript),
    "</transcript>",
  ].join("\n");
}

// ---------- Đọc kết quả Claude ----------

export interface MinutesActionItem {
  task: string;
  owner: string | null;
  due: string | null;
}

export interface MinutesContent {
  summary: string;
  decisions: string[];
  actionItems: MinutesActionItem[];
  openIssues: string[];
}

const ITEM_MAX = 1000;
const LIST_MAX = 100;
const SUMMARY_MAX = 5000;

const oneLine = (value: string, max = ITEM_MAX): string => value.replace(/\s+/g, " ").trim().slice(0, max);

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = oneLine(value);
  return text && !/^(null|none|không rõ|chưa rõ)$/i.test(text) ? text : null;
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => (typeof item === "string" && oneLine(item) ? [oneLine(item)] : [])).slice(0, LIST_MAX);
}

function actionList(value: unknown): MinutesActionItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item): MinutesActionItem[] => {
      if (typeof item === "string") return oneLine(item) ? [{ task: oneLine(item), owner: null, due: null }] : [];
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const task = textOrNull(row.task);
      return task ? [{ task, owner: textOrNull(row.owner), due: textOrNull(row.due) }] : [];
    })
    .slice(0, LIST_MAX);
}

/** JSON trong câu trả lời của Claude (bỏ ```json …``` / chữ thừa quanh). Sai mẫu → MeetingStepError(badAiResult). */
export function parseMinutesResult(raw: string): MinutesContent {
  const text = raw.replace(/```(?:json)?/gi, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new MeetingStepError(MEETING_ERRORS.badAiResult);
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new MeetingStepError(MEETING_ERRORS.badAiResult);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new MeetingStepError(MEETING_ERRORS.badAiResult);
  const obj = data as Record<string, unknown>;
  const summary = typeof obj.summary === "string" ? obj.summary.trim().slice(0, SUMMARY_MAX) : "";
  const content: MinutesContent = {
    summary,
    decisions: textList(obj.decisions),
    actionItems: actionList(obj.actionItems),
    openIssues: textList(obj.openIssues),
  };
  if (!content.summary && !content.decisions.length && !content.actionItems.length && !content.openIssues.length) {
    throw new MeetingStepError(MEETING_ERRORS.badAiResult);
  }
  return content;
}

// ---------- Biên bản Markdown ----------

export const MINUTES_SECTIONS = ["Thông tin cuộc họp", "Tóm tắt", "Quyết định", "Danh sách việc", "Còn treo"] as const;
const NONE = "_Không có._";

/** Chữ trong 1 dòng danh sách Markdown: bỏ xuống dòng, không để dòng bắt đầu bằng ký tự tiêu đề / danh sách. */
const mdInline = (value: string): string => oneLine(value).replace(/^[#>*+-]+\s*/, "");

function durationText(sec: number | null): string | null {
  if (!sec || sec <= 0) return null;
  const minutes = Math.max(1, Math.round(sec / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút` : `${minutes} phút`;
}

const bullets = (items: readonly string[]): string => (items.length ? items.map((item) => `- ${mdInline(item)}`).join("\n") : NONE);

export function renderMinutesMarkdown(info: MeetingInfo, content: MinutesContent): string {
  const duration = durationText(info.durationSec);
  const infoLines = [
    `- **Tên:** ${mdInline(info.title)}`,
    `- **Thời gian:** ${formatBlockRange(info.startAt, info.endAt, "vi")}`,
    `- **Người tham gia:** ${info.participants.length ? info.participants.map(mdInline).join(", ") : "Không rõ"}`,
    `- **Người ghi âm:** ${mdInline(info.recordedBy)}`,
    ...(duration ? [`- **Thời lượng ghi:** ${duration}`] : []),
  ];
  const actions = content.actionItems.length
    ? content.actionItems
        .map((item) => `- [ ] ${mdInline(item.task)} · ${item.owner ? mdInline(item.owner) : "chưa rõ người làm"} · ${item.due ? mdInline(item.due) : "chưa rõ hạn"}`)
        .join("\n")
    : NONE;
  return [
    `# Biên bản họp: ${mdInline(info.title)}`,
    "",
    `## ${MINUTES_SECTIONS[0]}`,
    infoLines.join("\n"),
    "",
    `## ${MINUTES_SECTIONS[1]}`,
    content.summary.trim() || NONE,
    "",
    `## ${MINUTES_SECTIONS[2]}`,
    bullets(content.decisions),
    "",
    `## ${MINUTES_SECTIONS[3]}`,
    actions,
    "",
    `## ${MINUTES_SECTIONS[4]}`,
    bullets(content.openIssues),
    "",
    "---",
    "_Biên bản do AI viết từ bản ghi âm — có thể sai tên riêng / con số, hãy đối chiếu khi cần._",
    "",
  ].join("\n");
}

/** Tên file trong Bộ nhớ: "Biên bản 2026-12-20 09h00 - <tên cuộc họp>.md". */
export function minutesFileName(title: string, startAt: Date): string {
  const time = formatMinutes(vnMinuteOfDay(startAt)).replace(":", "h");
  return normalizeFileName(`Biên bản ${vnYmd(startAt)} ${time} - ${title}`) ?? `Biên bản ${vnYmd(startAt)}.md`;
}
