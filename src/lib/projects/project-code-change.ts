import { isProjectCodeInput, normalizeProjectCodeInput, type ProjectCodeErrorReason } from "@/lib/projects/project-code-model";

// Lõi đổi mã dự án (OGS-115) — viết theo đổi Mã KH (src/lib/crm/customer-code-change.ts). Chạy TRONG 1 transaction (store bọc tx):
// kiểm hết rồi mới ghi; lỗi bất kỳ → transaction huỷ, không ghi gì. Việc / nhóm việc / mục tiêu / chỉ tiêu / lịch / chat nối dự án
// theo id nên không đổi gì ở các bảng đó. Quyền Admin hệ thống kiểm ở action (src/actions/projects.ts changeProjectCode) TRƯỚC khi gọi.
// Lỗi nghiệp vụ ném ProjectCodeChangeError (lý do + tham số) — action dịch sang câu theo ngôn ngữ người dùng rồi ném ActionError.

export interface ProjectCodeRow {
  id: string;
  spaceId: string;
  name: string;
  projectCode: string | null;
}

export interface ProjectCodeStore {
  findProject(id: string): Promise<ProjectCodeRow | null>;
  /** Dự án KHÁC `exceptId` trong space đang giữ mã `code`. */
  findCodeHolder(spaceId: string, code: string, exceptId: string): Promise<{ id: string; name: string } | null>;
  updateCode(id: string, code: string): Promise<void>;
  /** Bộ đếm PRJ của space = GREATEST(bộ đếm hiện tại, số PRJ lớn nhất đang có) — gọi SAU khi cập nhật mã. */
  raiseProjectCounter(spaceId: string): Promise<void>;
  logChange(entry: ProjectCodeLogEntry): Promise<void>;
}

export interface ProjectCodeLogEntry {
  projectId: string;
  /** Mã trước khi đổi; dự án chưa có mã → "". */
  oldCode: string;
  newCode: string;
  changedById: string;
}

export interface ProjectCodeChange {
  projectId: string;
  spaceId: string;
  oldCode: string | null;
  newCode: string;
}

/** Lỗi nghiệp vụ khi đổi mã — `reason` là khoá i18n, `values` là tham số của câu (mã, tên dự án đang giữ mã). */
export class ProjectCodeChangeError extends Error {
  constructor(
    readonly reason: ProjectCodeErrorReason,
    readonly values: Record<string, string> = {},
  ) {
    super(`project-code:${reason}`);
    this.name = "ProjectCodeChangeError";
  }
}

export async function changeProjectCodeWith(
  store: ProjectCodeStore,
  input: { projectId: string; newCode: unknown; userId: string },
): Promise<ProjectCodeChange> {
  const newCode = normalizeProjectCodeInput(input.newCode);
  if (!isProjectCodeInput(newCode)) throw new ProjectCodeChangeError("format");
  const project = await store.findProject(input.projectId);
  if (!project) throw new ProjectCodeChangeError("notFound");
  if (project.projectCode === newCode) throw new ProjectCodeChangeError("same", { code: newCode });
  const holder = await store.findCodeHolder(project.spaceId, newCode, project.id);
  if (holder) throw new ProjectCodeChangeError("taken", { code: newCode, name: holder.name });

  const { id, spaceId, projectCode: oldCode } = project;
  await store.updateCode(id, newCode);
  await store.raiseProjectCounter(spaceId);
  await store.logChange({ projectId: id, oldCode: oldCode ?? "", newCode, changedById: input.userId });
  return { projectId: id, spaceId, oldCode, newCode };
}
