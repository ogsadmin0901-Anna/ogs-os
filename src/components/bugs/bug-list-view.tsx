"use client";

import { useState, lazy, Suspense } from "react";
import Link from "next/link";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { ViewToggle } from "@/components/view-toggle";
import { BugTable } from "@/components/bugs/bug-table";
import { SidePanel } from "@/components/side-panel";
import { getBug } from "@/actions/bugs";

const BugBoard = lazy(() => import("@/components/bugs/bug-board").then((m) => ({ default: m.BugBoard })));
const BugSheet = lazy(() => import("@/components/bugs/bug-sheet").then((m) => ({ default: m.BugSheet })));
// Lazy — pulls the @tiptap rich-text editor; only mounts inside the side panel after fetch.
const BugDetailPanel = lazy(() => import("@/components/bugs/bug-detail-panel").then((m) => ({ default: m.BugDetailPanel })));
import { BUG_STATUS_BADGE, SEVERITY_DOT, SEVERITY_BADGE, ENV_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";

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
  reporter: { name: string };
  _count: { comments: number };
  assignee: { id: string; name: string } | null;
}

interface User {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

interface Product {
  id: string;
  name: string;
}

const VIEW_OPTIONS: { value: string; icon: "list" | "kanban" | "sheet" }[] = [
  { value: "table", icon: "list" },
  { value: "sheet", icon: "sheet" },
  { value: "board", icon: "kanban" },
];

export function BugListView({
  bugs,
  userRole,
  users = [],
  products = [],
  spaceId,
}: {
  bugs: Bug[];
  userRole: string;
  users?: User[];
  products?: Product[];
  spaceId?: string;
}) {
  const [view, setView] = useState<"table" | "sheet" | "board">("table");
  const [search, setSearch] = useState("");
  const [envFilter, setEnvFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [productFilter, setProductFilter] = useState("all");

  // Side panel
  const [panelBug, setPanelBug] = useState<Awaited<ReturnType<typeof getBug>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);

  async function openBugPanel(bugId: string) {
    setPanelLoading(true);
    setPanelOpen(true);
    try {
      const detail = await getBug(bugId);
      setPanelBug(detail);
    } catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }
  const [picFilter, setPicFilter] = useState("all");

  const filtered = bugs.filter((bug) => {
    if (search && !bug.title.toLowerCase().includes(search.toLowerCase())) return false;
    if (envFilter !== "all" && bug.environment !== envFilter) return false;
    if (severityFilter !== "all" && bug.severity !== severityFilter) return false;
    if (productFilter !== "all" && bug.product?.id !== productFilter) return false;
    if (picFilter !== "all" && bug.assignee?.id !== picFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Filters + view toggle */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <Input
            placeholder="Search bugs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px] transition-colors focus:border-blue-500 focus:bg-white"
          />
        </div>
        <div className="w-[130px]">
          <CustomSelect
            value={envFilter}
            onChange={setEnvFilter}
            placeholder="Environment"
            options={[
              { value: "all", label: "All Env" },
              { value: "PRODUCTION", label: "Production" },
              { value: "BETA", label: "Beta" },
            ]}
          />
        </div>
        <div className="w-[120px]">
          <CustomSelect
            value={severityFilter}
            onChange={setSeverityFilter}
            placeholder="Severity"
            options={[
              { value: "all", label: "All Severity" },
              { value: "CRITICAL", label: "Critical" },
              { value: "MAJOR", label: "Major" },
              { value: "MINOR", label: "Minor" },
            ]}
          />
        </div>
        {products.length > 0 && (
          <div className="w-[150px]">
            <CustomSelect
              value={productFilter}
              onChange={setProductFilter}
              placeholder="All Products"
              options={[
                { value: "all", label: "All Products" },
                ...products.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </div>
        )}
        {users.length > 0 && (
          <div className="w-[140px]">
            <CustomSelect
              value={picFilter}
              onChange={setPicFilter}
              placeholder="All PIC"
              options={[
                { value: "all", label: "All PIC" },
                ...users.map((u) => personOption(u)),
              ]}
            />
          </div>
        )}
        <div className="ml-auto">
          <ViewToggle
            current={view}
            views={VIEW_OPTIONS}
            onChange={(v) => setView(v as "table" | "sheet" | "board")}
          />
        </div>
      </div>

      {view === "table" ? (
        <BugTable bugs={filtered} userRole={userRole} hideFilters onRowClick={openBugPanel} />
      ) : view === "sheet" ? (
        <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-slate-100" />}><BugSheet bugs={filtered} users={users} products={products} userRole={userRole} /></Suspense>
      ) : (
        <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-slate-100" />}><BugBoard bugs={filtered} /></Suspense>
      )}

      {/* Side panel */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelBug(null); }} title={panelBug?.title ?? "Bug Detail"} width="w-[580px]">
        {panelLoading ? (
          <div className="p-5 space-y-4">
            <div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" />
            <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : panelBug ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <BugDetailPanel bug={panelBug as unknown as Parameters<typeof BugDetailPanel>[0]["bug"]} users={users} products={products} userRole={userRole} onClose={() => { setPanelOpen(false); setPanelBug(null); }} />
          </Suspense>
        ) : null}
      </SidePanel>
    </div>
  );
}
