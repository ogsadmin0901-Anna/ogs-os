import { getUserCard, type UserCard } from "@/actions/user-card";

// Cache phía client cho thẻ hồ sơ: mở lại cùng người trong CACHE_TTL_MS không gọi server; 2 lần mở cùng lúc dùng chung
// 1 request. Lỗi không được cache (mở lại sẽ thử lại).

const CACHE_TTL_MS = 60_000;

interface Entry {
  at: number;
  promise: Promise<UserCard>;
  value?: UserCard;
}

const cache = new Map<string, Entry>();

function fresh(entry: Entry | undefined): entry is Entry {
  return !!entry && Date.now() - entry.at < CACHE_TTL_MS;
}

/** Thẻ đã tải xong và còn hạn (hiện ngay, không nháy loading). */
export function peekUserCard(userId: string): UserCard | null {
  const entry = cache.get(userId);
  return fresh(entry) ? (entry.value ?? null) : null;
}

export function loadUserCard(userId: string): Promise<UserCard> {
  const hit = cache.get(userId);
  if (fresh(hit)) return hit.promise;
  const entry: Entry = { at: Date.now(), promise: getUserCard(userId) };
  entry.promise.then(
    (value) => { entry.value = value; },
    () => { if (cache.get(userId) === entry) cache.delete(userId); },
  );
  cache.set(userId, entry);
  return entry.promise;
}
