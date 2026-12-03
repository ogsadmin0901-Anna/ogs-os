"use client";

import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExcelUpload } from "@/components/test-cases/excel-upload";

interface TestCaseExcelPanelProps {
  testCaseId: string;
  fileUrl: string | null;
}

export function TestCaseExcelPanel({ testCaseId, fileUrl }: TestCaseExcelPanelProps) {
  return (
    <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-[13px] font-semibold text-slate-900">Excel Test Sheet</CardTitle>
          <a
            href="https://arena-qms.arena-static.com/test-cases/testcase_template.xlsx"
            download
            className="flex items-center gap-1.5 rounded-md bg-green-100 border border-green-300 px-2.5 py-1 text-[11px] font-semibold text-green-800 shadow-sm transition-colors hover:bg-green-200"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" className="shrink-0">
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            Template
          </a>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        {fileUrl ? (
          <>
            {/* File attached — prominent Open Editor button */}
            <Link
              href={`/test-cases/files/${testCaseId}`}
              className="group flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 transition-all hover:border-green-300 hover:bg-green-100/80 hover:shadow-sm"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-600 shadow-sm">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="text-white">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  <path d="M14 2v6h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  <path d="M9 15h6M9 11h2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-green-800">Open Editor</p>
                <p className="text-[11px] text-green-600/80">View & edit test sheet</p>
              </div>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 text-green-400 transition-transform group-hover:translate-x-0.5">
                <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </Link>

            <ExcelUpload testCaseId={testCaseId} replace />
          </>
        ) : (
          <ExcelUpload testCaseId={testCaseId} />
        )}
      </CardContent>
    </Card>
  );
}
