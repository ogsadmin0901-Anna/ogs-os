// Danh sách hội thoại kiểu Zalo ở cột trái 09 Chat (OGS-225, Anna 23/12). THUẦN — test: chat-list-model.test.ts.
// Luật:
//   - Kênh + tin nhắn riêng gộp 1 danh sách, mỗi hội thoại 1 dòng, xếp theo tin mới nhất (chưa có tin → lúc kênh đổi gần nhất).
//   - Ẩn: kênh của dự án đã xoá (dữ liệu chat giữ nguyên, vẫn mở được bằng link) và tin nhắn riêng với bot (role SYSTEM).
//     Hội thoại bị ẩn vẫn hiện khi đang mở hoặc còn tin chưa đọc — để không còn số chưa đọc "ma" ở menu mà không bấm vào được.
//   - OGS-393: người xem tự ẩn hội thoại (vuốt trái / chuột phải → Xoá) — ẩn khi mốc ẩn ≥ giờ tin gốc mới nhất; có tin mới hơn
//     mốc ẩn thì hiện lại (tin cũ vẫn còn). Cùng ngoại lệ "đang mở / còn chưa đọc" như trên. Chỉ ẩn với người đó.
//   - Tab nhỏ: Tất cả / Kênh / Cá nhân. Ô tìm lọc theo tên, không phân biệt hoa thường / dấu.
//   - Quyền xem kênh KHÔNG đổi: danh sách chỉ dựng từ kênh server đã lọc theo quyền (getChannels).

import type { AppLocale } from "@/i18n/locale";
import { formatDayMonth, formatTime, formatWeekday, vnParts } from "@/lib/locale-format";

export type ChatListTab = "all" | "channels" | "people";
export const CHAT_LIST_TABS: readonly ChatListTab[] = ["all", "channels", "people"];

/** Role của bot AI (User.role) — ẩn khỏi danh sách Chat. */
export const BOT_ROLE = "SYSTEM";

export interface ChatListChannel {
  id: string;
  name: string | null;
  type: string;
  kind?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  /** ISO / Date — mốc xếp khi kênh chưa có tin. */
  updatedAt?: string | Date | null;
  /** OGS-393 — lúc NGƯỜI XEM ẩn hội thoại (ISO / Date; trống = không ẩn). */
  hiddenAt?: string | Date | null;
  members: { user: { id: string; name: string; avatarUrl?: string | null; role?: string | null } }[];
}

export interface ChatListLastMessage {
  id: string;
  authorId: string;
  authorName: string;
  /** 1 dòng, đã bỏ định dạng. */
  preview: string;
  /** ISO. */
  createdAt: string;
}

export interface ChatListItem {
  id: string;
  kind: "channel" | "dm";
  /** Kênh: tên kênh; tin riêng: tên người kia (null = không rõ → giao diện ghi chữ chung). */
  title: string | null;
  /** Tin riêng: người kia. */
  peer: { id: string; name: string; avatarUrl: string | null } | null;
  lastMessage: ChatListLastMessage | null;
  /** Mốc xếp (ms). */
  activityAt: number;
}

/** Kênh của dự án đã bị xoá: không còn projectId nhưng là kênh dự án (kind) hoặc còn tên dự án chụp lại. */
export function isDeletedProjectChannel(ch: Pick<ChatListChannel, "type" | "kind" | "projectId" | "projectName">): boolean {
  if (ch.type === "DM" || ch.projectId) return false;
  return ch.kind === "project" || !!ch.projectName?.trim();
}

/** Người kia của tin nhắn riêng (null = tự nhắn / dữ liệu thiếu). */
export function dmPeer(ch: Pick<ChatListChannel, "members">, meId: string): ChatListChannel["members"][number]["user"] | null {
  return ch.members.find((m) => m.user.id !== meId)?.user ?? null;
}

/** Hội thoại bị ẩn theo luật (chưa xét "đang mở / còn chưa đọc"). */
export function isHiddenByRule(ch: ChatListChannel, meId: string): boolean {
  if (ch.type === "DM") return dmPeer(ch, meId)?.role === BOT_ROLE;
  return isDeletedProjectChannel(ch);
}

