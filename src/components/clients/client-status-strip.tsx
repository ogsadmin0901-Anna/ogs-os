"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { changeClientStatusFromStrip } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { clientStageOf } from "@/lib/crm/client-360-model";
import {
  STATUS_RULE_MSG,
  STATUS_STRIP_CELLS,
  manualStatusProblem,
  stripCellOf,
  type ClientStatusValue,
  type StatusStripCell,
} from "@/lib/crm/client-status-model";
import { cn } from "@/lib/utils";

// OGS-394 — dải 5 ô trạng thái khách ở Client 360 (Đang chào dịch vụ · Đang đàm phán HĐ · Đang hoạt động · Tạm hoãn · Đã kết thúc). Ô sáng = trạng
// thái hiện tại (Ngưng hoạt động / Đã hủy → Đã kết thúc). Bấm ô khác:
//  - được phép (manualStatusProblem — cùng hàm máy chủ kiểm ở setCustomerStatus) → hộp xác nhận "Đổi trạng thái khách sang X?" → lưu (khoá dải
//    khi đang lưu) → dải + huy hiệu đổi ngay, tải lại vẫn giữ; lỗi → báo lỗi, giữ trạng thái cũ;
//  - không được phép (khách mới, không phải CEO, 3 ô đầu) → không đổi, hiện gợi ý bước cần làm ngay dưới dải.
// Nút cao ≥ 36px trên điện thoại (bấm / chạm được trên iPhone).

/** Gợi ý bước cần làm theo câu báo của luật (chỉ 2 loại). */
const HINT_KEY: Readonly<Record<string, "buocGuiBaoGia" | "buocEmailDongY">> = {
  [STATUS_RULE_MSG.needQuoteSent]: "buocGuiBaoGia",
  [STATUS_RULE_MSG.needApprovalEmail]: "buocEmailDongY",
};

export function ClientStatusStrip({
  spaceId,
  client,
  rule,
  onSaved,
}: {
  spaceId: string;
  client: { id: string; name: string; status: ClientStatusValue };
  /** isCeo: CEO chọn mọi ô; legacy: khách cũ — ai xem được cũng chọn cả 5 ô. Máy chủ kiểm lại. */
  rule: { isCeo: boolean; legacy: boolean };
  /** Báo trạng thái vừa lưu (huy hiệu cạnh tên đổi theo ngay). */
  onSaved: (status: ClientStatusValue) => void;
}) {
  const t = useTranslations("components.clients.c360");
  const router = useRouter();
  const [pending, setPending] = useState<StatusStripCell | null>(null);
  const [saving, setSaving] = useState(false);
  const [hint, setHint] = useState<{ cell: StatusStripCell; key: "buocGuiBaoGia" | "buocEmailDongY" } | null>(null);
  const current = stripCellOf(client.status);
  const label = (cell: StatusStripCell) => t(`stage.${clientStageOf(cell)}`);

  const pick = (cell: StatusStripCell) => {
    if (saving || cell === current) return;
    const problem = manualStatusProblem({ from: client.status, to: cell, isCeo: rule.isCeo, legacy: rule.legacy });
    if (problem) {
      setHint({ cell, key: HINT_KEY[problem] ?? "buocGuiBaoGia" });
      return;
    }
    setHint(null);
    setPending(cell);
  };

  const confirm = async () => {
    if (!pending) return;
    const to = pending;
    setSaving(true);
    try {
      await changeClientStatusFromStrip(spaceId, client.id, to);
      onSaved(to);
      setPending(null);
      toast.success(t("daDoiTrangThai", { status: label(to) }));
      router.refresh();
    } catch (err) {
      setPending(null);
      toast.error(actionErrorMessage(err, t("khongDoiDuocTrangThai")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stagewrap" data-status-strip>
      <ol className="stagepath" aria-label={t("hangTrangThai")} aria-busy={saving || undefined}>
        {STATUS_STRIP_CELLS.map((cell) => {
          const isCurrent = cell === current;
          return (
            <li key={cell} className={cn(isCurrent && "current")} aria-current={isCurrent ? "step" : undefined}>
              <button
                type="button"
                onClick={() => pick(cell)}
                disabled={saving}
                aria-disabled={isCurrent || undefined}
                data-status-cell={cell}
              >
                {label(cell)}
              </button>
            </li>
          );
        })}
      </ol>
      {hint && (
        <p className="stagehint" role="status" data-status-hint={hint.cell}>
          {t("goiYBuoc", { status: label(hint.cell), step: t(hint.key) })}
        </p>
      )}
      <ConfirmDialog
        open={pending !== null}
        title={pending ? t("doiTrangThaiTieuDe", { status: label(pending) }) : ""}
        description={pending ? t("doiTrangThaiMoTa", { name: client.name, from: label(current), to: label(pending) }) : undefined}
        confirmLabel={t("doiTrangThaiXacNhan")}
        busy={saving}
        busyLabel={t("dangLuuTrangThai")}
        onConfirm={confirm}
        onCancel={() => setPending(null)}
      />
    </div>
  );
}
