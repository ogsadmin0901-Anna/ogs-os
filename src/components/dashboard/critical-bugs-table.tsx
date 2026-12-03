import Link from "next/link";
import { formatDate } from "@/lib/format-date";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ENV_DOT, ENV_BADGE, BUG_STATUS_DOT } from "@/lib/constants";

interface CriticalBug {
  id: string;
  title: string;
  environment: string;
  status: string;
  createdAt: Date;
  assignee: { id: string; name: string } | null;
}

export function CriticalBugsTable({ bugs }: { bugs: CriticalBug[] }) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04),0_1px_2px_-1px_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-3">
        <CardTitle className="text-[13px] font-medium text-slate-500">
          Critical Bugs -- Unresolved
        </CardTitle>
      </CardHeader>
      <CardContent>
        {bugs.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-400">
            No critical bugs -- great job!
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-slate-100 hover:bg-transparent">
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Title</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Environment</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Status</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Assignee</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bugs.map((bug) => (
                <TableRow key={bug.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80">
                  <TableCell>
                    <Link
                      href={`/bugs/${bug.id}`}
                      className="text-[13px] font-medium text-blue-600 transition-colors hover:text-blue-800"
                    >
                      {bug.title}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ENV_BADGE[bug.environment] ?? "bg-slate-100 text-slate-600"}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${ENV_DOT[bug.environment] ?? "bg-slate-400"}`} />
                      {bug.environment}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-600">
                      <span className={`h-1.5 w-1.5 rounded-full ${BUG_STATUS_DOT[bug.status] ?? "bg-slate-400"}`} />
                      {bug.status.replace("_", " ")}
                    </span>
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-600">
                    {bug.assignee ? (
                      <UserCardTrigger userId={bug.assignee.id} name={bug.assignee.name} className="rounded">
                        <span className="hover:underline">{bug.assignee.name}</span>
                      </UserCardTrigger>
                    ) : (
                      "Unassigned"
                    )}
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-400">
                    {formatDate(bug.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
