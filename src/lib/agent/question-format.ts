import { z } from "zod";

// Bộ câu hỏi có lựa chọn của bot AI (AgentQuestion) — kiểm dữ liệu, dựng bình luận dự phòng, kiểm & dựng câu trả lời. THUẦN — có test.
// Người được hỏi bấm chọn 1 phương án mỗi câu (hoặc gõ "Khác"); câu trả lời được đăng thành bình luận của chính họ để AI đọc.

export const QUESTION_LIMITS = { items: 8, options: 5, title: 300, context: 600, label: 200, intro: 500, other: 1000 } as const;

const optionKeys = ["A", "B", "C", "D", "E"] as const;

const itemSchema = z.object({
  title: z.string().trim().min(1, "Câu hỏi trống").max(QUESTION_LIMITS.title),
  context: z.string().trim().max(QUESTION_LIMITS.context).optional(),
  options: z.array(z.string().trim().min(1, "Phương án trống").max(QUESTION_LIMITS.label)).min(2, "Mỗi câu cần ít nhất 2 phương án").max(QUESTION_LIMITS.options),
  /** Vị trí (0-based) phương án bot đề xuất — được chọn sẵn trên màn hình. */
  recommended: z.number().int().min(0).optional(),
  allowOther: z.boolean().default(true),
});

const payloadInputSchema = z.object({
  intro: z.string().trim().max(QUESTION_LIMITS.intro).default(""),
  questions: z.array(itemSchema).min(1, "Cần ít nhất 1 câu hỏi").max(QUESTION_LIMITS.items),
});

export interface QuestionOption {
  key: string;
  label: string;
}
export interface QuestionItem {
  id: string;
  title: string;
  context?: string;
  options: QuestionOption[];
  recommended?: string;
  allowOther: boolean;
}
export interface QuestionPayload {
  intro: string;
  items: QuestionItem[];
}
export type QuestionAnswers = Record<string, { option: string | null; other: string | null }>;

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Dữ liệu câu hỏi không hợp lệ";
}

/** Dữ liệu bot gửi → payload chuẩn (Q1…, A…). Sai → Error với câu tiếng Việt. */
export function parseQuestionPayload(input: unknown): QuestionPayload {
  const parsed = payloadInputSchema.safeParse(input);
  if (!parsed.success) throw new Error(firstIssue(parsed.error));
  return {
    intro: parsed.data.intro,
    items: parsed.data.questions.map((q, i) => {
      const options = q.options.map((label, j) => ({ key: optionKeys[j], label }));
      const recommended = q.recommended !== undefined && q.recommended < options.length ? options[q.recommended].key : undefined;
      return { id: `Q${i + 1}`, title: q.title, ...(q.context ? { context: q.context } : {}), options, ...(recommended ? { recommended } : {}), allowOther: q.allowOther };
    }),
  };
}

/** Đọc lại payload đã lưu (Json trong DB) — dữ liệu hỏng → null (UI hiện bình luận thường). */
export function readStoredPayload(value: unknown): QuestionPayload | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { intro?: unknown; items?: unknown };
  if (!Array.isArray(v.items)) return null;
  const items: QuestionItem[] = [];
  for (const raw of v.items) {
    const it = raw as Partial<QuestionItem> | null;
    if (!it || typeof it.id !== "string" || typeof it.title !== "string" || !Array.isArray(it.options)) return null;
    items.push({
      id: it.id,
      title: it.title,
      ...(typeof it.context === "string" ? { context: it.context } : {}),
      options: it.options.filter((o): o is QuestionOption => !!o && typeof o.key === "string" && typeof o.label === "string"),
      ...(typeof it.recommended === "string" ? { recommended: it.recommended } : {}),
      allowOther: it.allowOther !== false,
    });
  }
  return { intro: typeof v.intro === "string" ? v.intro : "", items };
}

/**
 * Nội dung bình luận chứa bộ câu hỏi (Markdown) — để đọc được ở mọi nơi (API, thông báo, màn hình không có form) và để
 * @nhắc người (`mentions` = tên đầy đủ). Trên trang task, form bấm chọn hiện thay cho nội dung này.
 */
export function questionsToMarkdown(payload: QuestionPayload, mentions: string[], heading: string): string {
  const lines = [heading];
  const who = mentions.map((n) => `@${n}`).join(" ");
  lines.push([who, payload.intro].filter(Boolean).join(" "));
  for (const q of payload.items) {
    lines.push(`**${q.id}. ${q.title}**`);
    if (q.context) lines.push(`Hiện trạng: ${q.context}`);
    for (const o of q.options) lines.push(`- ${o.key}. ${o.label}${o.key === q.recommended ? " *(đề xuất)*" : ""}`);
  }
  lines.push("Bấm chọn đáp án ngay trên task (hoặc trả lời dưới bình luận này, vd \"Q1 A, Q2 B\").");
  return lines.join("\n\n");
}

/** Câu trả lời người gửi từ form → chuẩn hoá + kiểm: mỗi câu đúng 1 phương án có thật, hoặc "Khác" có chữ (nếu câu cho phép). */
export function parseAnswers(payload: QuestionPayload, raw: unknown): QuestionAnswers {
  if (!raw || typeof raw !== "object") throw new Error("Chưa chọn đáp án");
  const input = raw as Record<string, { option?: unknown; other?: unknown } | undefined>;
  const out: QuestionAnswers = {};
  for (const q of payload.items) {
    const a = input[q.id];
    const option = typeof a?.option === "string" && q.options.some((o) => o.key === a.option) ? a.option : null;
    const otherRaw = typeof a?.other === "string" ? a.other.trim() : "";
    if (otherRaw.length > QUESTION_LIMITS.other) throw new Error(`${q.id}: ý khác tối đa ${QUESTION_LIMITS.other} ký tự`);
    const other = q.allowOther && otherRaw ? otherRaw : null;
    if (!option && !other) throw new Error(`${q.id}: chưa chọn đáp án`);
    out[q.id] = { option: other ? null : option, other };
  }
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 1 dòng chữ cho câu trả lời 1 câu: "A. Màn hình mới" hoặc "Khác: …". */
export function answerLabel(q: QuestionItem, a: QuestionAnswers[string] | undefined): string {
  if (!a) return "(chưa trả lời)";
  if (a.other) return `Khác: ${a.other}`;
  const opt = q.options.find((o) => o.key === a.option);
  return opt ? `${opt.key}. ${opt.label}` : "(chưa trả lời)";
}

/** Bình luận HTML (escape hết) của người trả lời — AI đọc như mọi câu trả lời khác. */
export function answersToHtml(payload: QuestionPayload, answers: QuestionAnswers, heading: string): string {
  const rows = payload.items
    .map((q) => `<li><p><strong>${escapeHtml(q.id)}</strong> ${escapeHtml(q.title)} → <strong>${escapeHtml(answerLabel(q, answers[q.id]))}</strong></p></li>`)
    .join("");
  return `<p><strong>${escapeHtml(heading)}</strong></p><ul>${rows}</ul>`;
}
