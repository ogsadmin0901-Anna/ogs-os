import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { compareMobileEntries } from "@/lib/my-work-mobile-model";
import { CLIENT_KEY, customerIdOfKey, spaceKeyOf, type SpaceEntry } from "@/lib/my-work-space-model";

// OGS-307 — "Việc của tôi" > Tất cả: 4 khối FIN · Client · People · OS. THUẦN (test: my-work-blocks-model.test.ts). Dùng chung cho
// điện thoại (chip "Tất cả") và máy tính (chế độ Ngày + ô lọc "Tất cả"). Luật:
//  - Xếp việc vào khối theo luật Không gian OGS-243 (spaceKeyOf): Client = mọi việc có Không gian Khách hàng (kể cả chưa gắn khách và
//    việc Tài chính gắn khách) · FIN = Tài chính không gắn khách · People = Nhân sự (cả việc OS ở space People) · OS = phần còn lại (OS,
//    OS cũ ở space dự án khác, chưa có Không gian). Mọi việc đều vào đúng 1 khối → tổng 4 khối = số trên "Tất cả"; không có khối thứ 5.
//  - Thứ tự khối cố định FIN → Client → People → OS (chỉ áp cho tab Tất cả). Khối không có việc: bỏ hẳn.
//  - Trong khối: quá hạn → hôm nay → hạn gần → xa → không hạn (compareMobileEntries).
//  - Gập / mở lưu trong trình duyệt (localStorage MY_WORK_BLOCKS_STORAGE_KEY): danh sách khối đang gập, đọc lại bỏ giá trị lạ.

export const MY_WORK_BLOCKS = ["fin", "client", "people", "os"] as const;
export type MyWorkBlock = (typeof MY_WORK_BLOCKS)[number];

export const isMyWorkBlock = (v: unknown): v is MyWorkBlock => typeof v === "string" && (MY_WORK_BLOCKS as readonly string[]).includes(v);

/** Khối của 1 việc (luật Không gian OGS-243). */
export function blockOf(entry: SpaceEntry): MyWorkBlock {
  const key = spaceKeyOf(entry);
  if (key === CLIENT_KEY || customerIdOfKey(key) !== null) return "client";
  if (key === "finance_legal") return "fin";
  if (key === "people") return "people";
  return "os";
}

export interface MyWorkBlockGroup<E> {
  block: MyWorkBlock;
  entries: E[];
}

type BlockEntry = SpaceEntry & Pick<MyWorkEntry, "deadline" | "deadlineTime" | "priority" | "title">;

/** Chia việc (đã lọc sẵn) thành các khối theo thứ tự FIN → Client → People → OS, mỗi khối đã xếp theo hạn; khối trống bị bỏ. */
export function groupByBlock<E extends BlockEntry>(entries: readonly E[], today: Ymd): MyWorkBlockGroup<E>[] {
  const byBlock = new Map<MyWorkBlock, E[]>();
  for (const entry of entries) {
    const block = blockOf(entry);
    const list = byBlock.get(block);
    if (list) list.push(entry);
    else byBlock.set(block, [entry]);
  }
  return MY_WORK_BLOCKS.flatMap((block) => {
    const list = byBlock.get(block);
    if (!list || list.length === 0) return [];
    return [{ block, entries: [...list].sort((a, b) => compareMobileEntries(a, b, today)) }];
  });
}

// ---------- Gập / mở (lưu trong trình duyệt) ----------

export const MY_WORK_BLOCKS_STORAGE_KEY = "ogs.myWork.collapsedBlocks";

/** Đọc danh sách khối đang gập từ chuỗi đã lưu; chuỗi hỏng / giá trị lạ → bỏ qua. */
export function parseCollapsedBlocks(raw: string | null | undefined): MyWorkBlock[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return MY_WORK_BLOCKS.filter((b) => parsed.includes(b));
}

/** Chuỗi để lưu (theo thứ tự khối, không trùng). */
export function serializeCollapsedBlocks(blocks: readonly MyWorkBlock[]): string {
  return JSON.stringify(MY_WORK_BLOCKS.filter((b) => blocks.includes(b)));
}

/** Bấm tiêu đề khối: đang gập → mở, đang mở → gập. */
export function toggleCollapsedBlock(blocks: readonly MyWorkBlock[], block: MyWorkBlock): MyWorkBlock[] {
  const next = blocks.includes(block) ? blocks.filter((b) => b !== block) : [...blocks, block];
  return MY_WORK_BLOCKS.filter((b) => next.includes(b));
}
