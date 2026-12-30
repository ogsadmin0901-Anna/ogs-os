// OGS-367 — cờ quay lui của Create Studio V3: mỗi form tạo 1 cờ (createStudio.client / project / task / meeting). Repo chưa có cơ chế cờ →
// đọc biến môi trường CREATE_STUDIO_<FORM> trên máy chủ. MẶC ĐỊNH BẬT; chỉ "0" / "false" / "off" / "no" (không phân biệt hoa thường) là tắt.
// Tắt cờ → mọi nút tạo của form đó về form cũ (giữ nguyên code form cũ). THUẦN — test: create-studio-flag.test.ts.

export const CREATE_STUDIO_FORMS = ["client", "project", "task", "meeting"] as const;
export type CreateStudioForm = (typeof CREATE_STUDIO_FORMS)[number];

/** Tên biến môi trường của cờ: client → CREATE_STUDIO_CLIENT. */
export const createStudioEnvName = (form: CreateStudioForm): string => `CREATE_STUDIO_${form.toUpperCase()}`;

const OFF_VALUES: ReadonlySet<string> = new Set(["0", "false", "off", "no"]);

/** Cờ của 1 form theo bộ biến môi trường `env` (máy chủ truyền process.env). Không khai → bật. */
export function isCreateStudioOn(form: CreateStudioForm, env: Readonly<Record<string, string | undefined>>): boolean {
  const raw = env[createStudioEnvName(form)];
  if (raw === undefined) return true;
  return !OFF_VALUES.has(raw.trim().toLowerCase());
}

// OGS-369 / OGS-384 — chip "General" (tên cờ cũ "Others") của form Tạo việc nằm sau cờ riêng, MẶC ĐỊNH BẬT (OGS-384 — Không gian General
// đã phát hành ở OGS-355). Quay lui: CREATE_STUDIO_TASK_OTHERS = 0 / false / off / no. Máy chủ chưa có space GEN loại Đơn giản thì chip vẫn
// không hiện.
export const TASK_OTHERS_ENV = "CREATE_STUDIO_TASK_OTHERS";

export function isTaskOthersOn(env: Readonly<Record<string, string | undefined>>): boolean {
  const raw = env[TASK_OTHERS_ENV];
  if (raw === undefined) return true;
  return !OFF_VALUES.has(raw.trim().toLowerCase());
}
