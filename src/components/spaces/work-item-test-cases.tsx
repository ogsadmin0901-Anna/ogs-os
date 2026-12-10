"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { linkTestCase, unlinkTestCase } from "@/actions/work-items";
import { getTestCases, createTestCase } from "@/actions/test-cases";
import { CustomSelect } from "@/components/custom-select";
import { TC_STATUS_BADGE } from "@/lib/constants";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

interface LinkedTestCase {
  id: string;
  tcNumber: number;
  title: string;
  status: string;
  product: { name: string } | null;
}

type Mode = "idle" | "link" | "create";

/**
 * Mục "Test Cases" trên panel work item (US/Story…): gắn TC có sẵn trong space + tạo TC mới
 * ngay tại đây (tạo xong tự gắn). Dùng quan hệ m2m chuẩn (linkTestCase). Tự nạp danh sách TC.
 */
export function WorkItemTestCases({
  workItemId,
  spaceId,
  linked,
  canManage = true,
}: {
  workItemId: string;
  spaceId: string;
  linked: LinkedTestCase[];
  canManage?: boolean;
}) {
  const tr = useTranslations("components.spaces.workItemTestCases");
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [available, setAvailable] = useState<{ id: string; tcNumber: number; title: string; status: string }[]>([]);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [selectedTc, setSelectedTc] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [busy, setBusy] = useState(false);

  function reset() {
    setMode("idle");
    setSelectedTc("");
    setNewTitle("");
  }

  async function openLink() {
    setMode("link");
    setSelectedTc("");
    setLoadingAvail(true);
    try {
      const all = await getTestCases({ spaceId });
      setAvailable(all.map((t) => ({ id: t.id, tcNumber: t.tcNumber, title: t.title, status: t.status })));
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
    } finally {
      setLoadingAvail(false);
    }
  }

  const unlinkedOptions = available
    .filter((tc) => !linked.some((l) => l.id === tc.id))
    .map((tc) => ({ value: tc.id, label: `TC-${tc.tcNumber} · ${tc.title} (${tc.status})` }));

  async function handleLink() {
    if (!selectedTc || busy) return;
    setBusy(true);
    try {
      await linkTestCase(workItemId, selectedTc);
      toast.success(tr("daGanTestCase"));
      reset();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongGanDuocTestCase")));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate() {
    if (!newTitle.trim() || busy) return;
    setBusy(true);
    try {
      const tc = await createTestCase({ title: newTitle.trim(), spaceId });
      await linkTestCase(workItemId, tc.id);
      toast.success(tr("daTaoGanTestCase"));
      reset();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongTaoDuocTestCase")));
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlink(tcId: string) {
    try {
      await unlinkTestCase(workItemId, tcId);
      toast.success(tr("daGoTestCase"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongGoDuoc")));
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] font-medium text-slate-500">{tr("testCases", { length: linked.length })}</span>
        {canManage && mode === "idle" && (
          <div className="flex items-center gap-2">
            <button onClick={openLink} className="text-[11px] font-medium text-blue-600 transition-colors hover:text-blue-700">
              {tr("gan")}
            </button>
            <span className="text-slate-200">|</span>
            <button onClick={() => { setMode("create"); setNewTitle(""); }} className="text-[11px] font-medium text-violet-600 transition-colors hover:text-violet-700">
              {tr("taoMoi")}
            </button>
          </div>
        )}
      </div>

      {/* Linked test cases */}
      <div className="space-y-1.5">
        {linked.map((tc) => (
          <div key={tc.id} className="group flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 transition-colors hover:bg-slate-50">
            <span className={`inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${TC_STATUS_BADGE[tc.status] ?? "bg-slate-100 text-slate-500"}`}>
              {tc.status}
            </span>
            <span className="shrink-0 rounded bg-violet-50 px-1 py-0.5 font-mono text-[10px] font-medium text-violet-600">TC-{tc.tcNumber}</span>
            <Link href={`/test-cases/${tc.id}`} className="min-w-0 flex-1 truncate text-[12px] font-medium text-blue-600 hover:underline">
              {tc.title}
            </Link>
            {tc.product && <span className="shrink-0 text-[10px] text-slate-400">{tc.product.name}</span>}
            {canManage && (
              <button
                onClick={() => handleUnlink(tc.id)}
                className="shrink-0 text-slate-300 opacity-0 transition-opacity hover:text-red-500 group-hover:opacity-100"
                title={tr("go")}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            )}
          </div>
        ))}
        {linked.length === 0 && mode === "idle" && (
          <p className="text-[11px] text-slate-400">{tr("chuaGanTestCaseNao")}</p>
        )}
      </div>

      {/* Gắn TC có sẵn */}
      {mode === "link" && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/30 p-2">
          <div className="flex-1">
            <CustomSelect
              value={selectedTc}
              onChange={setSelectedTc}
              placeholder={loadingAvail ? tr("dangTai") : unlinkedOptions.length ? tr("chonTestCase") : tr("spaceChuaCoTestCase")}
              options={unlinkedOptions}
            />
          </div>
          <button onClick={handleLink} disabled={!selectedTc || busy} className="rounded-md bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-50">
            {busy ? "..." : tr("gan2")}
          </button>
          <button onClick={reset} className="text-[11px] text-slate-500 hover:text-slate-700">{tr("huy")}</button>
        </div>
      )}

      {/* Tạo TC mới (tự gắn) */}
      {mode === "create" && (
        <div className="mt-2 flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/30 p-2">
          <input
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => { if (isSubmitEnter(e)) handleCreate(); if (e.key === "Escape") reset(); }}
            placeholder={tr("tenTestCaseMoi")}
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-[12px] outline-none focus:border-violet-400"
          />
          <button onClick={handleCreate} disabled={!newTitle.trim() || busy} className="shrink-0 rounded-md bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50">
            {busy ? "..." : tr("taoGan")}
          </button>
          <button onClick={reset} className="shrink-0 text-[11px] text-slate-500 hover:text-slate-700">{tr("huy")}</button>
        </div>
      )}
    </div>
  );
}
