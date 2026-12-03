"use client";

import { useState, lazy, Suspense } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { ViewToggle } from "@/components/view-toggle";
import { TestCaseList } from "@/components/test-cases/test-case-list";

const TestCaseBoard = lazy(() => import("@/components/test-cases/test-case-board").then((m) => ({ default: m.TestCaseBoard })));
const TestCaseSheet = lazy(() => import("@/components/test-cases/test-case-sheet").then((m) => ({ default: m.TestCaseSheet })));
// Lazy — pulls the @tiptap rich-text editor (via CommentsSection); only mounts inside the side panel after fetch.
const TestCaseDetailPanel = lazy(() => import("@/components/test-cases/test-case-detail-panel").then((m) => ({ default: m.TestCaseDetailPanel })));
import { SidePanel } from "@/components/side-panel";
import { getTestCase } from "@/actions/test-cases";
import { TC_STATUS_BADGE, RESULT_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";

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

interface User { id: string; name: string; avatarUrl?: string | null; }
interface Product { id: string; name: string; }

const VIEW_OPTIONS: { value: string; icon: "list" | "kanban" | "sheet" }[] = [
  { value: "table", icon: "list" },
  { value: "sheet", icon: "sheet" },
  { value: "board", icon: "kanban" },
];

export function TestCaseListView({ testCases, users, products }: {
  testCases: TestCase[];
  users: User[];
  products: Product[];
}) {
  const [view, setView] = useState<"table" | "sheet" | "board">("table");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [picFilter, setPicFilter] = useState("all");

  const [panelTC, setPanelTC] = useState<Awaited<ReturnType<typeof getTestCase>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);

  async function openTCPanel(tcId: string) {
    setPanelLoading(true); setPanelOpen(true);
    try { setPanelTC(await getTestCase(tcId)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }
  const [productFilter, setProductFilter] = useState("all");

  const filtered = testCases.filter((tc) => {
    if (search && !tc.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (statusFilter !== "all" && tc.status !== statusFilter) return false;
    if (productFilter !== "all" && tc.product?.id !== productFilter) return false;
    if (picFilter !== "all" && tc.assignee?.id !== picFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Filters + view toggle */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <Input
            placeholder="Search..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px] transition-colors focus:border-blue-500 focus:bg-white"
          />
        </div>
        <div className="w-[120px]">
          <CustomSelect
            value={statusFilter}
            onChange={setStatusFilter}
            placeholder="Status"
            options={[
              { value: "all", label: "All Status" },
              { value: "PENDING", label: "Pending" },
              { value: "ROLLBACK", label: "Rollback" },
              { value: "DONE", label: "Done" },
            ]}
          />
        </div>
        <div className="w-[130px]">
          <CustomSelect
            value={picFilter}
            onChange={setPicFilter}
            placeholder="PIC"
            options={[{ value: "all", label: "All PIC" }, ...users.map((u) => personOption(u))]}
          />
        </div>
        <div className="w-[140px]">
          <CustomSelect
            value={productFilter}
            onChange={setProductFilter}
            placeholder="Product"
            options={[{ value: "all", label: "All Products" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </div>
        <div className="ml-auto">
          <ViewToggle
            current={view}
            views={VIEW_OPTIONS}
            onChange={(v) => setView(v as "table" | "sheet" | "board")}
          />
        </div>
      </div>

      {view === "table" ? (
        <TestCaseList testCases={filtered} hideFilters onRowClick={openTCPanel} />
      ) : view === "sheet" ? (
        <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-slate-100" />}><TestCaseSheet testCases={filtered} users={users} products={products} /></Suspense>
      ) : (
        <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}><TestCaseBoard testCases={filtered} /></Suspense>
      )}

      {/* Side panel */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelTC(null); }} title={panelTC?.title ?? "Test Case"} width="w-[560px]">
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelTC ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <TestCaseDetailPanel testCase={panelTC as unknown as Parameters<typeof TestCaseDetailPanel>[0]["testCase"]} users={users} products={products} />
          </Suspense>
        ) : null}
      </SidePanel>
    </div>
  );
}
