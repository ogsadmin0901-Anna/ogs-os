import { notFound } from "next/navigation";
import Link from "next/link";
import { getTestCase } from "@/actions/test-cases";
import { SpreadsheetEditor } from "@/components/test-cases/spreadsheet-editor";

export default async function TestCaseExcelPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const testCase = await getTestCase(id);

  if (!testCase || !testCase.fileUrl) notFound();

  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center gap-3">
        <Link
          href={`/test-cases/${id}`}
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        >
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </Link>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{testCase.title} — Excel</h1>
          <p className="text-[12px] text-slate-400">Edit spreadsheet data</p>
        </div>
      </div>
      <SpreadsheetEditor fileId={testCase.id} fileName={testCase.title} fileUrl={testCase.fileUrl} />
    </div>
  );
}
