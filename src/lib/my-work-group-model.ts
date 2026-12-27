import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkScope } from "@/lib/my-work-types";
import type { MyWorkBlock } from "@/lib/my-work-blocks-model";
import { DEFAULT_GROUP_BY, isOverdueEntry, type MyWorkGroupBy } from "@/lib/my-work-plan-model";
import { compareByDueThenPriority, groupBySpace, type MyWorkSpaceRow, type PlanSpaceKey, type SpaceEntry } from "@/lib/my-work-space-model";

// OGS-309 — "Nhóm theo" của màn Việc của tôi ở phạm vi Nhóm / Toàn công ty. THUẦN (client + test my-work-group-model.test.ts). Luật:
//  - Chỉ có ở phạm vi khác "Của tôi" (Của tôi → luôn Khối, không hiện nút). Mặc định Khối.
//  - Khối (space): GỌI LẠI luật Không gian sẵn có (groupBySpace — my-work-space-model.ts; OGS-307 chỉ sửa file đó). Máy tính vẫn vẽ bằng
//    SpaceGroupCard như cũ; điện thoại dùng spaceBlocks bên dưới (chỉ xếp lại việc TRONG khối theo luật chung).
//  - PIC: mỗi người được giao (trường assignee — 1 người) 1 khối; người xem đầu tiên, rồi tên A–Z (tiếng Việt); việc chưa giao → "Chưa giao" cuối.
//  - Brand/Client: mỗi Khách hàng 1 khối, tên A–Z; việc không gắn khách → "Chưa gắn khách" cuối. Nhãn hàng hiện trên dòng việc (UI). Việc con
//    đã mang khách / nhãn của việc cha từ server (src/lib/my-work.ts). Muốn mỗi Nhãn 1 khối → chỉ sửa groupByClient.
//  - Trong khối: quá hạn trước, rồi hạn gần → xa (cùng ngày: có giờ sớm trước, rồi ưu tiên), chưa có hạn cuối.
//  - Đầu khối: Hoàn thành / tổng việc trong khối + số quá hạn — tính trên đúng danh sách đã qua kỳ + bộ lọc (người gọi lọc trước).
//  - Khối không có việc: không tạo.

export const BLOCK_NONE = "none";

/** OGS-307: + "area" = 1 trong 4 khối FIN / Client / People / OS của tab Tất cả (my-work-blocks-model.ts). */
export type WorkBlockKind = "space" | "person" | "unassigned" | "customer" | "noCustomer" | "area";

export interface WorkBlock<E> {
  /**
   * Khoá ổn định (React key + nhớ thu gọn): "space:<khoá Không gian>" · "pic:<id>" · "pic:none" · "customer:<id>" · "customer:none" ·
   * "area:<fin|client|people|os>".
   */
  key: string;
  kind: WorkBlockKind;
  /** OGS-307: khối FIN / Client / People / OS (kind area). */
  area?: MyWorkBlock;
  /** Tên người / khách (kind person / customer). Khối khác: null — UI tự ghi ("Chưa giao", "Chưa gắn khách", tên Không gian). */
  name: string | null;
  /** Khối của chính người xem (PIC). */
  viewer: boolean;
  /** Khách (kind customer — tính màu) hoặc khách của khối Không gian khách. */
  customer: { id: string; name: string; code: string | null } | null;
  /** Khối Không gian (kind space): khoá + workspace để UI lấy tên / màu như SpaceGroupCard. */
  space: { key: PlanSpaceKey; workspace: string } | null;
  entries: E[];
  /** Số việc Hoàn thành trong khối. */
  done: number;
  total: number;
  overdue: number;
}

interface Named {
  id: string;
  name: string;
}

export interface BlockEntry {
  status: WorkItemStatus;
  deadline: Ymd | null;
  deadlineTime?: string | null;
  priority: Priority;
  title: string;
  assignee: Named | null;
  customer: (Named & { code?: string | null }) | null;
}

/** "Nhóm theo" đang áp: phạm vi Của tôi → luôn Khối (không có nút). */
export function effectiveGroupBy(groupBy: MyWorkGroupBy, scope: MyWorkScope): MyWorkGroupBy {
  return scope === "mine" ? DEFAULT_GROUP_BY : groupBy;
}

/** Hiện nút "Nhóm theo" (máy tính: thêm điều kiện chế độ Ngày — màn gọi tự xét). */
export const canGroupBy = (scope: MyWorkScope): boolean => scope !== "mine";

/** Thứ tự trong khối: quá hạn trước, rồi theo hạn (chưa có hạn cuối) + ưu tiên + tên. */
export function compareInBlock(now: Date): (a: BlockEntry, b: BlockEntry) => number {
  return (a, b) => {
    const oa = isOverdueEntry(a, now);
    const ob = isOverdueEntry(b, now);
    if (oa !== ob) return oa ? -1 : 1;
    return compareByDueThenPriority(a, b);
  };
}

