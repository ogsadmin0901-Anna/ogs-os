"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

// OGS-118: id tài khoản agent cho các ô sâu bên trong danh sách (thẻ / dòng việc) — biết việc nào là của Agent AI để gắn chip "AI"
// mà không phải truyền qua từng tầng.

const AgentIdsContext = createContext<ReadonlySet<string>>(new Set());

export function AgentIdsProvider({ ids, children }: { ids: readonly string[] | null | undefined; children: ReactNode }) {
  const value = useMemo(() => new Set(ids ?? []), [ids]);
  return <AgentIdsContext.Provider value={value}>{children}</AgentIdsContext.Provider>;
}

/** Người làm `assigneeId` có phải agent không (ngoài AgentIdsProvider → luôn false). */
export function useIsAgentAssignee(assigneeId: string | null | undefined): boolean {
  const ids = useContext(AgentIdsContext);
  return !!assigneeId && ids.has(assigneeId);
}
