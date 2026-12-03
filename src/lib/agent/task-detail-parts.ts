import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { htmlToTextWithMedia, isHostedMedia, mediaKindFromMime, type MediaKind } from "@/lib/agent/media";

// Phần dùng chung của GET /tasks/KEY-12 cho task (tasks.ts) và subtask (subtask-read.ts): bình luận, ảnh / tệp, chủ space.

export const COMMENT_LIMIT = 100;

export const COMMENT_SELECT = {
  id: true,
  content: true,
  createdAt: true,
  author: { select: { id: true, name: true, username: true, agentTokens: { select: { id: true }, take: 1 } } },
} satisfies Prisma.CommentSelect;

/** 1 ảnh / video / tệp của task cho bot: số thứ tự (khớp dấu [Ảnh n: …] trong chữ), nằm ở đâu, tải được không (trên R2 của app). */
interface TaskMedia {
  n: number;
  kind: MediaKind;
  url: string;
  name: string | null;
  where: string;
  hosted: boolean;
}

/** Gom media của cả task (mô tả, bình luận, subtask, file đính kèm) — chung 1 dãy số để dấu trong chữ khớp danh sách. */
export function mediaCollector() {
  const counter = { n: 0 };
  const urls = new Map<string, number>();
  const list: TaskMedia[] = [];
  const base = process.env.R2_PUBLIC_URL;
  return {
    list,
    /** HTML → chữ có dấu [Ảnh n: url]; media mới gặp được ghi vào danh sách kèm nơi xuất hiện `where`. */
    text(html: string | null | undefined, where: string): string {
      if (!html) return "";
      return htmlToTextWithMedia(html, counter, urls, (m, n) => {
        list.push({ n, kind: m.kind, url: m.url, name: m.name, where, hosted: isHostedMedia(m.url, base) });
      });
    },
    attachment(a: { fileName: string; fileUrl: string; mimeType: string | null }) {
      if (urls.has(a.fileUrl)) return;
      const n = ++counter.n;
      urls.set(a.fileUrl, n);
      list.push({ n, kind: mediaKindFromMime(a.mimeType), url: a.fileUrl, name: a.fileName, where: "đính kèm", hosted: isHostedMedia(a.fileUrl, base) });
    },
  };
}

/** Chủ / quản lý (người thật, chưa khoá) của space — người có thể hỏi khi cần làm rõ. Bỏ bot (user có token): hỏi bot thì không ai trả lời. */
export async function spaceOwnersOf(spaceId: string | null | undefined): Promise<{ name: string; username: string }[]> {
  if (!spaceId) return [];
  const rows = await db.spaceMember.findMany({
    where: { spaceId, spaceRole: { key: { in: ["owner", "manager"] } }, user: { locked: false, agentTokens: { none: {} } } },
    select: { user: { select: { name: true, username: true } } },
    take: 10,
  });
  return rows.map((m) => m.user);
}
