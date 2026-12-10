// Kênh công ty / kênh dự án (OGS-37). THUẦN (không db) — dùng chung server (actions/chat, actions/project-chat) + giao diện
// (danh sách kênh 09 Chat, đầu kênh, tab Chat của dự án). Test: chat-channel-model.test.ts.
// Luật (spec OGS-37 mục 6 – 9):
//   - kind: "company" (mặc định) | "project". Kênh đang gắn dự án (projectId) LUÔN là kênh dự án Riêng tư — kể cả dữ liệu cũ chưa
//     chạy file SQL (effectiveKind / isPublicCompanyChannel nhìn projectId trước).
//   - Mục đích ≤ 500 ký tự, Quy tắc lưu ≤ 200 ký tự (chỉ là ghi chú, không tự xoá tin). Bỏ trống = null.
//   - Danh sách kênh: nhóm "Công ty" trước, sau đó mỗi dự án 1 nhóm (tên dự án, xếp theo tên). Dự án đã xoá → nhóm mang tên đã
//     chụp lại (projectName). Dự án người xem không xem được (là thành viên kênh nhưng không xem được dự án Riêng tư) → không lộ tên.

export const CHANNEL_KINDS = ["company", "project"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const PURPOSE_MAX = 500;
export const RETENTION_NOTE_MAX = 200;

/** Loại kênh thật: có dự án → "project"; còn lại theo cột kind (giá trị lạ → "company"). */
export function effectiveKind(channel: { kind?: string | null; projectId?: string | null }): ChannelKind {
  if (channel.projectId) return "project";
  return channel.kind === "project" ? "project" : "company";
}

/** Kênh công khai cho cả công ty (đọc / gửi không cần là thành viên): PUBLIC và KHÔNG gắn dự án. */
export function isPublicCompanyChannel(channel: { type: string; projectId?: string | null }): boolean {
  return channel.type === "PUBLIC" && !channel.projectId;
}

/** Chữ nhập (Mục đích / Quy tắc lưu): cắt khoảng trắng hai đầu; rỗng → null. */
export function cleanNote(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text ? text : null;
}

export type ChannelNoteError = "purposeTooLong" | "retentionTooLong";

/** Lỗi của Mục đích / Quy tắc lưu (đã cắt khoảng trắng), hoặc null = hợp lệ. Khoá chữ: chatChannels.errors.<mã>. */
export function channelNoteError(purpose: string | null | undefined, retentionNote: string | null | undefined): ChannelNoteError | null {
  if ((cleanNote(purpose) ?? "").length > PURPOSE_MAX) return "purposeTooLong";
  if ((cleanNote(retentionNote) ?? "").length > RETENTION_NOTE_MAX) return "retentionTooLong";
  return null;
}

// ---------- Nhóm danh sách kênh ở 09 Chat ----------

export interface GroupableChannel {
  id: string;
  type: string;
  kind?: string | null;
  projectId?: string | null;
  /** Tên dự án chụp lại lúc xoá dự án. */
  projectName?: string | null;
  /** Dự án đang gắn — chỉ có khi người xem XEM được dự án (server bỏ đi khi không xem được). */
  project?: { id: string; name: string; spaceId: string } | null;
}

export type ChannelGroup<T> =
  | { key: "company"; kind: "company"; channels: T[] }
  | {
      key: string;
      kind: "project";
      /** null = dự án Riêng tư người xem không xem được, hoặc dự án đã xoá mà không còn tên → giao diện ghi chữ chung. */
      label: string | null;
      /** Link về dự án (dự án còn và xem được). */
      project: { id: string; spaceId: string } | null;
      /** Dự án đã bị xoá (kênh giữ nguyên). */
      deleted: boolean;
      channels: T[];
    };

const byName = (a: string, b: string) => a.localeCompare(b, "vi", { sensitivity: "base" });

/**
 * Kênh nhóm (không DM) → các nhóm: "Công ty" trước (kể cả khi trống — giữ chỗ nút tạo kênh), rồi từng dự án theo tên. Kênh trong
 * mỗi nhóm giữ thứ tự đầu vào (server xếp theo hoạt động gần nhất).
 */
export function groupChatChannels<T extends GroupableChannel>(channels: readonly T[]): ChannelGroup<T>[] {
  const company: T[] = [];
  const projects = new Map<string, Extract<ChannelGroup<T>, { kind: "project" }>>();
  for (const ch of channels) {
    if (ch.type === "DM") continue;
    if (effectiveKind(ch) === "company") {
      company.push(ch);
      continue;
    }
    // Còn dự án → nhóm theo id dự án; dự án đã xoá (projectId null) → mỗi kênh 1 nhóm theo tên đã chụp.
    const key = ch.projectId ? `p:${ch.projectId}` : `c:${ch.id}`;
    const existing = projects.get(key);
    if (existing) {
      existing.channels.push(ch);
      continue;
    }
    const visible = ch.project && ch.project.id === ch.projectId ? ch.project : null;
    projects.set(key, {
      key,
      kind: "project",
      label: visible ? visible.name : ch.projectId ? null : (ch.projectName?.trim() || null),
      project: visible ? { id: visible.id, spaceId: visible.spaceId } : null,
      deleted: !ch.projectId,
      channels: [ch],
    });
  }
  const projectGroups = [...projects.values()].sort((a, b) => {
    // Nhóm có tên trước, theo tên; nhóm không tên (riêng tư / đã xoá không rõ tên) xuống cuối.
    if (a.label && b.label) return byName(a.label, b.label);
    if (a.label) return -1;
    if (b.label) return 1;
    return a.key.localeCompare(b.key);
  });
  return [{ key: "company", kind: "company", channels: company }, ...projectGroups];
}
