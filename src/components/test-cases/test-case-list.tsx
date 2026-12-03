"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format-date";
import { Button } from "@/components/ui/button";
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
  RESULT_BADGE,
  RESULT_DOT,
  TC_STATUS_BADGE,
  TC_STATUS_DOT,
} from "@/lib/constants";

interface TestRound {
  id: string;
  roundNumber: number;
  result: string;
}

interface TestCase {
  id: string;
  tcNumber: number;
  title: string;
  status: string;
  updatedAt: Date;
  fileUrl: string | null;
  product: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  rounds: TestRound[];
  _count: { rounds: number };
}

export function TestCaseList({ testCases, hideFilters, onRowClick }: { testCases: TestCase[]; hideFilters?: boolean; onRowClick?: (id: string) => void }) {
  const router = useRouter();
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const filtered = testCases;

  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-5">
      {!hideFilters && (
        <div className="flex justify-end">
          <Button
            onClick={() => router.push("/test-cases/new")}
            className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
          >
            New Test Case
          </Button>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">ID</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Title</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Product</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Status</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Rounds</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Last Result</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">PIC</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">File</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Updated</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="py-0">
                  <div className="flex flex-col items-center justify-center py-12">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mb-3 text-slate-300" strokeLinecap="round">
                      <path d="M9 11l3 3L22 4" />
                      <path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" />
                    </svg>
                    <p className="text-[14px] font-medium text-slate-500">No test cases found</p>
                    <p className="mt-1 text-[12px] text-slate-400">Try adjusting your filters</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              paginated.map((tc) => {
                const latestRound = tc.rounds[0];
                return (
                  <TableRow key={tc.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80 cursor-pointer" onClick={() => onRowClick?.(tc.id)}>
                    <TableCell>
                      <span className="inline-flex rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-violet-600">TC-{tc.tcNumber}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-[13px] font-medium text-blue-600">{tc.title}</span>
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-600">
                      {tc.product?.name ?? "—"}
                    </TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${TC_STATUS_BADGE[tc.status] ?? "bg-slate-100 text-slate-600"}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${TC_STATUS_DOT[tc.status] ?? "bg-slate-400"}`} />
                        {tc.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-600">{tc._count.rounds}</TableCell>
                    <TableCell>
                      {latestRound ? (
                        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RESULT_BADGE[latestRound.result] ?? "bg-slate-100 text-slate-600"}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${RESULT_DOT[latestRound.result] ?? "bg-slate-400"}`} />
                          {latestRound.result.replace("_", " ")}
                        </span>
                      ) : (
                        <span className="text-[12px] text-slate-400">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-600">
                      {tc.assignee ? (
                        <UserCardTrigger userId={tc.assignee.id} name={tc.assignee.name} className="hover:underline">
                          {tc.assignee.name}
                        </UserCardTrigger>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell>
                      {tc.fileUrl ? (
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="text-emerald-500">
                          <path d="M13.5 4.5L6 12L2.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      ) : (
                        <span className="text-[13px] text-slate-300">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-400">
                      {formatDate(tc.updatedAt)}
                    </TableCell>
                  </TableRow>
                );
              })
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
