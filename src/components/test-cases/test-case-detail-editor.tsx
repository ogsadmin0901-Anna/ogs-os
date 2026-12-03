"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CustomSelect } from "@/components/custom-select";
import { personOption, EmptyOptionAvatar } from "@/components/ui/person-option";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { updateTestCase, deleteTestCase, createTestRound } from "@/actions/test-cases";
import { RESULT_BADGE, RESULT_DOT } from "@/lib/constants";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { actionErrorMessage } from "@/lib/action-error";
import { withCurrentPerson } from "@/lib/system-users";

interface TestRound {
  id: string;
  roundNumber: number;
  result: string;
  notes: string | null;
  testedAt: Date;
  tester: { id: string; name: string };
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

interface TestCase {
  id: string;
  tcNumber: number;
  title: string;
  description: string | null;
  status: string;
  productId: string | null;
  product: { id: string; name: string } | null;
  assigneeId: string | null;
  assignee: { id: string; name: string } | null;
  fileUrl: string | null;
  updatedAt: Date;
  createdAt: Date;
  createdBy: { id: string; name: string };
  rounds: TestRound[];
}

interface Props {
  testCase: TestCase;
  users: User[];
  products: Product[];
}

export function TestCaseDetailEditor({ testCase, users, products }: Props) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Form state
  const [title, setTitle] = useState(testCase.title);
  const [description, setDescription] = useState(testCase.description ?? "");
  const [productId, setProductId] = useState(testCase.productId ?? "");
  const status = testCase.status;
  const [assigneeId, setAssigneeId] = useState(testCase.assigneeId ?? "");

