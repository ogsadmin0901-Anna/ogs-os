import type { z } from "zod";
import { profileFieldErrors } from "@/lib/user-profile";

/** Lỗi form hồ sơ → thân JSON cho app: `error` = câu lỗi đầu tiên, `fields` = lỗi đầu của từng trường. */
export function profileFieldErrorBody(err: z.ZodError): { error: string; fields: Record<string, string> } {
  const fields: Record<string, string> = {};
  for (const [field, message] of Object.entries(profileFieldErrors(err))) {
    if (message) fields[field] = message;
  }
  const error = Object.values(fields)[0] ?? err.issues[0]?.message ?? "Dữ liệu không hợp lệ";
  return { error, fields };
}
