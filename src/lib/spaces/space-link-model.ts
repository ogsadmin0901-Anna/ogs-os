// Link /spaces/<id>/… không mở được (OGS-149) — THUẦN, test: space-link-model.test.ts.
// Không phải thành viên / space không còn → trang báo chung (không cho biết space có thật hay không). Riêng link dự án
// /spaces/<A>/projects/<P>: dự án P đã chuyển sang space khác mà người xem vào được space đó → chuyển tới trang P ở space mới.

const PROJECT_PATH = /^\/spaces\/[^/]+\/projects\/([^/?#]+)/;

/** Id dự án trên link /spaces/<id>/projects/<P>[/…]; trang khác → null. */
export function projectIdOfPath(pathname: string): string | null {
  const m = PROJECT_PATH.exec(pathname);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

export interface MovedProjectInput {
  /** Space trên link cũ. */
  linkSpaceId: string;
  projectId: string;
  /** Space hiện tại của dự án; null = dự án không còn. */
  projectSpaceId: string | null;
  /** Người xem vào được space hiện tại của dự án (thành viên hoặc Admin). */
  canOpenProjectSpace: boolean;
  /** Query của link cũ ("?tab=…") — giữ nguyên khi chuyển. */
  search?: string;
}

/**
 * Trang dự án ở space mới khi dự án đã chuyển space và người xem vào được space đó; còn lại → null (hiện trang báo chung).
 * Dự án vẫn ở space trên link → null (không chuyển vòng lại chính link đó).
 */
export function movedProjectHref(input: MovedProjectInput): string | null {
  const { linkSpaceId, projectId, projectSpaceId, canOpenProjectSpace } = input;
  if (!projectSpaceId || projectSpaceId === linkSpaceId || !canOpenProjectSpace) return null;
  const search = input.search && input.search !== "?" ? (input.search.startsWith("?") ? input.search : `?${input.search}`) : "";
  return `/spaces/${encodeURIComponent(projectSpaceId)}/projects/${encodeURIComponent(projectId)}${search}`;
}
