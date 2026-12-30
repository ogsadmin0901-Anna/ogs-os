import type { Ymd } from "@/lib/calendar-time";
import { blockCounts, type BlockEntry as GroupBlockEntry, type WorkBlock } from "@/lib/my-work-group-model";
import { compareMobileEntries } from "@/lib/my-work-mobile-model";
import type { PlanStatus } from "@/lib/my-work-plan-model";
import { CLIENT_KEY, GENERAL_WORKSPACE_KEY, customerIdOfKey, spaceKeyOf, type SpaceEntry } from "@/lib/my-work-space-model";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isClosedStatus } from "@/lib/work-item-status";

// OGS-307 — "Việc của tôi" > Tất cả: 4 khối FIN · Client · People · OS. THUẦN (test: my-work-blocks-model.test.ts). Dùng chung cho
// điện thoại (chip "Tất cả") và máy tính (chế độ Ngày + ô lọc "Tất cả"). Luật:
//  - Xếp việc vào khối theo luật Không gian OGS-243 (spaceKeyOf): Client = mọi việc có Không gian Khách hàng (kể cả chưa gắn khách và
//    việc Tài chính gắn khách) · FIN = Tài chính không gắn khách · People = Nhân sự (cả việc OS ở space People) · OS = phần còn lại (OS,
//    OS cũ ở space dự án khác, chưa có Không gian). Mọi việc đều vào đúng 1 khối → tổng 4 khối = số trên "Tất cả"; không có khối thứ 5.
//  - Thứ tự khối cố định FIN → Client → People → OS (chỉ áp cho tab Tất cả). Khối không có việc: bỏ hẳn.
//  - OGS-355: thêm khối General (việc Không gian General — space GEN) sau OS; không có việc General thì vẫn chỉ 4 khối như cũ.
//  - Trong khối: quá hạn → hôm nay → hạn gần → xa → không hạn (compareMobileEntries).
//  - Gập / mở lưu trong trình duyệt (localStorage MY_WORK_BLOCKS_STORAGE_KEY): danh sách khối đang gập, đọc lại bỏ giá trị lạ.

export const MY_WORK_BLOCKS = ["fin", "client", "people", "os", "general"] as const;
export type MyWorkBlock = (typeof MY_WORK_BLOCKS)[number];

export const isMyWorkBlock = (v: unknown): v is MyWorkBlock => typeof v === "string" && (MY_WORK_BLOCKS as readonly string[]).includes(v);

/** Khối của 1 việc (luật Không gian OGS-243). */
export function blockOf(entry: SpaceEntry): MyWorkBlock {
  const key = spaceKeyOf(entry);
  if (key === CLIENT_KEY || customerIdOfKey(key) !== null) return "client";
  if (key === "finance_legal") return "fin";
  if (key === "people") return "people";
  if (key === GENERAL_WORKSPACE_KEY) return "general";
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

// ---------- Khối dạng chung để vẽ (WorkBlockList — my-work-blocks.tsx) ----------

const AREA_PREFIX = "area:";

/** Khoá của khối trong danh sách khối chung (React key + gập / mở). */
export const areaBlockKey = (block: MyWorkBlock): string => `${AREA_PREFIX}${block}`;

/** Khoá → khối (khoá của kiểu nhóm khác → null). */
export function areaBlockOfKey(key: string): MyWorkBlock | null {
  if (!key.startsWith(AREA_PREFIX)) return null;
  const block = key.slice(AREA_PREFIX.length);
  return isMyWorkBlock(block) ? block : null;
}

/**
 * 4 khối ở dạng khối chung (cùng đầu khối thu gọn được với "Nhóm theo" OGS-309): thứ tự + xếp như groupByBlock, kèm số Hoàn thành / tổng /
 * quá hạn của khối (blockCounts).
 */
export function areaWorkBlocks<E extends BlockEntry & GroupBlockEntry>(entries: readonly E[], opts: { today: Ymd; now: Date }): WorkBlock<E>[] {
  return groupByBlock(entries, opts.today).map(({ block, entries: list }) => ({
    key: areaBlockKey(block),
    kind: "area",
    area: block,
    name: null,
    viewer: false,
    customer: null,
    space: null,
    entries: list,
    ...blockCounts(list, opts.now),
  }));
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

// ---------- Thu gọn việc xong trong khối ----------
// OGS-315 — thu gọn việc xong trong mỗi khối của màn Việc của tôi (máy tính, chế độ Ngày). THUẦN (test: my-work-blocks-model.test.ts).
//  - Chỉ ở ô "Tất cả": việc mở giữ thứ tự sẵn có (luật xếp của khối) và nằm trên; việc đã đóng (Hoàn thành / Đã hủy) gom vào dòng
//    "Đã xong (N)" cuối khối, gập sẵn. Không ẩn hẳn — mở dòng đó là thấy đủ N việc.
//  - Ô khác (Chưa xong, Quá hạn, Hoàn thành, Đã hủy, Đã lưu trữ): không gom — ô Hoàn thành / Đã hủy hiện thẳng việc đã đóng.

export interface OpenDoneSplit<E> {
  open: E[];
  done: E[];
}

/** Tách việc mở / việc xong (giữ thứ tự trong mỗi phần). Ô trạng thái khác "Tất cả" → không gom (done rỗng). */
export function splitOpenDone<E extends { status: string }>(entries: readonly E[], status: PlanStatus): OpenDoneSplit<E> {
  if (status !== "all") return { open: [...entries], done: [] };
  const open: E[] = [];
  const done: E[] = [];
  for (const e of entries) (isClosedStatus(e.status) ? done : open).push(e);
  return { open, done };
}

// ---------- Khối "Thông báo mới" (cột phải) ----------
//  - Hiện tối đa NOTICE_PREVIEW_LIMIT dòng; còn nữa → nút "Xem thêm (N)" mở hết tại chỗ. Không có thông báo chưa đọc → khối gập sẵn.

export const NOTICE_PREVIEW_LIMIT = 3;

/** Dòng thông báo đang hiện + số còn ẩn. */
export function noticePreview<N>(notices: readonly N[], expanded: boolean, limit = NOTICE_PREVIEW_LIMIT): { shown: N[]; hidden: number } {
  if (expanded || notices.length <= limit) return { shown: [...notices], hidden: 0 };
  return { shown: notices.slice(0, limit), hidden: notices.length - limit };
}

/** Khối thông báo mở sẵn khi có thông báo chưa đọc (lỗi tải → mở để thấy câu báo lỗi). */
export function noticesOpenByDefault(notices: readonly unknown[] | null): boolean {
  return notices === null || notices.length > 0;
}