function toMs(value: string | Date | null | undefined): number {
  if (!value) return 0;
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * OGS-393 — người xem đã ẩn hội thoại và chưa có tin gốc nào mới hơn mốc ẩn (`lastMessageAt` = giờ tin gốc mới nhất, trống = chưa có
 * tin). Có tin mới hơn mốc ẩn → false (hội thoại hiện lại).
 */
export function isHiddenByUser(
  hiddenAt: string | Date | null | undefined,
  lastMessageAt: string | Date | null | undefined,
): boolean {
  if (!hiddenAt) return false;
  const hidden = toMs(hiddenAt);
  return hidden > 0 && hidden >= toMs(lastMessageAt);
}

/** Mốc ẩn mới hơn trong 2 mốc (bản server + bản vừa ẩn ở trình duyệt) — trống khi cả 2 trống. */
export function laterHiddenAt(a: string | Date | null | undefined, b: string | Date | null | undefined): string | Date | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return toMs(b) > toMs(a) ? b : a;
}

const byTitle = (a: ChatListItem, b: ChatListItem) => (a.title ?? "").localeCompare(b.title ?? "", "vi", { sensitivity: "base" });

/**
 * Dựng danh sách: bỏ hội thoại bị ẩn theo luật hoặc người xem tự ẩn (OGS-393) — trừ khi đang mở `activeId` hoặc còn chưa đọc —,
 * bỏ tin riêng không có người kia, xếp mới nhất
 * lên đầu (bằng nhau → theo tên).
 */
export function buildChatList(
  channels: readonly ChatListChannel[],
  lastMessages: Readonly<Record<string, ChatListLastMessage | undefined>>,
  meId: string,
  opts: { activeId?: string | null; unread?: Readonly<Record<string, number>> } = {},
): ChatListItem[] {
  const items: ChatListItem[] = [];
  for (const ch of channels) {
    const keep = ch.id === opts.activeId || (opts.unread?.[ch.id] ?? 0) > 0;
    const last = lastMessages[ch.id] ?? null;
    if (!keep && (isHiddenByRule(ch, meId) || isHiddenByUser(ch.hiddenAt, last?.createdAt))) continue;
    const activityAt = last ? toMs(last.createdAt) : toMs(ch.updatedAt);
    if (ch.type === "DM") {
      const peer = dmPeer(ch, meId);
      if (!peer) continue;
      items.push({
        id: ch.id,
        kind: "dm",
        title: peer.name?.trim() || null,
        peer: { id: peer.id, name: peer.name, avatarUrl: peer.avatarUrl ?? null },
        lastMessage: last,
        activityAt,
      });
      continue;
    }
    items.push({ id: ch.id, kind: "channel", title: ch.name?.trim() || null, peer: null, lastMessage: last, activityAt });
  }
  return items.sort((a, b) => b.activityAt - a.activityAt || byTitle(a, b));
}

/** Chữ để so khi tìm: thường, bỏ dấu tiếng Việt (gõ "thang" vẫn ra "Thắng"). */
export function searchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLocaleLowerCase("vi")
    .replace(/\s+/g, " ")
    .trim();
}

export function matchesQuery(text: string | null | undefined, query: string): boolean {
  const key = searchKey(query);
  return !key || searchKey(text ?? "").includes(key);
}

/** Lọc theo tab + ô tìm (giữ thứ tự). */
export function filterChatList(items: readonly ChatListItem[], tab: ChatListTab, query: string): ChatListItem[] {
  return items.filter((item) => {
    if (tab === "channels" && item.kind !== "channel") return false;
    if (tab === "people" && item.kind !== "dm") return false;
    return matchesQuery(item.title, query);
  });
}

export interface ChatListPerson {
  id: string;
  name: string;
  role: string;
  avatarUrl?: string | null;
  online?: boolean;
  /**
   * Họ tên ở hồ sơ Nhân sự gắn với tài khoản (OGS-232) — có thể khác tên tài khoản (vd tài khoản có sẵn "Ngọc Toàn", hồ sơ
   * "Nguyễn Ngọc Toàn": wizard Nhân sự gắn hồ sơ vào tài khoản có sẵn mà không đổi tên). Chỉ để tìm, không hiện.
   */
  profileName?: string | null;
}