  // Round form state
  const [roundResult, setRoundResult] = useState<"PASS" | "FAIL">("PASS");
  const [roundNotes, setRoundNotes] = useState("");
  const [submittingRound, setSubmittingRound] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await updateTestCase(testCase.id, {
        title,
        description: description || undefined,
        productId: productId || null,
        assigneeId: assigneeId || null,
      });
      toast.success("Saved");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to save"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Delete this test case? This cannot be undone.")) return;
    setDeleting(true);
    try {
      await deleteTestCase(testCase.id);
      toast.success("Deleted");
      router.push("/test-cases");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to delete"));
      setDeleting(false);
    }
  }

  async function handleAddRound(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingRound(true);
    try {
      await createTestRound({
        testCaseId: testCase.id,
        result: roundResult,
        notes: roundNotes || undefined,
      });
      toast.success(`Round ${testCase.rounds.length + 1}: ${roundResult}`);
      setRoundNotes("");
      setRoundResult("PASS");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to add round"));
    } finally {
      setSubmittingRound(false);
    }
  }

  const statusBadge = status === "DONE"
    ? "border-green-200 bg-green-50 text-green-700"
    : status === "ROLLBACK"
      ? "border-red-200 bg-red-50 text-red-700"
      : "border-amber-200 bg-amber-50 text-amber-700";
  const statusLabel = status === "DONE" ? "Done" : status === "ROLLBACK" ? "Rollback" : "Pending";

  return (
    <div className="space-y-1 bg-white p-4">
      {/* === Hero — phẳng, không card/strip === */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => router.push("/test-cases")}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200 transition-colors hover:bg-slate-100"
              title="Back to test cases"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span className="font-mono text-[11px] font-bold tracking-tight text-violet-600">TC-{testCase.tcNumber}</span>
            </button>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusBadge}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
              {statusLabel}
            </span>
            {testCase.fileUrl && (
              <a href={/^https?:\/\//i.test(testCase.fileUrl) ? testCase.fileUrl : "#"} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700 hover:bg-green-100">
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M9 1H4a1 1 0 00-1 1v12a1 1 0 001 1h8a1 1 0 001-1V5L9 1z" /><path d="M9 1v4h4" /></svg>
                File
              </a>
            )}
          </div>
        </div>
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Untitled test case"
          className="h-auto border-transparent bg-transparent px-0 py-1 text-[20px] font-bold leading-snug tracking-[-0.01em] text-slate-900 shadow-none focus-visible:ring-0 focus:border-transparent"
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500">
          {testCase.product && (
            <span className="inline-flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z" /></svg>
              <span className="font-medium text-slate-600">{testCase.product.name}</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <UserCardTrigger userId={testCase.createdBy.id} name={testCase.createdBy.name} className="font-medium text-slate-600 hover:underline">
              {testCase.createdBy.name}
            </UserCardTrigger>
            <span className="text-slate-300">·</span>
            <span>{formatDate(testCase.createdAt)}</span>
          </span>
        </div>
      </div>

      {/* === Details === */}
      <Section title="Details" accent="blue">
        <div className="space-y-5">
          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-slate-400">Title</Label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-[12px] font-medium text-slate-400">Description</Label>
            <RichTextEditor value={description} onChange={setDescription} placeholder="Describe the test case..." upload={{ kind: "testCase", entityId: testCase.id }} />
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Product</Label>
              <CustomSelect
                value={productId}
                onChange={setProductId}
                placeholder="Select product"
                options={[{ value: "", label: "No product" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Status</Label>
              <div className="flex h-10 items-center">
                <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold ${statusBadge}`}>
                  <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
                  {statusLabel}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Auto-updated by test rounds</p>
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Assignee (Dev)</Label>
              <CustomSelect
                value={assigneeId}
                onChange={setAssigneeId}
                placeholder="Unassigned"
                options={[{ value: "", label: "Unassigned", leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(users, testCase.assignee).map((u) => personOption(u))]}
              />
            </div>
          </div>
        </div>
      </Section>

      {/* === Add Round === */}
      <Section title="Add Test Round" accent="emerald">
        <>
          {!testCase.fileUrl ? (
            <div className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className="shrink-0 text-amber-500">
                <path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <p className="text-[13px] font-medium text-amber-800">
                Please upload an Excel test file before adding test rounds.
              </p>
            </div>
          ) : (
          <form onSubmit={handleAddRound} className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-[12px] font-medium text-slate-400">Result</Label>
                <CustomSelect
                  value={roundResult}
                  onChange={(v) => setRoundResult(v as "PASS" | "FAIL")}
                  options={[
                    { value: "PASS", label: "Pass" },
                    { value: "FAIL", label: "Fail" },
                  ]}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label className="text-[12px] font-medium text-slate-400">Notes <span className="font-normal text-slate-400">(optional)</span></Label>
              <Textarea
                value={roundNotes}
                onChange={(e) => setRoundNotes(e.target.value)}
                rows={2}
                placeholder="Any observations..."
                className="border-slate-200 bg-slate-50/50 text-sm transition-colors duration-150 hover:bg-slate-100/60 focus:border-blue-500 focus:bg-white"
              />
            </div>
            <Button
              type="submit"
              disabled={submittingRound}
              className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
            >
              {submittingRound ? "Adding..." : `Add Round ${testCase.rounds.length + 1}`}
            </Button>
          </form>
          )}
        </>
      </Section>

      {/* === Rounds History === */}
      {testCase.rounds.length > 0 && (
        <Section title={`Test Rounds (${testCase.rounds.length})`} accent="amber">
            <Table>
              <TableHeader>
                <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
                  <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Round</TableHead>
                  <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Result</TableHead>
                  <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Tester</TableHead>
                  <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Notes</TableHead>
                  <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {testCase.rounds.map((round) => (
                  <TableRow key={round.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80">
                    <TableCell className="text-[13px] font-medium text-slate-700">#{round.roundNumber}</TableCell>
                    <TableCell>
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${RESULT_BADGE[round.result] ?? ""}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${RESULT_DOT[round.result] ?? ""}`} />
                        {round.result.replace("_", " ")}
                      </span>
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-600">
                      <UserCardTrigger userId={round.tester.id} name={round.tester.name} className="hover:underline">
                        {round.tester.name}
                      </UserCardTrigger>
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate text-[13px] text-slate-500">
                      {round.notes ?? <span className="text-slate-300">—</span>}
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-400">
                      {formatDate(round.testedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
        </Section>
      )}

      {/* === Footer phẳng — divider trên, Save + Delete === */}
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200/70 pt-3">
        <Button variant="outline" onClick={handleDelete} disabled={deleting} className="h-8 border-red-200 px-3 text-[12px] font-medium text-red-500 hover:bg-red-50">
          {deleting ? "..." : "Delete"}
        </Button>
        <Button onClick={handleSave} disabled={saving} className="h-8 bg-blue-600 px-4 text-[12px] font-medium shadow-sm hover:bg-blue-700">
          {saving ? "Saving..." : "Save"}
        </Button>
      </div>
    </div>
  );
}
