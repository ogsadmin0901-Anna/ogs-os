import { ActionError } from "@/lib/action-error";
// Centralized bug business rules shared across the 4 bug surfaces (board, sheet,
// work-items view, server actions). Keeping these in one place prevents the
// resolve-gate and bug-type detection from drifting between surfaces.
//
// Pure module (no "use server") so it can be imported from both server actions
// and client components.

/**
 * Canonical bug WorkItemType detection. A type counts as a "bug" when its name
 * contains "bug" (case-insensitive). This mirrors the existing DB filter
 * `{ name: { contains: "bug", mode: "insensitive" } }` so resolving the type via
 * this predicate never changes which items count as bugs.
 */
export function isBugWorkItemTypeName(name: string | null | undefined): boolean {
  return (name ?? "").toLowerCase().includes("bug");
}

/** Prisma `where` fragment for selecting bug work item types by name. */
export const BUG_TYPE_NAME_FILTER = { contains: "bug", mode: "insensitive" } as const;

/**
 * Fields a bug must have before it can be set to RESOLVED (story equivalent:
 * DONE). Single source of truth for the resolve gate.
 */
export interface ResolveGateFields {
  rootCause?: string | null;
  solution?: string | null;
  expectedSolveDate?: Date | string | null;
}

/**
 * Returns the human-readable labels of the fields still missing before a bug can
 * be resolved. Empty array = gate satisfied.
 */
export function getMissingResolveFields(fields: ResolveGateFields): string[] {
  const missing: string[] = [];
  if (!(fields.rootCause ?? "").trim()) missing.push("Root Cause");
  if (!(fields.solution ?? "").trim()) missing.push("Solution");
  if (!fields.expectedSolveDate) missing.push("Expected Solve Date");
  return missing;
}

/**
 * Throws a user-facing error if the resolve gate is not satisfied. Use in server
 * actions (updateBug, updateWorkItem) right before persisting a RESOLVED/DONE
 * transition.
 */
export function assertResolveGate(fields: ResolveGateFields): void {
  const missing = getMissingResolveFields(fields);
  if (missing.length > 0) {
    throw new ActionError(`Chưa chuyển bug sang Done / Resolved được — cần điền: ${missing.join(", ")} (mục "Xử lý bug" trong chi tiết).`);
  }
}
