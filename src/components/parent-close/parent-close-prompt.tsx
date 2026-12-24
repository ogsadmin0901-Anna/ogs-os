"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { updateWorkItem } from "@/actions/work-items";
import { actionErrorMessage } from "@/lib/action-error";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  announceParentClosed,
  dismissParentClose,
  parentCloseServerSnapshot,
  parentCloseSnapshot,
  subscribeParentClose,
} from "./parent-close-store";

// OGS-239 — hộp hỏi "Đóng luôn việc cha?" (gắn 1 lần ở layout). Có → việc cha sang Hoàn thành qua updateWorkItem (luật trạng thái, lịch sử,
// thông báo như đổi tay); đang lưu khoá nút; lỗi → báo "Không đóng được việc cha, thử lại", hộp vẫn mở, việc cha giữ nguyên.
// Không / Esc / bấm ra ngoài → việc cha giữ nguyên.

export function ParentClosePrompt() {
  const t = useTranslations("components.completeTask");
  const router = useRouter();
  const offer = useSyncExternalStore(subscribeParentClose, parentCloseSnapshot, parentCloseServerSnapshot);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    if (!offer || busy) return;
    setBusy(true);
    try {
      await updateWorkItem(offer.id, { status: "DONE" });
      dismissParentClose();
      toast.success(t("daDongViecCha"));
      announceParentClosed(offer.id);
      router.refresh();
    } catch (err) {
      toast.error(t("khongDongDuocViecCha"), { description: actionErrorMessage(err, t("khongDongDuocViecCha")) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={offer !== null}
      title={t("dongLuonViecCha")}
      description={offer ? t("tatCaViecConDaXong", { title: offer.title }) : undefined}
      confirmLabel={t("co")}
      cancelLabel={t("khong")}
      busy={busy}
      busyLabel={t("dangLuu")}
      onConfirm={() => void confirm()}
      onCancel={dismissParentClose}
    />
  );
}
