"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateBug } from "@/actions/bugs";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { Input } from "@/components/ui/input";
import { BUG_STATUS_BADGE, SEVERITY_BADGE, ENV_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { actionErrorMessage } from "@/lib/action-error";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface Bug {
  id: string; title: string; environment: string; severity: string; status: string; createdAt: Date;
  rootCause: string | null; solution: string | null; expectedSolveDate: Date | null;
  product: { id: string; name: string } | null;
  reporter: { id?: string; name: string };
  assignee: { id: string; name: string } | null;
  _count: { comments: number };
}
interface User { id: string; name: string; avatarUrl?: string | null }
interface Product { id: string; name: string }

export function BugSheet({ bugs, users, products, userRole }: { bugs: Bug[]; users: User[]; products: Product[]; userRole: string }) {
  const router = useRouter();
  const [editingCell, setEditingCell] = useState<string | null>(null);
  // DEV may only edit status, root cause, solution, and expected solve date
  // (mirrors updateBug server-side allowedKeys). Other cells are read-only/greyed.
  const isDev = userRole === "DEV";

  async function handleEdit(bugId: string, field: string, value: string) {
    setEditingCell(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "productId") data.productId = value || null;
      else data[field] = value;
      await updateBug(bugId, data);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  // Excel-like cell styles
  const cell = "border border-slate-200 px-2.5 py-2 text-[12px]";
  const editableCell = `${cell} bg-white cursor-pointer hover:bg-blue-50/40 transition-colors`;
  const readonlyCell = `${cell} bg-slate-50 text-slate-500`;
  const activeCell = `${cell} bg-white ring-2 ring-blue-500 ring-inset z-10 relative`;
  const headerCell = "border border-slate-300 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider";

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-300 shadow-sm">
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-slate-100">
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 40 }}>#</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 220 }}>Title</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 110 }}>Status</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 90 }}>Severity</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 100 }}>Environment</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 130 }}>Product</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 120 }}>Assignee</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 100 }}>Solve Date</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 150 }}>Root Cause</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 150 }}>Solution</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 100 }}>Reporter</th>
            <th className={`${headerCell} text-center text-slate-500`} style={{ width: 60 }}>💬</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 90 }}>Created</th>
          </tr>
        </thead>
        <tbody>
          {bugs.map((bug, i) => {
            const isEditing = (field: string) => editingCell === `${bug.id}-${field}`;
            return (
              <tr key={bug.id}>
                {/* Row number */}
                <td className={`${readonlyCell} text-center text-[11px] text-slate-400 font-mono`}>{i + 1}</td>

                {/* Title — readonly link */}
                <td className={readonlyCell}>
                  <Link href={`/bugs/${bug.id}`} className="font-medium text-blue-600 hover:underline line-clamp-1">{bug.title}</Link>
                </td>

                {/* Status */}
                <td className={isEditing("status") ? activeCell : editableCell} onClick={() => setEditingCell(`${bug.id}-status`)}>
                  {isEditing("status") ? (
                    <CustomSelect value={bug.status} onChange={(v) => handleEdit(bug.id, "status", v)}
                      options={[{ value: "NEW", label: "New" }, { value: "IN_PROGRESS", label: "In Progress" }, { value: "RESOLVED", label: "Resolved" }]} />
                  ) : (
                    <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${BUG_STATUS_BADGE[bug.status] ?? ""}`}>{bug.status.replace(/_/g, " ")}</span>
                  )}
                </td>

                {/* Severity */}
                <td className={isDev ? readonlyCell : isEditing("severity") ? activeCell : editableCell} onClick={isDev ? undefined : () => setEditingCell(`${bug.id}-severity`)}>
                  {!isDev && isEditing("severity") ? (
                    <CustomSelect value={bug.severity} onChange={(v) => handleEdit(bug.id, "severity", v)}
                      options={[{ value: "CRITICAL", label: "Critical" }, { value: "MAJOR", label: "Major" }, { value: "MINOR", label: "Minor" }]} />
                  ) : (
                    <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${SEVERITY_BADGE[bug.severity] ?? ""}`}>{bug.severity}</span>
                  )}
                </td>

                {/* Environment */}
                <td className={isDev ? readonlyCell : isEditing("env") ? activeCell : editableCell} onClick={isDev ? undefined : () => setEditingCell(`${bug.id}-env`)}>
                  {!isDev && isEditing("env") ? (
                    <CustomSelect value={bug.environment} onChange={(v) => handleEdit(bug.id, "environment", v)}
                      options={[{ value: "BETA", label: "Beta" }, { value: "PRODUCTION", label: "Production" }]} />
                  ) : (
                    <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${ENV_BADGE[bug.environment] ?? ""}`}>{bug.environment}</span>
                  )}
                </td>

                {/* Product */}
                <td className={isDev ? readonlyCell : isEditing("product") ? activeCell : editableCell} onClick={isDev ? undefined : () => setEditingCell(`${bug.id}-product`)}>
                  {!isDev && isEditing("product") ? (
                    <CustomSelect value={bug.product?.id ?? ""} onChange={(v) => handleEdit(bug.id, "productId", v)}
                      placeholder="—" options={[{ value: "", label: "—" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
                  ) : (
                    <span>{bug.product?.name ?? <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                {/* Assignee */}
                <td className={isDev ? readonlyCell : isEditing("assignee") ? activeCell : editableCell} onClick={isDev ? undefined : () => setEditingCell(`${bug.id}-assignee`)}>
                  {!isDev && isEditing("assignee") ? (
                    <CustomSelect value={bug.assignee?.id ?? ""} onChange={(v) => handleEdit(bug.id, "assigneeId", v)}
                      placeholder="—" options={[{ value: "", label: "—" }, ...users.map((u) => personOption(u))]} />
                  ) : (
                    <span>{bug.assignee?.name ?? <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                {/* Expected Solve Date */}
                <td className={isEditing("solveDate") ? activeCell : editableCell} onClick={() => setEditingCell(`${bug.id}-solveDate`)}>
                  {isEditing("solveDate") ? (
                    <Input type="date" autoFocus defaultValue={bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toISOString().split("T")[0] : ""}
                      className="h-7 text-[11px] border-0 p-0 shadow-none focus-visible:ring-0"
                      onBlur={(e) => handleEdit(bug.id, "expectedSolveDate", e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleEdit(bug.id, "expectedSolveDate", (e.target as HTMLInputElement).value); }} />
                  ) : (
                    <span className="text-[11px]">{bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toLocaleDateString("vi-VN") : <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                {/* Root Cause */}
                <td className={isEditing("rootCause") ? activeCell : editableCell} onClick={() => setEditingCell(`${bug.id}-rootCause`)}>
                  {isEditing("rootCause") ? (
                    <Input autoFocus defaultValue={bug.rootCause ?? ""} placeholder="Enter root cause..."
                      className="h-7 text-[11px] border-0 p-0 shadow-none focus-visible:ring-0"
                      onBlur={(e) => handleEdit(bug.id, "rootCause", e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleEdit(bug.id, "rootCause", (e.target as HTMLInputElement).value); }} />
                  ) : (
                    <span className="text-[11px] line-clamp-1" title={bug.rootCause ?? ""}>{bug.rootCause || <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                {/* Solution */}
                <td className={isEditing("solution") ? activeCell : editableCell} onClick={() => setEditingCell(`${bug.id}-solution`)}>
                  {isEditing("solution") ? (
                    <Input autoFocus defaultValue={bug.solution ?? ""} placeholder="Enter solution..."
                      className="h-7 text-[11px] border-0 p-0 shadow-none focus-visible:ring-0"
                      onBlur={(e) => handleEdit(bug.id, "solution", e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleEdit(bug.id, "solution", (e.target as HTMLInputElement).value); }} />
                  ) : (
                    <span className="text-[11px] line-clamp-1" title={bug.solution ?? ""}>{bug.solution || <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                {/* Reporter — readonly */}
                <td className={readonlyCell}>
                  <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="hover:underline">
                    {bug.reporter.name}
                  </UserCardTrigger>
                </td>

                {/* Comments — readonly */}
                <td className={`${readonlyCell} text-center`}>
                  {bug._count.comments > 0 ? <span className="text-[12px] font-bold text-blue-600">{bug._count.comments}</span> : <span className="text-slate-300">—</span>}
                </td>

                {/* Created — readonly */}
                <td className={`${readonlyCell} text-[11px]`}>{formatDate(bug.createdAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {bugs.length === 0 && <div className="py-12 text-center text-[13px] text-slate-400 bg-white">No bugs found</div>}
    </div>
  );
}
