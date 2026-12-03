// Bình luận hiện mới nhất ở trên. Báo cáo dài của bot bị tách thành nhiều bình luận (phần 2 trở đi có "_(Phần i/n)_" — bộ chạy
// arena-agent src/os/comment-split.ts) → đảo đúng nhóm đó cho đọc 1 → n liền nhau. Chỉ đảo khi đủ các phần, cùng người viết, nằm liền
// nhau (phần 1 không có dấu, ngay sau phần 2 theo thời gian). THUẦN — có test.

interface CommentLike {
  content: string;
  author: { id: string };
}

const PART_RE = /\(Phần (\d+)\/(\d+)\)/;

/** "Phần i/n" của bình luận (đọc trên HTML / chữ). null = không phải phần ≥ 2 của báo cáo tách. THUẦN. */
export function reportPart(content: string): { index: number; total: number } | null {
  const m = PART_RE.exec(content);
  if (!m) return null;
  const index = Number(m[1]);
  const total = Number(m[2]);
  return index >= 2 && index <= total && total <= 20 ? { index, total } : null;
}

/** Danh sách mới nhất ở trên → các phần của cùng 1 báo cáo hiện theo thứ tự 1 → n (vị trí khối giữ nguyên). THUẦN. */
export function orderReportParts<T extends CommentLike>(newestFirst: readonly T[]): T[] {
  const out = [...newestFirst];
  for (let i = 0; i < out.length; i++) {
    const last = reportPart(out[i]!.content);
    if (!last || last.index !== last.total) continue;
    const n = last.total;
    const run = out.slice(i, i + n);
    const ok =
      run.length === n &&
      run.every((c) => c.author.id === out[i]!.author.id) &&
      run.every((c, k) => (k === n - 1 ? reportPart(c.content) === null : reportPart(c.content)?.index === n - k && reportPart(c.content)?.total === n));
    if (!ok) continue;
    out.splice(i, n, ...run.reverse());
    i += n - 1;
  }
  return out;
}
