"use client";

const LABELS: Record<string, string> = {
  table: "List",
  list: "List",
  sheet: "Sheet",
  board: "Board",
  kanban: "Board",
  matrix: "Matrix",
};

interface ViewToggleProps {
  current: string;
  views: { value: string; icon: "list" | "kanban" | "sheet" | "matrix" }[];
  onChange: (view: string) => void;
}

function ViewIcon({ type }: { type: "list" | "kanban" | "sheet" | "matrix" }) {
  const cls = "w-3.5 h-3.5";
  switch (type) {
    case "list":
      return <svg className={cls} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 4h12M2 8h12M2 12h12" /></svg>;
    case "kanban":
      return <svg className={cls} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="1" width="4" height="14" rx="1" /><rect x="6" y="1" width="4" height="10" rx="1" /><rect x="11" y="1" width="4" height="7" rx="1" /></svg>;
    case "sheet":
      return <svg className={cls} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="1" width="14" height="14" rx="1.5" /><path d="M1 5.5h14M1 10.5h14M6 1v14M11 1v14" /></svg>;
    case "matrix":
      return <svg className={cls} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="1" width="14" height="14" rx="1" /><circle cx="5" cy="11" r="1" fill="currentColor" /><circle cx="11" cy="5" r="1" fill="currentColor" /><circle cx="8" cy="8" r="1" fill="currentColor" /></svg>;
  }
}

export function ViewToggle({ current, views, onChange }: ViewToggleProps) {
  return (
    <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 gap-0.5">
      {views.map((v) => (
        <button
          key={v.value}
          onClick={() => onChange(v.value)}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
            current === v.value
              ? "bg-blue-600 text-white shadow-sm"
              : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"
          }`}
        >
          <ViewIcon type={v.icon} />
          <span>{LABELS[v.value] ?? v.value}</span>
        </button>
      ))}
    </div>
  );
}
