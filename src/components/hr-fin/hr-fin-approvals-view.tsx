"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CheckCircle2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decideHrFinApproval } from "@/actions/work-items";
import { actionErrorMessage } from "@/lib/action-error";
import type { HrFinApprovalRow } from "@/lib/hr-fin/hr-fin-approvals";

function dmy(ymd: string | null): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/** Danh sách việc Chờ duyệt (OGS-148). Duyệt → Hoàn thành; Trả lại → Đang làm (decideHrFinApproval — cùng luật với nút canApprove). */
export function HrFinApprovalsView({ rows, spaceId, spaceKey }: { rows: HrFinApprovalRow[]; spaceId: string; spaceKey: string }) {
  const t = useTranslations("components.hrFin.hrFinApprovalsView");
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "return") {
    setBusyId(id);
    try {
      await decideHrFinApproval(id, decision);
      toast.success(decision === "approve" ? t("daDuyet") : t("daTraLai"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="px-4 py-4">
      <div className="mb-3">
        <h1 className="text-[16px] font-semibold text-slate-900">{t("pheDuyet")}</h1>
        <p className="text-[12px] text-slate-500">{t("moTa")}</p>
      </div>
      {rows.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-12 text-center text-[13px] text-slate-500">{t("khongCoViecChoDuyet")}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="py-2 pr-3 font-medium">{t("ten")}</th>
                <th className="py-2 pr-3 font-medium">{t("nguoiLam")}</th>
                <th className="py-2 pr-3 font-medium">{t("nguoiDuyet")}</th>
                <th className="py-2 pr-3 font-medium">{t("han")}</th>
                <th className="py-2 font-medium"><span className="sr-only">{t("thaoTac")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="py-2 pr-3">
                    <span className="mr-2 font-mono text-[12px] text-slate-500">{r.taskCode ?? (r.taskNumber ? `${spaceKey}-${r.taskNumber}` : "")}</span>
                    <Link href={`/spaces/${spaceId}/work-items/${r.id}`} className="font-medium text-slate-900 hover:text-blue-600 hover:underline">{r.title}</Link>
                  </td>
                  <td className="py-2 pr-3 text-slate-600">{r.assignee?.name ?? t("chuaGan")}</td>
                  <td className="py-2 pr-3 text-slate-600">
                    {r.approverIsOwner ? t("chuSpace") : r.reviewer?.name}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{dmy(r.deadline)}</td>
                  <td className="py-2">
                    {r.canApprove && (
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => decide(r.id, "return")}>
                          <Undo2 className="mr-1 h-3.5 w-3.5" />{t("traLai")}
                        </Button>
                        <Button size="sm" disabled={busyId !== null} onClick={() => decide(r.id, "approve")}>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" />{busyId === r.id ? t("dangLuu") : t("duyet")}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
