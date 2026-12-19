"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CheckCircle2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decideHrFinApproval } from "@/actions/work-items";
import { ChangeRequestDialog } from "@/components/task-review/change-request-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import type { HrFinApprovalRow } from "@/lib/hr-fin/hr-fin-approvals";
import { ScreenEmpty } from "@/components/screen-state";

function dmy(ymd: string | null): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Danh sách việc Chờ duyệt (OGS-148). OGS-172: việc HR & FIN trình thẳng CEO — chỉ CEO / Quản trị thấy nút. Duyệt → Hoàn thành; Trả lại →
 * hộp nhập lý do (bắt buộc) → Đang làm (decideHrFinApproval — cùng luật duyệt 2 cấp với chi tiết việc).
 */
export function HrFinApprovalsView({ rows, spaceId, spaceKey }: { rows: HrFinApprovalRow[]; spaceId: string; spaceKey: string }) {
  const t = useTranslations("components.hrFin.hrFinApprovalsView");
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  // Việc đang mở hộp "Trả lại" (nhập lý do) + lỗi máy chủ hiện trong hộp.
  const [returning, setReturning] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "return", reason?: string) {
    setBusyId(id);
    setReturnError(null);
    try {
      await decideHrFinApproval(id, decision, reason);
      toast.success(decision === "approve" ? t("daDuyet") : t("daTraLai"));
      setReturning(null);
      router.refresh();
    } catch (err) {
      const message = actionErrorMessage(err, t("khongLuuDuoc"));
      if (decision === "return") setReturnError(message);
      else toast.error(message);
      router.refresh();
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
        // Chưa có việc chờ duyệt (danh sách không có bộ lọc) — trạng thái "Chưa có dữ liệu" dùng chung (OGS-167).
        <ScreenEmpty icon={<CheckCircle2 size={22} />} title={t("khongCoViecChoDuyet")} hint={t("goiYChoDuyet")} />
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
                    {t("ceo")}
                  </td>
                  <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{dmy(r.deadline)}</td>
                  <td className="py-2">
                    {r.canApprove && (
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" disabled={busyId !== null} onClick={() => { setReturnError(null); setReturning(r.id); }}>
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
      <ChangeRequestDialog open={returning !== null} busy={busyId !== null && busyId === returning} error={returnError}
        onCancel={() => setReturning(null)} onConfirm={(reason) => returning && void decide(returning, "return", reason)} />
    </div>
  );
}