/** 1 dòng getOnlineUsers → người ở cột Chat (layout server + lượt poll ở trình duyệt). */
export function toChatListPerson(r: {
  id: string;
  name: string | null;
  role: string | null;
  online: boolean;
  avatarUrl: string | null;
  profileName?: string | null;
}): ChatListPerson & { online: boolean } {
  return { id: r.id, name: r.name ?? "", role: r.role ?? "", online: r.online, avatarUrl: r.avatarUrl, profileName: r.profileName ?? null };
}

/** Người khớp ô tìm theo tên tài khoản HOẶC họ tên hồ sơ Nhân sự (không phân biệt hoa thường / dấu). */
export function personMatchesQuery(person: Pick<ChatListPerson, "name" | "profileName">, query: string): boolean {
  return matchesQuery(person.name, query) || (!!person.profileName && matchesQuery(person.profileName, query));
}

/** Chữ tìm thêm cho ô chọn người (CustomSelect keywords): họ tên hồ sơ khi khác tên tài khoản, không thì rỗng. */
export function personSearchKeywords(person: Pick<ChatListPerson, "name" | "profileName">): string | undefined {
  const profile = person.profileName?.trim();
  return profile && searchKey(profile) !== searchKey(person.name) ? profile : undefined;
}

/**
 * Người để bắt đầu tin nhắn riêng khi tìm: người thật (không bot), không phải mình, chưa có tin nhắn riêng trong danh sách, khớp ô tìm.
 * Ô tìm trống → không gợi ý ai (danh sách chỉ còn hội thoại, kiểu Zalo). Đang online trước, rồi theo tên.
 * OGS-393: tin nhắn riêng người xem đã ẩn (chưa có tin mới) coi như chưa có → người đó vẫn tìm được, bấm vào mở lại hội thoại cũ.
 */
export function peopleToStart(
  people: readonly ChatListPerson[],
  channels: readonly ChatListChannel[],
  meId: string,
  query: string,
  lastMessages: Readonly<Record<string, ChatListLastMessage | undefined>> = {},
): ChatListPerson[] {
  if (!searchKey(query)) return [];
  const withDm = new Set(
    channels
      .filter((c) => c.type === "DM" && !isHiddenByUser(c.hiddenAt, lastMessages[c.id]?.createdAt))
      .map((c) => dmPeer(c, meId)?.id)
      .filter(Boolean),
  );
  return people
    .filter((p) => p.id !== meId && p.role !== BOT_ROLE && !withDm.has(p.id) && personMatchesQuery(p, query))
    .sort((a, b) => (a.online === b.online ? a.name.localeCompare(b.name, "vi", { sensitivity: "base" }) : a.online ? -1 : 1));
}

/**
 * Người chọn được ở hộp "Tin nhắn mới": người thật, không phải mình, theo tên. Luật (OGS-232): chỉ bỏ bot (role SYSTEM) — mọi vai
 * khác (kể cả vai cũ, chưa có vai V6.3), chưa đăng nhập lần nào, Chờ kích hoạt, không chung space đều hiện. Tài khoản khoá / admin hệ
 * thống đã bị server bỏ (getOnlineUsers).
 */
export function humanPeople<T extends { id: string; role: string; name: string }>(people: readonly T[], meId: string): T[] {
  return people.filter((p) => p.id !== meId && p.role !== BOT_ROLE).sort((a, b) => a.name.localeCompare(b.name, "vi", { sensitivity: "base" }));
}

/**
 * Giờ ở dòng hội thoại (giờ Việt Nam, như khung chat): hôm nay "14:05"; hôm qua → `yesterday`; trong 6 ngày → thứ ("T2" / "Mon");
 * cùng năm → "09/12" / "Dec 9"; khác năm → "09/12/25" / "Dec 9, 25".
 */
export function formatListTime(iso: string, now: Date, locale: AppLocale, yesterday: string): string {
  const at = vnParts(iso);
  const today = vnParts(now);
  if (!at || !today) return "";
  const dayIndex = (p: { year: number; month: number; day: number }) => Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
  const diff = dayIndex(today) - dayIndex(at);
  if (diff <= 0) return formatTime(iso);
  if (diff === 1) return yesterday;
  if (diff < 7) return formatWeekday(iso, locale);
  if (at.year === today.year) return formatDayMonth(iso, locale);
  const yy = String(at.year % 100).padStart(2, "0");
  return `${formatDayMonth(iso, locale)}${locale === "en" ? ", " : "/"}${yy}`;
}
