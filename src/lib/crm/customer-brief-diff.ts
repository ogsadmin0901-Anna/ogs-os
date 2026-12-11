// Brief khách hàng (OGS-134) — so 1 bản cũ với bản hiện tại trên CHỮ THUẦN theo đoạn (customer-brief-html.ts htmlToParagraphs).
// THUẦN, test customer-brief-diff.test.ts. Không dùng thư viện: LCS theo đoạn, đoạn bị sửa (cặp bớt + thêm liền nhau) so tiếp theo từ.
// Hướng: `before` = bản cũ được chọn, `after` = bản hiện tại → "add" = chữ có ở bản hiện tại mà bản cũ không có (tô xanh), "del" = chữ
// bản cũ có mà bản hiện tại đã bỏ (gạch đỏ). Văn bản quá dài (bảng LCS vượt MAX_CELLS) → đoạn / từ khác nhau coi như bớt cả rồi thêm cả.

export type DiffKind = "same" | "add" | "del";

export interface DiffSegment {
  kind: DiffKind;
  text: string;
}

/** 1 đoạn trong phần so sánh: giữ nguyên / thêm cả đoạn / bớt cả đoạn / sửa (segments trộn cả 3 loại). */
export interface DiffBlock {
  kind: DiffKind | "change";
  segments: DiffSegment[];
}

export const MAX_CELLS = 2_000_000;

type Op<T> = { op: "="; a: T; b: T } | { op: "-"; a: T } | { op: "+"; b: T };

/** Dãy thao tác biến `a` thành `b` (LCS); bớt đứng trước thêm trong mỗi chỗ khác. */
export function diffSequence<T>(a: readonly T[], b: readonly T[], maxCells = MAX_CELLS): Op<T>[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const head: Op<T>[] = a.slice(0, start).map((x, i) => ({ op: "=", a: x, b: b[i] }));
  const tail: Op<T>[] = a.slice(endA).map((x, i) => ({ op: "=", a: x, b: b[endB + i] }));
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const n = midA.length;
  const m = midB.length;
  let mid: Op<T>[];
  if (n === 0 || m === 0 || (n + 1) * (m + 1) > maxCells) {
    mid = [...midA.map((x): Op<T> => ({ op: "-", a: x })), ...midB.map((x): Op<T> => ({ op: "+", b: x }))];
  } else {
    // dp[i][j] = độ dài LCS của midA[i..] và midB[j..].
    const width = m + 1;
    const dp = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i * width + j] = midA[i] === midB[j] ? dp[(i + 1) * width + j + 1] + 1 : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
      }
    }
    mid = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        mid.push({ op: "=", a: midA[i], b: midB[j] });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
        mid.push({ op: "-", a: midA[i] });
        i += 1;
      } else {
        mid.push({ op: "+", b: midB[j] });
        j += 1;
      }
    }
    while (i < n) mid.push({ op: "-", a: midA[i++] });
    while (j < m) mid.push({ op: "+", b: midB[j++] });
  }
  return [...head, ...mid, ...tail];
}

function pushSegment(out: DiffSegment[], kind: DiffKind, text: string): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === kind) last.text += text;
  else out.push({ kind, text });
}

/** So 2 đoạn theo từ (giữ khoảng trắng nguyên vẹn). */
export function diffWords(before: string, after: string, maxCells = MAX_CELLS): DiffSegment[] {
  const tokens = (s: string) => s.split(/(\s+)/).filter(Boolean);
  const out: DiffSegment[] = [];
  for (const op of diffSequence(tokens(before), tokens(after), maxCells)) {
    if (op.op === "=") pushSegment(out, "same", op.a);
    else if (op.op === "-") pushSegment(out, "del", op.a);
    else pushSegment(out, "add", op.b);
  }
  return out;
}

/** So 2 bản (mảng đoạn chữ thuần): bớt / thêm liền nhau ghép từng cặp thành đoạn "sửa" (so theo từ), phần thừa là bớt / thêm cả đoạn. */
export function diffParagraphs(before: readonly string[], after: readonly string[], maxCells = MAX_CELLS): DiffBlock[] {
  const ops = diffSequence(before, after, maxCells);
  const blocks: DiffBlock[] = [];
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];
    if (op.op === "=") {
      blocks.push({ kind: "same", segments: [{ kind: "same", text: op.a }] });
      i += 1;
      continue;
    }
    const dels: string[] = [];
    const adds: string[] = [];
    while (i < ops.length && ops[i].op !== "=") {
      const cur = ops[i];
      if (cur.op === "-") dels.push(cur.a);
      else if (cur.op === "+") adds.push(cur.b);
      i += 1;
    }
    const pairs = Math.min(dels.length, adds.length);
    for (let k = 0; k < pairs; k += 1) blocks.push({ kind: "change", segments: diffWords(dels[k], adds[k], maxCells) });
    for (const d of dels.slice(pairs)) blocks.push({ kind: "del", segments: [{ kind: "del", text: d }] });
    for (const a of adds.slice(pairs)) blocks.push({ kind: "add", segments: [{ kind: "add", text: a }] });
  }
  return blocks;
}

/** Không có đoạn nào khác nhau. */
export function isSameDiff(blocks: readonly DiffBlock[]): boolean {
  return blocks.every((b) => b.kind === "same");
}
