// Câu lỗi trả về dạng dữ liệu từ server action (vd { ok: false, error }) theo ngôn ngữ người dùng — dịch ngay trên server bằng
// getTranslations (OGS-130), kiểu trả về giữ nguyên. Lỗi ném (ActionError) dịch ở client qua actionErrorMessage.

import { getTranslations } from "next-intl/server";
import { SERVER_ERROR_SOURCES } from "./server-error-sources";
import { createServerErrorMatcher, localizeServerText, SERVER_ERRORS_NS, type ServerErrorMatcher } from "./server-errors";
import type { Translate } from "./translate";

let matcher: ServerErrorMatcher | null = null;

/** Câu lỗi (tiếng Việt gốc) → câu theo ngôn ngữ của người đang gọi; câu không có trong bảng giữ nguyên. */
export async function localizeServerError(text: string): Promise<string>;
export async function localizeServerError(text: string | null): Promise<string | null>;
export async function localizeServerError(text: string | null | undefined): Promise<string | null | undefined>;
export async function localizeServerError(text: string | null | undefined): Promise<string | null | undefined> {
  if (!text) return text;
  matcher ??= createServerErrorMatcher(SERVER_ERROR_SOURCES);
  const t = await getTranslations(SERVER_ERRORS_NS);
  return localizeServerText(text, matcher, t as unknown as Translate);
}
