"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  assigneeKindStorageKey,
  collapsedKindsStorageKey,
  defaultAssigneeKind,
  devAgentKindOf,
  resolveAssigneeKind,
  showAssigneeKindSwitch,
  workKindOf,
  type AssigneeKind,
  type AssigneeKindPage,
  type WorkKind,
  type WorkKindContext,
} from "@/lib/work-kind/work-kind-model";

// OGS-118: lựa chọn của bộ chuyển "Người | Agent AI | Tất cả" + nhóm đang thu gọn — lưu localStorage theo người dùng + trang (+ space).
// Server / lúc hydrate dùng mặc định (không lệch HTML); localStorage bị chặn → nhớ trong tab.

const EVENT = "ogs:assignee-kind-change";
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Bị chặn → chỉ nhớ trong tab.
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

function useStored(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  );
}

function parseCollapsed(raw: string | null): ReadonlySet<WorkKind> {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    return new Set(Array.isArray(value) ? value.filter((v): v is WorkKind => v === "people" || v === "agent") : []);
  } catch {
    return new Set();
  }
}

export interface AssigneeKindState {
  kind: AssigneeKind;
  setKind: (kind: AssigneeKind) => void;
  /** Nhóm đang thu gọn ở chế độ "Tất cả". */
  collapsed: ReadonlySet<WorkKind>;
  toggleCollapsed: (kind: WorkKind) => void;
}

export function useAssigneeKind(options: {
  userId: string;
  page: AssigneeKindPage;
  spaceId?: string | null;
  fallback: AssigneeKind;
  /** Bộ chuyển có hiện không — không hiện thì luôn "Người". */
  switchVisible: boolean;
}): AssigneeKindState {
  const { userId, page, spaceId, fallback, switchVisible } = options;
  const kindKey = assigneeKindStorageKey(userId, page, spaceId);
  const collapsedKey = collapsedKindsStorageKey(userId, page, spaceId);
  const stored = useStored(kindKey);
  const storedCollapsed = useStored(collapsedKey);
  const kind = resolveAssigneeKind(stored, fallback, switchVisible);
  const collapsed = useMemo(() => parseCollapsed(storedCollapsed), [storedCollapsed]);
  const setKind = useCallback((next: AssigneeKind) => write(kindKey, next), [kindKey]);
  const toggleCollapsed = useCallback(
    (group: WorkKind) => {
      const next = new Set(parseCollapsed(read(collapsedKey)));
      if (next.has(group)) next.delete(group);
      else next.add(group);
      write(collapsedKey, JSON.stringify([...next]));
    },
    [collapsedKey],
  );
  return { kind, setKind, collapsed, toggleCollapsed };
}

export interface WorkKindView<T> extends AssigneeKindState {
  /** Có dữ liệu bộ chuyển (trang truyền WorkKindContext) — không có thì không lọc, không chia nhóm. */
  enabled: boolean;
  /** Bộ chuyển có hiện không (Admin luôn; nhân viên khi có việc agent liên quan). */
  switchVisible: boolean;
  isAdmin: boolean;
  kindOf: (item: T) => WorkKind;
}

/**
 * Bộ chuyển của 1 danh sách: phân loại việc theo người làm (`assigneeIdOf` phải ổn định — khai báo ngoài component), quyết định có
 * hiện bộ chuyển, đọc / lưu lựa chọn. `ctx` null → tắt (kind = "all", không chia nhóm).
 */
export function useWorkKind<T>(
  ctx: WorkKindContext | null | undefined,
  page: AssigneeKindPage,
  spaceId: string | null | undefined,
  items: readonly T[],
  assigneeIdOf: (item: T) => string | null | undefined,
  /**
   * OGS-315 (Việc của tôi): mã space của việc — có thì việc ở space phát triển (ctx.devSpaceKey) cũng tính là "agent" (Việc Dev/Agent).
   * Phải ổn định như `assigneeIdOf`.
   */
  spaceKeyOf?: (item: T) => string | null | undefined,
): WorkKindView<T> {
  const agentIds = useMemo(() => new Set(ctx?.agentIds ?? []), [ctx]);
  const devSpaceKey = ctx?.devSpaceKey ?? null;
  const kindOf = useCallback(
    (item: T) =>
      spaceKeyOf
        ? devAgentKindOf({ assigneeId: assigneeIdOf(item), spaceKey: spaceKeyOf(item) }, agentIds, devSpaceKey)
        : workKindOf(assigneeIdOf(item), agentIds),
    [agentIds, assigneeIdOf, spaceKeyOf, devSpaceKey],
  );
  const agentCount = useMemo(() => items.reduce((n, item) => n + (kindOf(item) === "agent" ? 1 : 0), 0), [items, kindOf]);
  const switchVisible = !!ctx && showAssigneeKindSwitch({ isAdmin: ctx.isAdmin, agentCount });
  const state = useAssigneeKind({
    userId: ctx?.userId ?? "",
    page,
    spaceId,
    fallback: ctx ? defaultAssigneeKind(ctx, page) : "people",
    switchVisible,
  });
  return { ...state, kind: ctx ? state.kind : "all", enabled: !!ctx, switchVisible, isAdmin: !!ctx?.isAdmin, kindOf };
}
