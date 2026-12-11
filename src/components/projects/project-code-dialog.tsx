"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { changeProjectCode } from "@/actions/projects";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { isProjectCodeInput, normalizeProjectCodeInput } from "@/lib/projects/project-code-model";

// Đổi mã dự án (OGS-115) — làm theo hộp Đổi Mã KH (customer-code-dialog.tsx, OGS-93). Chỉ Admin hệ thống thấy nút mở hộp này
// (server kiểm lại ở changeProjectCode). Bước 1: nhập mã mới (kiểm dạng PRJ + 3 chữ số ngay trên máy); bước 2: hộp xác nhận
// "PRJ001 → PRJ000". Lỗi từ server (mã đã có dự án giữ, không có quyền…) → quay lại bước 1, báo dưới ô.

export function ProjectCodeDialog({ project, onClose }: {
  project: { id: string; name: string; projectCode: string | null };
  onClose: () => void;
}) {
  const t = useTranslations("components.projects.projectCodeDialog");
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const code = normalizeProjectCodeInput(value);

  function next(e: FormEvent) {
    e.preventDefault();
    const problem = !isProjectCodeInput(code) ? t("errors.format") : code === project.projectCode ? t("errors.same") : null;
    if (problem) return setError(problem);
    setConfirming(true);
  }

  async function confirm() {
    if (saving) return;
    setSaving(true);
    try {
      await changeProjectCode({ projectId: project.id, newCode: code });
      toast.success(t("daDoi", { code }));
      onClose();
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongDoiDuoc")));
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <GoalModal
        open={!confirming}
        title={t("tieuDe")}
        subtitle={project.name}
        onClose={onClose}
        footer={
          <>
            <div className="flex-1" />
            <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
            <button type="submit" form="project-code-form" className={BTN_PRIMARY} disabled={!code}>{t("tiepTuc")}</button>
          </>
        }
      >
        <form id="project-code-form" data-project-code-form onSubmit={next} className="space-y-3" noValidate>
          <ModalField label={t("maHienTai")} htmlFor="pc-code-now">
            <input id="pc-code-now" value={project.projectCode ?? t("chuaCoMa")} readOnly disabled className={`${MODAL_INPUT} cursor-not-allowed font-mono opacity-70`} />
          </ModalField>
          <ModalField label={t("maMoi")} htmlFor="pc-code-new" required hint={error ? undefined : t("maMoiHint")}>
            <input id="pc-code-new" autoFocus value={value} maxLength={12} placeholder="PRJ000" autoComplete="off"
              onChange={(e) => { setValue(e.target.value); setError(null); }}
              aria-invalid={!!error} aria-describedby={error ? "pc-code-error" : undefined}
              className={`${MODAL_INPUT} font-mono ${error ? "border-red-400" : ""}`} />
            {error && <p id="pc-code-error" role="alert" className="text-[12px] text-red-600">{error}</p>}
          </ModalField>
        </form>
      </GoalModal>
      <ConfirmDialog
        open={confirming}
        title={t("xacNhan")}
        description={t("xacNhanMoTa", { name: project.name, from: project.projectCode ?? t("chuaCoMa"), to: code })}
        confirmLabel={t("doiMa")}
        cancelLabel={t("quayLai")}
        busy={saving}
        busyLabel={t("dangDoi")}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
