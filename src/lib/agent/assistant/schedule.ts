// Lịch bản tin sáng của bot trợ lý (scripts/tro-ly/runner.ts). THUẦN — có test.
// Owner 2026-11-05: 8:00 thứ 2–6 gửi cho anh Thắng + CEO Lê Thanh Bình (bản tin đủ như anh Thắng, gọi "anh Bình"); máy mở trễ thì
// gửi 1 lần lúc mở (cả ngày hôm đó), mỗi người 1 lần / ngày.

export const OWNER_TITLE = "anh Thắng đẹp trai";

export interface BriefRecipient {
  username: string;
  /** Cách trợ lý gọi người nhận trong bản tin. */
  title: string;
  isOwner: boolean;
}

/**
 * `raw` = QMS_BRIEF_TO, vd "thangdang, binh.lt=anh Bình" (username[=cách gọi], cách nhau dấu phẩy). Chủ (ownerUsername) luôn nhận và
 * đứng đầu, gọi OWNER_TITLE. Không ghi cách gọi → "anh/chị <username>" (không đoán giới tính). Bỏ trùng (giữ lần đầu), bỏ ô trống.
 */
export function parseBriefRecipients(raw: string | undefined, ownerUsername: string): BriefRecipient[] {
  const others = (raw ?? "")
    .split(",")
    .map((part) => {
      const [username = "", title = ""] = part.split("=").map((s) => s.trim());
      return { username, title };
    })
    .filter((r) => r.username && r.username !== ownerUsername)
    .filter((r, i, all) => all.findIndex((x) => x.username === r.username) === i)
    .map((r) => ({ username: r.username, title: r.title || `anh/chị ${r.username}`, isOwner: false }));
  return [{ username: ownerUsername, title: OWNER_TITLE, isOwner: true }, ...others];
}

export interface VnClock {
  /** "YYYY-MM-DD" giờ VN. */
  day: string;
  /** 0 = chủ nhật … 6 = thứ 7. */
  weekday: number;
  /** "HH:MM" giờ VN. */
  hhmm: string;
}

export function vnClock(now: Date = new Date()): VnClock {
  const vn = new Date(now.getTime() + 7 * 3_600_000);
  const iso = vn.toISOString();
  return { day: iso.slice(0, 10), weekday: vn.getUTCDay(), hhmm: iso.slice(11, 16) };
}

/** Thứ 2–6, từ `briefAt` ("HH:MM") trở đi, người này chưa nhận bản tin hôm nay (`lastSentDay`). Không giới hạn giờ muộn. */
export const isBriefDue = (clock: VnClock, briefAt: string, lastSentDay: string | undefined): boolean =>
  clock.weekday >= 1 && clock.weekday <= 5 && clock.hhmm >= briefAt && lastSentDay !== clock.day;

/**
 * Cách trợ lý gọi 1 người trong câu soạn sẵn (báo trục trặc / báo bận): chủ → OWNER_TITLE; người đã khai cách gọi (QMS_BRIEF_TO, người
 * nhận trong Lịch việc) → theo đó; còn lại "anh/chị <tên>" (không đoán giới tính từ tên).
 */
export function addressOf(
  username: string,
  name: string | null,
  ownerUsername: string,
  known: readonly { username: string; title: string }[],
): string {
  if (username === ownerUsername) return OWNER_TITLE;
  const title = known.find((k) => k.username === username && k.title.trim())?.title.trim();
  return title ?? `anh/chị ${name?.trim() || username}`;
}
