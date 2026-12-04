// Tab + query string của Dashboard space CRM (/spaces/<id>/dashboard) — THUẦN (server lẫn client).

type RawParams = Record<string, string | string[] | undefined>;

/** Tab Dashboard: "lead" = Khai thác KH (mặc định) · "work" = Công việc (biểu đồ sprint). */
export type ReportView = "lead" | "work";

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

export function parseReportView(raw: RawParams): ReportView {
  return first(raw.view) === "work" ? "work" : "lead";
}

/** Đổi query string theo `patch` (null / "" = xoá khoá). */
export function patchQuery(query: string, patch: Record<string, string | null | undefined>): string {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(patch)) {
    if (value == null || value === "") next.delete(key);
    else next.set(key, value);
  }
  return next.toString();
}

/** searchParams của trang → query string (giữ thứ tự, bỏ giá trị rỗng). */
export function toQueryString(raw: RawParams): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    const v = first(value);
    if (v) qs.set(key, v);
  }
  return qs.toString();
}

/** Query string → object giống searchParams. */
export function queryToParams(query: string): RawParams {
  return Object.fromEntries(new URLSearchParams(query).entries());
}
