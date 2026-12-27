"use client";

import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CustomSelect } from "@/components/custom-select";
import { selectableYears } from "@/lib/company-start";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface UserQuality {
  userId: string;
  userName: string;
  critical: number;
  major: number;
  minor: number;
  production: number;
  qualityPercent: number;
  prevScore: number | null;
  diff: number;
  trend: string;
}

interface Product {
  id: string;
  name: string;
}

function getQualityColor(percent: number): string {
  if (percent >= 90) return "text-green-700 bg-green-50";
  if (percent >= 70) return "text-amber-700 bg-amber-50";
  return "text-red-700 bg-red-50";
}

function getRankEmoji(rank: number): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `#${rank}`;
}

function getReview(user: UserQuality): { text: string; color: string } {
  const { qualityPercent, critical, production, major, minor } = user;
  const totalBugs = critical + major + minor;

  if (qualityPercent === 100) {
    return { text: "Excellent — Zero bugs this month!", color: "text-green-600" };
  }
  if (qualityPercent >= 95) {
    return { text: "Outstanding — Almost perfect quality", color: "text-green-600" };
  }
  if (qualityPercent >= 90) {
    return { text: "Great — Minor issues only, keep it up", color: "text-green-600" };
  }
  if (qualityPercent >= 80) {
    if (production > 0) {
      return { text: `Good but ${production} production bug(s) — test before deploy`, color: "text-amber-600" };
    }
    return { text: "Good — Some bugs but acceptable", color: "text-amber-600" };
  }
  if (qualityPercent >= 60) {
    if (critical > 0) {
      return { text: `Warning — ${critical} critical bug(s), needs improvement`, color: "text-orange-600" };
    }
    return { text: `Below average — ${totalBugs} bugs total, needs improvement`, color: "text-orange-600" };
  }
  if (qualityPercent >= 30) {
    return { text: `Poor — ${totalBugs} bugs, ${production} production. Action required.`, color: "text-red-600" };
  }
  return { text: `Critical — Quality severely impacted. Immediate action needed.`, color: "text-red-700" };
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function QualityTable({
  scorecard,
  month,
  year,
  currentProductId,
  products = [],
  basePath = "/quality",
}: {
  scorecard: UserQuality[];
  month: number;
  year: number;
  currentProductId?: string;
  products?: Product[];
  basePath?: string;
}) {
  const router = useRouter();

  function buildUrl(m: number, y: number, productId?: string) {
    const params = new URLSearchParams({ month: String(m), year: String(y) });
    if (productId && productId !== "all") params.set("product", productId);
    return `${basePath}?${params.toString()}`;
  }

  function handleMonthChange(value: string) {
    router.push(buildUrl(parseInt(value), year, currentProductId));
  }

  function handleYearChange(value: string) {
    router.push(buildUrl(month, parseInt(value), currentProductId));
  }

  function handleProductChange(value: string) {
    router.push(buildUrl(month, year, value === "all" ? undefined : value));
  }

  const currentYear = new Date().getFullYear();
  // OGS-286: không hiện năm trước 2026.
  const years = selectableYears(Array.from({ length: 3 }, (_, i) => currentYear - i));

  // Sort by quality score descending for ranking
  const ranked = [...scorecard].sort((a, b) => b.qualityPercent - a.qualityPercent);

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-none">
        <div className="w-[150px]">
          <CustomSelect
            value={String(month)}
            onChange={handleMonthChange}
            options={MONTHS.map((name, i) => ({ value: String(i + 1), label: name }))}
          />
        </div>
        <div className="w-[100px]">
          <CustomSelect
            value={String(year)}
            onChange={handleYearChange}
            options={years.map((y) => ({ value: String(y), label: String(y) }))}
          />
        </div>
        {products.length > 0 && (
          <div className="w-[160px]">
            <CustomSelect
              value={currentProductId ?? "all"}
              onChange={handleProductChange}
              placeholder="All Products"
              options={[
                { value: "all", label: "All Products" },
                ...products.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
        )}
      </div>

      {/* Full Ranking Table */}
      <Card className="border-0 bg-white shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-[13px] font-medium text-slate-500">
            Full Ranking — {MONTHS[month - 1]} {year}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
                <TableHead className="w-[50px] text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Rank</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Name</TableHead>
                <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Critical</TableHead>
                <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Major</TableHead>
                <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Minor</TableHead>
                <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Prod</TableHead>
                <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Score</TableHead>
                <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Review</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranked.map((user, i) => {
                const review = getReview(user);
                return (
                  <TableRow key={user.userId} className="border-slate-100 hover:bg-slate-50/80">
                    <TableCell className="text-center">
                      <span className="text-[14px]">{getRankEmoji(i + 1)}</span>
                    </TableCell>
                    <TableCell className="text-[13px] font-medium text-slate-700">{user.userName}</TableCell>
                    <TableCell className="text-center">
                      <span className={`text-[13px] ${user.critical > 0 ? "font-semibold text-red-600" : "text-slate-300"}`}>{user.critical}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className={`text-[13px] ${user.major > 0 ? "font-semibold text-orange-600" : "text-slate-300"}`}>{user.major}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className={`text-[13px] ${user.minor > 0 ? "font-semibold" : "text-slate-300"}`}>{user.minor}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      <span className={`text-[13px] ${user.production > 0 ? "font-semibold text-red-600" : "text-slate-300"}`}>{user.production}</span>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className={`inline-flex rounded-full px-3 py-1 text-[12px] font-bold ${getQualityColor(user.qualityPercent)}`}>
                          {user.qualityPercent}%
                        </span>
                        {user.prevScore !== null && user.diff !== 0 && (
                          <span className={`text-[10px] font-semibold ${user.diff > 0 ? "text-green-600" : "text-red-600"}`}>
                            {user.diff > 0 ? "▲" : "▼"}{Math.abs(user.diff)}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className={`text-[11px] font-medium ${review.color}`}>{review.text}</span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
