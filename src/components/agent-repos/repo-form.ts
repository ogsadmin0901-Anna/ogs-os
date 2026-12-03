import { formatEnvText, type RepoKind } from "@/lib/agent/repo-model";
import type { AgentRepoAdminItem } from "@/actions/agent-repos";

// Trạng thái hộp sửa repo (chữ thô của các ô nhập) ↔ dữ liệu gửi lên createAgentRepo / updateAgentRepo (parseRepoInput kiểm).
// Tắt "Chạy thử" thì vẫn giữ chữ đã gõ trong hộp (bật lại không mất), chỉ gửi preview = null.

export interface RepoFormState {
  key: string;
  githubRepo: string;
  name: string;
  kind: RepoKind;
  description: string;
  baseBranch: string;
  installCommands: string;
  checkCommands: string;
  /** Mỗi dòng 1 tên miền. */
  allowedDomains: string;
  previewOn: boolean;
  setup: string;
  start: string;
  healthPath: string;
  needsDb: boolean;
  needs: string[];
  /** TÊN=giá trị mỗi dòng. */
  env: string;
  loginHint: string;
  startTimeoutSec: string;
  active: boolean;
}

export const EMPTY_REPO_FORM: RepoFormState = {
  key: "",
  githubRepo: "",
  name: "",
  kind: "web",
  description: "",
  baseBranch: "develop",
  installCommands: "",
  checkCommands: "",
  allowedDomains: "",
  previewOn: false,
  setup: "",
  start: "",
  healthPath: "/",
  needsDb: false,
  needs: [],
  env: "",
  loginHint: "",
  startTimeoutSec: "180",
  active: true,
};

export function formFromRepo(repo: AgentRepoAdminItem): RepoFormState {
  const p = repo.preview;
  return {
    key: repo.key,
    githubRepo: repo.githubRepo,
    name: repo.name,
    kind: repo.kind,
    description: repo.description,
    baseBranch: repo.baseBranch,
    installCommands: repo.installCommands,
    checkCommands: repo.checkCommands,
    allowedDomains: repo.allowedDomains.join("\n"),
    previewOn: p !== null,
    setup: p?.setup.join("\n") ?? "",
    start: p?.start ?? "",
    healthPath: p?.healthPath ?? "/",
    needsDb: p?.needsDb ?? false,
    needs: p?.needs ?? [],
    env: p ? formatEnvText(p.env) : "",
    loginHint: p?.loginHint ?? "",
    startTimeoutSec: String(p?.startTimeoutSec ?? EMPTY_REPO_FORM.startTimeoutSec),
    active: repo.active,
  };
}

/** Dữ liệu gửi server (đúng các trường parseRepoInput nhận). */
export function formToInput(form: RepoFormState): Record<string, unknown> {
  const timeout = form.startTimeoutSec.trim();
  return {
    key: form.key,
    githubRepo: form.githubRepo,
    name: form.name,
    kind: form.kind,
    description: form.description,
    baseBranch: form.baseBranch,
    installCommands: form.installCommands,
    checkCommands: form.checkCommands,
    allowedDomains: form.allowedDomains,
    // Repo mobile: chạy thử trên máy ảo Android — chỉ tài khoản thử (server bỏ các trường lệnh web).
    preview: form.previewOn && form.kind === "mobile"
      ? { platform: "android", loginHint: form.loginHint }
      : form.previewOn
      ? {
          setup: form.setup,
          start: form.start,
          healthPath: form.healthPath,
          needsDb: form.needsDb,
          needs: form.needs,
          env: form.env,
          loginHint: form.loginHint,
          startTimeoutSec: timeout ? Number(timeout) : undefined,
        }
      : null,
    active: form.active,
  };
}
