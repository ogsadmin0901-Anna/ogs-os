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
import { SEVERITY_DOT, BUG_STATUS_BADGE } from "@/lib/constants";

interface ProductionBug {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: Date;
  product: { id: string; name: string } | null;
  assignee: { id: string; name: string } | null;
}

export function ProductionBugsTable({ bugs }: { bugs: ProductionBug[] }) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04),0_1px_2px_-1px_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <CardTitle className="text-[13px] font-medium text-slate-500">
            Production Bugs
          </CardTitle>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-red-500 bg-red-50 px-1.5 py-0.5 rounded-full">
            KPI Penalty
          </span>
        </div>
        <p className="text-[12px] text-slate-400 mt-0.5">
          Bugs on Production environment — each costs 6 KPI points
        </p>
      </CardHeader>
      <CardContent>
        {bugs.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-slate-400">No production bugs — great job!</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Title</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Product</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Severity</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Status</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">PIC</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bugs.map((bug) => (
                <TableRow key={bug.id} className="border-slate-100 hover:bg-slate-50/80">
                  <TableCell>
                    <Link href={`/bugs/${bug.id}`} className="text-[13px] font-medium text-blue-600 hover:text-blue-800">
                      {bug.title}
                    </Link>
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-600">{bug.product?.name ?? "—"}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                      <span className={`h-1.5 w-1.5 rounded-full ${SEVERITY_DOT[bug.severity] ?? "bg-slate-400"}`} />
                      {bug.severity}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${BUG_STATUS_BADGE[bug.status] ?? "bg-slate-100 text-slate-600"}`}>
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
                  <TableCell className="text-[13px] text-slate-400">{formatDate(bug.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
