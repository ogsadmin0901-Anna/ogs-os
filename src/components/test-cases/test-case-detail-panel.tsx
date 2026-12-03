"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateTestCase, attachFileToTestCase, createTestRound } from "@/actions/test-cases";
import { CustomSelect } from "@/components/custom-select";
import { personOption, EmptyOptionAvatar } from "@/components/ui/person-option";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { TC_STATUS_BADGE, RESULT_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { CommentsSection } from "@/components/comments-section";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { actionErrorMessage } from "@/lib/action-error";
import { UPLOAD_FAILED_MESSAGE, uploadEntityFile } from "@/lib/upload-client";
import { isSubmitEnter } from "@/lib/submit-enter";
import { withCurrentPerson } from "@/lib/system-users";

interface TestRound { id: string; roundNumber: number; result: string; notes: string | null; testedAt: Date }
interface TestCase {
  id: string; tcNumber: number; title: string; description: string | null; status: string; fileUrl: string | null;
  product: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  rounds: TestRound[];
}

interface Props {
  testCase: TestCase;
  users: { id: string; name: string; avatarUrl?: string | null }[];
  products: { id: string; name: string }[];
}

export function TestCaseDetailPanel({ testCase, users, products }: Props) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [assigneeId, setAssigneeId] = useState(testCase.assignee?.id ?? "");
  const [productId, setProductId] = useState(testCase.product?.id ?? "");

  // Upload file (R2 qua /api/upload-testcase → gắn vào test case)
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // Ghi nhận lần test (TestRound)
  const [roundResult, setRoundResult] = useState<"PASS" | "FAIL">("PASS");
  const [roundNotes, setRoundNotes] = useState("");
  const [savingRound, setSavingRound] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await updateTestCase(testCase.id, { assigneeId: assigneeId || null, productId: productId || null });
      toast.success("Saved"); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
    finally { setSaving(false); }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const { fileUrl, key } = await uploadEntityFile("testCase", testCase.id, file);
      await attachFileToTestCase(testCase.id, key, fileUrl);
      toast.success("Đã tải file lên");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, UPLOAD_FAILED_MESSAGE));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleAddRound() {
    if (savingRound) return;
    setSavingRound(true);
    try {
      await createTestRound({ testCaseId: testCase.id, result: roundResult, notes: roundNotes.trim() || undefined });
      toast.success("Đã ghi nhận lần test");
      setRoundNotes("");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không ghi nhận được"));
    } finally {
      setSavingRound(false);
    }
  }

  return (
    <div className="space-y-1 bg-white p-4">
      {/* === Hero (flat — no card, no accent strip, no shadow) === */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-slate-400"><path d="M5 8l2 2 4-4" /><rect x="2" y="2" width="12" height="12" rx="2" /></svg>
            <Link href={`/test-cases/${testCase.id}`} className="font-mono text-[11px] font-bold tracking-tight text-violet-600 hover:text-violet-700">TC-{testCase.tcNumber}</Link>
          </span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border border-transparent px-2 py-0.5 text-[11px] font-semibold ${TC_STATUS_BADGE[testCase.status] ?? "bg-slate-100 text-slate-600"}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
            {testCase.status}
          </span>
          {testCase.fileUrl ? (
            <a href={/^https?:\/\//i.test(testCase.fileUrl) ? testCase.fileUrl : "#"} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700 hover:bg-green-100">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M9 1H4a1 1 0 00-1 1v12a1 1 0 001 1h8a1 1 0 001-1V5L9 1z" /><path d="M9 1v4h4" /></svg>
              View File
            </a>
          ) : (
            <span className="inline-flex rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-400">No file</span>
          )}
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M6 10l6-6 6 6" /><path d="M4 20h16" /></svg>
            {uploading ? "Đang tải…" : testCase.fileUrl ? "Đổi file" : "Tải file"}
          </button>
          <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileChange} />
          <a href={`/test-cases/${testCase.id}`} target="_blank" rel="noopener noreferrer" title="Mở trang chi tiết"
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700">
            Mở trang
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
          </a>
        </div>
        <h1 className="text-[20px] font-bold leading-tight tracking-[-0.01em] text-slate-900">{testCase.title}</h1>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
          {testCase.product && (
            <span className="inline-flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /></svg>
              <span className="font-medium text-slate-600">{testCase.product.name}</span>
            </span>
          )}
          {testCase.assignee && (
            <UserCardTrigger userId={testCase.assignee.id} name={testCase.assignee.name} className="gap-1.5">
              <UserAvatar name={testCase.assignee.name} avatarUrl={testCase.assignee.avatarUrl} className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" />
              <span className="font-medium text-slate-600 hover:underline">{testCase.assignee.name}</span>
            </UserCardTrigger>
          )}
        </div>
      </div>

      {/* === Details === */}
      <Section title="Details" accent="blue">
        <div className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium text-slate-400">Product</Label>
            <CustomSelect value={productId} onChange={setProductId} placeholder="None" options={[{ value: "", label: "None" }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium text-slate-400">Assignee</Label>
            <CustomSelect value={assigneeId} onChange={setAssigneeId} placeholder="Unassigned" options={[{ value: "", label: "Unassigned", leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(users, testCase.assignee).map((u) => personOption(u))]} />
          </div>
        </div>
      </Section>

      {/* === Description === */}
      {testCase.description && (
        <Section title="Description" accent="cyan">
          <p className="whitespace-pre-wrap text-[13px] text-slate-700">{testCase.description}</p>
        </Section>
      )}

      {/* === Test Rounds === */}
      <Section title={`Test Rounds (${testCase.rounds.length})`} accent="emerald">
        {/* Ghi nhận lần test mới */}
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2">
          <div className="inline-flex overflow-hidden rounded-md border border-slate-200">
            <button type="button" onClick={() => setRoundResult("PASS")}
              className={`px-2.5 py-1 text-[11px] font-semibold transition-colors ${roundResult === "PASS" ? "bg-emerald-500 text-white" : "bg-white text-slate-500 hover:bg-slate-50"}`}>PASS</button>
            <button type="button" onClick={() => setRoundResult("FAIL")}
              className={`px-2.5 py-1 text-[11px] font-semibold transition-colors ${roundResult === "FAIL" ? "bg-red-500 text-white" : "bg-white text-slate-500 hover:bg-slate-50"}`}>FAIL</button>
          </div>
          <input value={roundNotes} onChange={(e) => setRoundNotes(e.target.value)}
            onKeyDown={(e) => { if (isSubmitEnter(e)) handleAddRound(); }}
            placeholder="Ghi chú lần test (tuỳ chọn)…"
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-[12px] outline-none focus:border-emerald-400" />
          <button type="button" onClick={handleAddRound} disabled={savingRound}
            className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
            {savingRound ? "..." : "Ghi nhận"}
          </button>
        </div>
        {testCase.rounds.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-slate-300"><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11" /></svg>
            <p className="text-[13px] text-slate-400">No test rounds yet</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {testCase.rounds.map((round) => (
              <div key={round.id} className="flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 transition-colors duration-150 hover:bg-slate-50/70">
                <span className="font-mono text-[11px] text-slate-400">R{round.roundNumber}</span>
                <span className={`inline-flex rounded-full border border-transparent px-1.5 py-0.5 text-[10px] font-semibold ${RESULT_BADGE[round.result] ?? ""}`}>{round.result}</span>
                {round.notes && <span className="flex-1 truncate text-[11px] text-slate-500">{round.notes}</span>}
                <span className="ml-auto text-[10px] text-slate-400">{formatDate(round.testedAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* === Activity === */}
      <Section title="Activity" accent="indigo">
        <CommentsSection testCaseId={testCase.id} />
      </Section>

      {/* === Meta footer === */}
      <Section>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 transition-colors duration-150 hover:bg-slate-50/70">
            <span className="text-[12px] font-medium text-slate-400">Created by</span>
            <UserCardTrigger userId={testCase.createdBy.id} name={testCase.createdBy.name} className="text-[13px] font-medium text-slate-700 hover:underline">
              {testCase.createdBy.name}
            </UserCardTrigger>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 transition-colors duration-150 hover:bg-slate-50/70">
            <span className="text-[12px] font-medium text-slate-400">Status</span>
            <span className="text-[13px] font-medium text-slate-700">{testCase.status}</span>
            <span className="text-[11px] text-slate-400">(auto)</span>
          </div>
        </div>
      </Section>

      {/* Save — flat footer row with top divider */}
      <div className="mt-3 flex items-center justify-end border-t border-slate-200/70 pt-3">
        <Button onClick={handleSave} disabled={saving} className="h-8 bg-blue-600 px-4 text-[12px] font-medium shadow-sm transition-colors duration-150 hover:bg-blue-700">
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </div>
  );
}
