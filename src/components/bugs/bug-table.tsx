"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format-date";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Pagination } from "@/components/pagination";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import {
  SEVERITY_DOT,
  SEVERITY_BADGE,
  BUG_STATUS_DOT,
  BUG_STATUS_BADGE,
  ENV_DOT,
  ENV_BADGE,
} from "@/lib/constants";

interface Bug {
  id: string;
  bugNumber: number;
  title: string;
  environment: string;
  severity: string;
  status: string;
  createdAt: Date;
  rootCause: string | null;
  solution: string | null;
  expectedSolveDate: Date | null;
  product: { id: string; name: string } | null;
  reporter: { id?: string; name: string };
  assignee: { id?: string; name: string } | null;
  _count: { comments: number };
}

export function BugTable({ bugs, onRowClick }: { bugs: Bug[]; userRole?: string; hideFilters?: boolean; onRowClick?: (bugId: string) => void }) {
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const filtered = bugs;

  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-5">

      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">ID</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Title</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Product</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Environment</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Severity</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Status</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">PIC</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Solve Date</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Root Cause</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Solution</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Reporter</TableHead>
              <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Comments</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Created</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={13} className="py-0">
                  <div className="flex flex-col items-center justify-center py-12">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mb-3 text-slate-300" strokeLinecap="round">
                      <path d="M8 2l1.88 1.88M14.12 3.88L16 2M9 7.13v-1a3.003 3.003 0 116 0v1" />
                      <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 014-4h4a4 4 0 014 4v3c0 3.3-2.7 6-6 6z" />
                      <path d="M12 20v-9M6.53 9C4.6 8.8 3 7.1 3 5M6 13H2M6 17l-4 1M17.47 9c1.93-.2 3.53-1.9 3.53-4M18 13h4M18 17l4 1" />
                    </svg>
                    <p className="text-[14px] font-medium text-slate-500">No bugs found</p>
                    <p className="mt-1 text-[12px] text-slate-400">Try adjusting your filters</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((bug) => (
                <TableRow key={bug.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80 cursor-pointer" onClick={() => onRowClick?.(bug.id)}>
                  <TableCell>
                    <span className="inline-flex rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-red-600">BUG-{bug.bugNumber}</span>
                  </TableCell>
                  <TableCell>
                    <span className="text-[13px] font-medium text-blue-600">{bug.title}</span>
                  </TableCell>
                  <TableCell>
                    <span className="text-[13px] font-medium text-slate-700">{bug.product?.name ?? "—"}</span>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ENV_BADGE[bug.environment] ?? "bg-slate-100 text-slate-600"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${ENV_DOT[bug.environment] ?? "bg-slate-400"}`} />
                      {bug.environment}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[bug.severity] ?? "bg-slate-100 text-slate-600"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_DOT[bug.severity] ?? "bg-slate-400"}`} />
                      {bug.severity}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${BUG_STATUS_BADGE[bug.status] ?? "bg-slate-100 text-slate-600"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${BUG_STATUS_DOT[bug.status] ?? "bg-slate-400"}`} />
                      {bug.status.replace("_", " ")}
                    </span>
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-600">
                    {bug.assignee ? (
                      <UserCardTrigger userId={bug.assignee.id} name={bug.assignee.name} className="hover:underline">
                        {bug.assignee.name}
                      </UserCardTrigger>
                    ) : (
                      "Unassigned"
                    )}
                  </TableCell>
                  <TableCell className="text-[12px] text-slate-500">{bug.expectedSolveDate ? new Date(bug.expectedSolveDate).toLocaleDateString("vi-VN") : <span className="text-slate-300">—</span>}</TableCell>
                  <TableCell className="text-[12px] text-slate-500 max-w-[150px] truncate" title={bug.rootCause ?? ""}>{bug.rootCause || <span className="text-slate-300">—</span>}</TableCell>
                  <TableCell className="text-[12px] text-slate-500 max-w-[150px] truncate" title={bug.solution ?? ""}>{bug.solution || <span className="text-slate-300">—</span>}</TableCell>
                  <TableCell className="text-[13px] text-slate-600">
                    <UserCardTrigger userId={bug.reporter.id} name={bug.reporter.name} className="hover:underline">
                      {bug.reporter.name}
                    </UserCardTrigger>
                  </TableCell>
                  <TableCell className="text-center">
                    {bug._count.comments > 0 ? (
                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-blue-600">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" /></svg>
                        {bug._count.comments}
                      </span>
                    ) : <span className="text-slate-300">—</span>}
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-400">
                    {formatDate(bug.createdAt)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <Pagination
        totalItems={filtered.length}
        pageSize={pageSize}
        currentPage={currentPage}
        onPageChange={setCurrentPage}
      />
    </div>
  );
}
