// Mốc dự án (= Epic của dự án — OGS-66): trường bàn giao + khách nghiệm thu, điều kiện nút "Tạo việc cho Finance". Luật THUẦN —
// test ở milestone-model.test.ts. Ghi: src/actions/milestones.ts · Giao diện: src/components/projects/milestone-sections.tsx.

export const OUTPUT_VERSION_MAX = 100;
export const CUSTOMER_ACCEPTOR_MAX = 200;
export const COMPLETION_NOTE_MAX = 5000;
export const MILESTONE_URL_MAX = 2000;

export const FINANCE_SPACE_MISSING = "Admin chưa chọn space Finance";
export const MILESTONE_NOT_IN_PROJECT = "Epic này chưa thuộc dự án nào";
export const URL_INVALID = "Link phải bắt đầu bằng http:// hoặc https://";

/** Nhãn 3 trường nghiệm thu (chú thích nút Finance khi thiếu). */
export const ACCEPTANCE_FIELD_LABEL = {
  acceptanceDate: "Ngày khách nghiệm thu",
  customerAcceptor: "Người xác nhận phía khách",
  acceptanceDocUrl: "Link BBNT",
} as const;
type AcceptanceField = keyof typeof ACCEPTANCE_FIELD_LABEL;

export interface AcceptanceFacts {
  acceptanceDate: string | Date | null;
  customerAcceptor: string | null;
  acceptanceDocUrl: string | null;
}

/** Trường nghiệm thu còn thiếu (theo thứ tự trên form). */
export function missingAcceptanceFields(m: AcceptanceFacts): AcceptanceField[] {
  const missing: AcceptanceField[] = [];
  if (!m.acceptanceDate) missing.push("acceptanceDate");
  if (!m.customerAcceptor?.trim()) missing.push("customerAcceptor");
  if (!m.acceptanceDocUrl?.trim()) missing.push("acceptanceDocUrl");
  return missing;
}

/**
 * Lý do nút "Tạo việc cho Finance" mờ; null = bấm được. Đã có việc Finance → luôn bấm được (nút thành "Mở việc Finance").
 * Thứ tự: chưa thuộc dự án → admin chưa chọn space Finance → thiếu trường nghiệm thu.
 */
export function financeTaskBlocker(m: AcceptanceFacts & { inProject: boolean; financeSpaceId: string | null; hasFinanceTask: boolean }): string | null {
  if (m.hasFinanceTask) return null;
  if (!m.inProject) return MILESTONE_NOT_IN_PROJECT;
  if (!m.financeSpaceId) return FINANCE_SPACE_MISSING;
  const missing = missingAcceptanceFields(m);
  if (missing.length > 0) return `Còn thiếu: ${missing.map((f) => ACCEPTANCE_FIELD_LABEL[f]).join(", ")}`;
  return null;
}

/** Tiêu đề việc Finance: "Nghiệm thu <mốc> – <dự án>" (≤ 200 ký tự như tiêu đề việc). */
export function financeTaskTitle(milestone: string, project: string): string {
  const title = `Nghiệm thu ${milestone.trim()} – ${project.trim()}`;
  return title.length > 200 ? `${title.slice(0, 199)}…` : title;
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "YYYY-MM-DD" → "dd/MM/yyyy". */
export function formatYmdVn(ymd: string): string {
  const [y, m, d] = ymd.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** Mô tả việc Finance (HTML như mô tả việc): mốc + dự án (link về mốc), ngày nghiệm thu, người xác nhận, link BBNT. */
export function financeTaskDescription(m: {
  milestoneTitle: string;
  milestoneHref: string;
  projectName: string;
  acceptanceDate: string;
  customerAcceptor: string;
  acceptanceDocUrl: string;
}): string {
  return [
    `<p>Mốc: <a href="${escapeHtml(m.milestoneHref)}">${escapeHtml(m.milestoneTitle)}</a> – dự án ${escapeHtml(m.projectName)}</p>`,
    `<p>Ngày khách nghiệm thu: ${escapeHtml(formatYmdVn(m.acceptanceDate))}</p>`,
    `<p>Người xác nhận phía khách: ${escapeHtml(m.customerAcceptor)}</p>`,
    `<p>Biên bản nghiệm thu (BBNT): <a href="${escapeHtml(m.acceptanceDocUrl)}">${escapeHtml(m.acceptanceDocUrl)}</a></p>`,
  ].join("");
}

/** Link http(s) đã cắt khoảng trắng; "" / null → null; sai dạng → lỗi. */
export function normalizeMilestoneUrl(raw: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: URL_INVALID };
  const value = raw.trim();
  if (!value) return { ok: true, value: null };
  if (value.length > MILESTONE_URL_MAX) return { ok: false, error: `Link tối đa ${MILESTONE_URL_MAX} ký tự` };
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return { ok: false, error: URL_INVALID };
  } catch {
    return { ok: false, error: URL_INVALID };
  }
  return { ok: true, value };
}

/** Chữ tự do đã cắt khoảng trắng; "" / null → null; quá dài → lỗi. */
export function normalizeMilestoneText(raw: unknown, max: number, label: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, error: `${label} không hợp lệ` };
  const value = raw.trim();
  if (value.length > max) return { ok: false, error: `${label} tối đa ${max} ký tự` };
  return { ok: true, value: value || null };
}
