"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateTestCase, attachFileToTestCase } from "@/actions/test-cases";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { TC_STATUS_BADGE, RESULT_BADGE } from "@/lib/constants";
import { safeHttpUrl } from "@/lib/utils";
import { formatDate } from "@/lib/format-date";
import { actionErrorMessage } from "@/lib/action-error";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";

interface TestRound { id: string; roundNumber: number; result: string }
interface TestCase {
  id: string; title: string; status: string; updatedAt: Date;
  fileUrl: string | null;
  product: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  assignee: { id: string; name: string } | null;
  rounds: TestRound[]; _count: { rounds: number };
}
interface User { id: string; name: string; avatarUrl?: string | null }
interface Product { id: string; name: string }

export function TestCaseSheet({ testCases, users, products }: { testCases: TestCase[]; users: User[]; products: Product[] }) {
  const router = useRouter();
  const [editingCell, setEditingCell] = useState<string | null>(null);

  const [uploading, setUploading] = useState<string | null>(null);

  async function handleUpload(tcId: string, file: File) {
    if (!file.name.match(/\.(xlsx|xls|csv)$/i)) { toast.error("Please upload an Excel file"); return; }
    setUploading(tcId);
    try {
      const { fileUrl, key } = await uploadEntityFile("testCase", tcId, file);
      await attachFileToTestCase(tcId, key, fileUrl);
      toast.success("File uploaded");
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE)); }
    finally { setUploading(null); }
  }

  async function handleEdit(tcId: string, field: string, value: string) {
    setEditingCell(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "productId") data.productId = value || null;
      else data[field] = value;
      await updateTestCase(tcId, data);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  const cell = "border border-slate-200 px-2.5 py-2 text-[12px]";
  const editableCell = `${cell} bg-white cursor-pointer hover:bg-blue-50/40 transition-colors`;
  const readonlyCell = `${cell} bg-slate-50 text-slate-500`;
  const activeCell = `${cell} bg-white ring-2 ring-blue-500 ring-inset z-10 relative`;
  const headerCell = "border border-slate-300 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider";

  return (
    <div className="overflow-x-auto rounded-lg border border-slate-300 shadow-sm">
      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-slate-100">
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 40 }}>#</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 240 }}>Title</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 90 }}>Status</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 130 }}>Product</th>
            <th className={`${headerCell} text-left text-blue-600`} style={{ width: 120 }}>Assignee</th>
            <th className={`${headerCell} text-center text-slate-500`} style={{ width: 60 }}>Rounds</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 90 }}>Last Result</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 100 }}>Created By</th>
            <th className={`${headerCell} text-center text-blue-600`} style={{ width: 80 }}>File</th>
            <th className={`${headerCell} text-left text-slate-500`} style={{ width: 90 }}>Updated</th>
          </tr>
        </thead>
        <tbody>
          {testCases.map((tc, i) => {
            const lastResult = tc.rounds[0]?.result;
            const isEditing = (field: string) => editingCell === `${tc.id}-${field}`;
            return (
              <tr key={tc.id}>
                <td className={`${readonlyCell} text-center text-[11px] text-slate-400 font-mono`}>{i + 1}</td>

                <td className={readonlyCell}>
                  <Link href={`/test-cases/${tc.id}`} className="font-medium text-blue-600 hover:underline line-clamp-1">{tc.title}</Link>
                </td>

                <td className={readonlyCell}>
                  <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${TC_STATUS_BADGE[tc.status] ?? ""}`}>{tc.status}</span>
                </td>

                <td className={isEditing("product") ? activeCell : editableCell} onClick={() => setEditingCell(`${tc.id}-product`)}>
                  {isEditing("product") ? (
                    <CustomSelect value={tc.product?.id ?? ""} onChange={(v) => handleEdit(tc.id, "productId", v)}
                      placeholder="—" options={[{ value: "", label: "—" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
                  ) : (
                    <span>{tc.product?.name ?? <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                <td className={isEditing("assignee") ? activeCell : editableCell} onClick={() => setEditingCell(`${tc.id}-assignee`)}>
                  {isEditing("assignee") ? (
                    <CustomSelect value={tc.assignee?.id ?? ""} onChange={(v) => handleEdit(tc.id, "assigneeId", v)}
                      placeholder="—" options={[{ value: "", label: "—" }, ...users.map((u) => personOption(u))]} />
                  ) : (
                    <span>{tc.assignee?.name ?? <span className="text-slate-300">—</span>}</span>
                  )}
                </td>

                <td className={`${readonlyCell} text-center`}>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-200/70 px-1 text-[10px] font-bold text-slate-500">{tc._count.rounds}</span>
                </td>

                <td className={readonlyCell}>
                  {lastResult ? (
                    <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${RESULT_BADGE[lastResult] ?? ""}`}>{lastResult.replace("_", " ")}</span>
                  ) : <span className="text-slate-300">—</span>}
                </td>

                <td className={readonlyCell}>
                  <UserCardTrigger userId={tc.createdBy.id} name={tc.createdBy.name} className="hover:underline">
                    {tc.createdBy.name}
                  </UserCardTrigger>
                </td>

                {/* File — upload inline */}
                <td className={`${editableCell} text-center`}>
                  {uploading === tc.id ? (
                    <span className="text-[10px] text-blue-500 animate-pulse">Uploading...</span>
                  ) : tc.fileUrl ? (
                    <div className="flex items-center justify-center gap-1">
                      <a href={safeHttpUrl(tc.fileUrl)} target="_blank" rel="noopener noreferrer" className="text-green-600 hover:text-green-700" title="View file">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6z" /><path d="M14 2v6h6" /><path d="M9 15h6M9 11h2" /></svg>
                      </a>
                      <label className="cursor-pointer text-slate-400 hover:text-blue-500 transition-colors" title="Replace file">
                        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                        <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(tc.id, f); e.target.value = ""; }} />
                      </label>
                    </div>
                  ) : (
                    <label className="cursor-pointer inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-blue-600 transition-colors" title="Upload Excel">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" /></svg>
                      Upload
                      <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUpload(tc.id, f); e.target.value = ""; }} />
                    </label>
                  )}
                </td>

                <td className={`${readonlyCell} text-[11px]`}>{formatDate(tc.updatedAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {testCases.length === 0 && <div className="py-12 text-center text-[13px] text-slate-400 bg-white">No test cases found</div>}
    </div>
  );
}
