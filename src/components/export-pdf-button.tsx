"use client";

import { Button } from "@/components/ui/button";

export function ExportPdfButton() {
  return (
    <Button
      variant="outline"
      onClick={() => window.print()}
      className="h-9 border-slate-200 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="mr-1.5">
        <path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" />
      </svg>
      Export PDF
    </Button>
  );
}
