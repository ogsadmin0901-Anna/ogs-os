// Lỗi nghiệp vụ của API Ogs OS App — tách riêng (thuần, không server-only) để model/test dùng được; api.ts re-export.

export class MobileApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    /** Lỗi theo từng trường form (vd hồ sơ) — app hiện dưới ô nhập. */
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "MobileApiError";
  }
}