/** Số đầu khối: Hoàn thành / tổng · quá hạn. */
export function blockCounts(entries: readonly BlockEntry[], now: Date): { done: number; total: number; overdue: number } {
  let done = 0;
  let overdue = 0;
  for (const e of entries) {
    if (e.status === "DONE") done += 1;
    else if (isOverdueEntry(e, now)) overdue += 1;
  }
  return { done, total: entries.length, overdue };
}

const byName = (a: { name: string | null; key: string }, b: { name: string | null; key: string }) =>
  (a.name ?? "").localeCompare(b.name ?? "", "vi", { sensitivity: "base" }) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function makeBlock<E extends BlockEntry>(
  base: Omit<WorkBlock<E>, "entries" | "done" | "total" | "overdue">,
  entries: E[],
  now: Date,
): WorkBlock<E> {
  const sorted = [...entries].sort(compareInBlock(now));
  return { ...base, entries: sorted, ...blockCounts(sorted, now) };
}

/** Gom theo khoá (giữ thứ tự gặp). */
function bucket<E>(entries: readonly E[], keyOf: (e: E) => string): Map<string, E[]> {
  const map = new Map<string, E[]>();
  for (const e of entries) {
    const k = keyOf(e);
    const list = map.get(k);
    if (list) list.push(e);
    else map.set(k, [e]);
  }
  return map;
}

/** PIC: người xem đầu, rồi tên A–Z, "Chưa giao" cuối. */
export function groupByPic<E extends BlockEntry>(entries: readonly E[], opts: { viewerId: string | null | undefined; now: Date }): WorkBlock<E>[] {
  const map = bucket(entries, (e) => e.assignee?.id ?? BLOCK_NONE);
  const people: WorkBlock<E>[] = [];
  let viewer: WorkBlock<E> | null = null;
  let none: WorkBlock<E> | null = null;
  for (const [id, list] of map) {
    if (id === BLOCK_NONE) {
      none = makeBlock({ key: `pic:${BLOCK_NONE}`, kind: "unassigned", name: null, viewer: false, customer: null, space: null }, list, opts.now);
      continue;
    }
    const isViewer = !!opts.viewerId && id === opts.viewerId;
    const block = makeBlock({ key: `pic:${id}`, kind: "person", name: list[0].assignee?.name ?? "", viewer: isViewer, customer: null, space: null }, list, opts.now);
    if (isViewer) viewer = block;
    else people.push(block);
  }
  people.sort(byName);
  return [...(viewer ? [viewer] : []), ...people, ...(none ? [none] : [])];
}

/** Brand/Client: mỗi khách 1 khối, tên A–Z, "Chưa gắn khách" cuối. */
export function groupByClient<E extends BlockEntry>(entries: readonly E[], opts: { now: Date }): WorkBlock<E>[] {
  const map = bucket(entries, (e) => e.customer?.id ?? BLOCK_NONE);
  const customers: WorkBlock<E>[] = [];
  let none: WorkBlock<E> | null = null;
  for (const [id, list] of map) {
    if (id === BLOCK_NONE) {
      none = makeBlock({ key: `customer:${BLOCK_NONE}`, kind: "noCustomer", name: null, viewer: false, customer: null, space: null }, list, opts.now);
      continue;
    }
    const c = list[0].customer;
    const customer = c ? { id: c.id, name: c.name, code: c.code ?? null } : null;
    customers.push(makeBlock({ key: `customer:${id}`, kind: "customer", name: c?.name ?? "", viewer: false, customer, space: null }, list, opts.now));
  }
  customers.sort(byName);
  return [...customers, ...(none ? [none] : [])];
}

type SpaceBlockEntry = BlockEntry & SpaceEntry & { customer: (Named & { code?: string | null }) | null };

/**
 * Khối (điện thoại): chia khối đúng như groupBySpace (luật Không gian — không đổi), chỉ xếp lại việc trong khối theo compareInBlock và
 * thêm số quá hạn. Khối trống (groupBySpace giữ khi đang lọc đúng 1 Không gian) bỏ — màn trống chung lo.
 */
export function spaceBlocks<E extends SpaceBlockEntry>(
  entries: readonly E[],
  opts: { rows: readonly MyWorkSpaceRow[]; selected: PlanSpaceKey | null; now: Date },
): WorkBlock<E>[] {
  return groupBySpace(entries, opts.rows, opts.selected)
    .filter((g) => g.entries.length > 0)
    .map((g) =>
      makeBlock(
        { key: `space:${g.key}`, kind: "space", name: null, viewer: false, customer: g.customer, space: { key: g.key, workspace: g.workspace } },
        g.entries,
        opts.now,
      ),
    );
}

/** Chia khối theo kiểu PIC / Brand-Client (Khối trên máy tính do SpaceGroupCard vẽ — không qua đây). */
export function buildBlocks<E extends BlockEntry>(
  entries: readonly E[],
  groupBy: Exclude<MyWorkGroupBy, "space">,
  opts: { viewerId: string | null | undefined; now: Date },
): WorkBlock<E>[] {
  return groupBy === "pic" ? groupByPic(entries, opts) : groupByClient(entries, opts);
}
