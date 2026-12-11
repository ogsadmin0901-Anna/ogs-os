"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { createFreelancer, setFreelancerArchived, updateFreelancer } from "@/actions/freelancers";
import { actionErrorMessage } from "@/lib/action-error";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { getInitials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import {
  FREELANCER_EMAIL_INVALID,
  FREELANCER_EMAIL_MAX,
  FREELANCER_NAME_MAX,
  FREELANCER_NAME_REQUIRED,
  FREELANCER_NOTE_MAX,
  FREELANCER_PHONE_INVALID,
  FREELANCER_PHONE_MAX,
  freelancerContactLine,
  freelancerInputProblem,
  type FreelancerView,
} from "@/lib/freelancers/freelancer-model";

// Giao diện Freelancer (OGS-145): avatar viền đứt + nhãn "Freelancer" (khác thành viên), form nhỏ thêm / sửa / ẩn.

/** Avatar freelancer: vòng viền ĐỨT, chữ cái đầu (không có ảnh — không có tài khoản). */
export function FreelancerAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      data-freelancer-avatar
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center rounded-full border border-dashed border-amber-500 bg-amber-50 font-bold text-amber-700",
        className ?? "h-5 w-5 text-[8px]",
      )}
    >
      {getInitials(name)}
    </span>
  );
}

/** Nhãn nhỏ "Freelancer" cạnh tên. */
export function FreelancerBadge({ className }: { className?: string }) {
  const t = useTranslations("components.freelancers.freelancerUi");
  return (
    <span className={cn("rounded border border-dashed border-amber-400 px-1 text-[10px] font-semibold uppercase tracking-wide text-amber-700", className)}>
      {t("freelancer")}
    </span>
  );
}

/** Chip freelancer trên việc: avatar viền đứt + tên + nhãn; rê chuột → SĐT / Email (nếu có). */
export function FreelancerChip({ freelancer }: { freelancer: Pick<FreelancerView, "name" | "phone" | "email" | "archived"> }) {
  const t = useTranslations("components.freelancers.freelancerUi");
  const contact = freelancerContactLine(freelancer);
  const title = [freelancer.name, contact, freelancer.archived ? t("daAn") : ""].filter(Boolean).join(" · ");
  return (
    <span title={title} data-freelancer-chip
      className="inline-flex items-center gap-1 rounded-full border border-dashed border-amber-300 bg-amber-50/60 px-2 py-0.5 text-slate-700">
      <FreelancerAvatar name={freelancer.name} className="h-4 w-4 text-[7px]" />
      <span className={cn(freelancer.archived && "text-slate-500")}>{freelancer.name}</span>
      <FreelancerBadge />
    </span>
  );
}

const INPUT =
  "h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";
const LABEL = "mb-1 block text-[12px] font-semibold text-slate-700";

/**
 * Form nhỏ thêm / sửa freelancer. Thêm: lưu xong gọi onSaved(freelancer mới) để ô chọn chọn luôn. Sửa (người tạo / Admin): có thêm nút
 * Ẩn / Dùng lại. Lỗi (tên rỗng, email sai…) hiện ngay trong form, không lưu.
 */
export function FreelancerFormDialog({
  open,
  editing,
  initialName = "",
  onSaved,
  onClose,
}: {
  open: boolean;
  /** Có → sửa freelancer này; không → thêm mới. */
  editing?: FreelancerView | null;
  /** Tên điền sẵn khi thêm (chữ đang gõ ở ô tìm). */
  initialName?: string;
  onSaved: (freelancer: FreelancerView, mode: "created" | "updated") => void;
  onClose: () => void;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<DialogBody editing={editing ?? null} initialName={initialName} onSaved={onSaved} onClose={onClose} />, document.body);
}

function DialogBody({ editing, initialName, onSaved, onClose }: {
  editing: FreelancerView | null;
  initialName: string;
  onSaved: (freelancer: FreelancerView, mode: "created" | "updated") => void;
  onClose: () => void;
}) {
  const t = useTranslations("components.freelancers.freelancerUi");
  const ids = { title: useId(), name: useId(), phone: useId(), email: useId(), note: useId(), noteHint: useId(), error: useId() };
  const nameRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: nameRef });
  const [name, setName] = useState(editing?.name ?? initialName);
  const [phone, setPhone] = useState(editing?.phone ?? "");
  const [email, setEmail] = useState(editing?.email ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Esc chỉ đóng form (capture trên window → chạy trước Esc của side panel / menu phía dưới).
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [busy, onClose]);

  const localProblem: Record<string, string> = {
    [FREELANCER_NAME_REQUIRED]: t("loiTen"),
    [FREELANCER_EMAIL_INVALID]: t("loiEmail"),
    [FREELANCER_PHONE_INVALID]: t("loiSdt"),
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const input = { name, phone, email, note };
    const problem = freelancerInputProblem(input);
    if (problem) {
      setError(localProblem[problem] ?? t("loiQuaDai"));
      if (problem === FREELANCER_NAME_REQUIRED) nameRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = editing ? await updateFreelancer(editing.id, input) : await createFreelancer(input);
      onSaved(saved, editing ? "updated" : "created");
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchived() {
    if (!editing || busy) return;
    setBusy(true);
    try {
      const saved = await setFreelancerArchived(editing.id, !editing.archived);
      onSaved(saved, "updated");
      toast.success(saved.archived ? t("daAnFreelancer", { name: saved.name }) : t("daDungLai", { name: saved.name }));
      onClose();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={ids.title} data-freelancer-dialog
        className="relative w-[min(92vw,420px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={ids.title} className="text-[15px] font-semibold text-slate-900">{editing ? t("suaFreelancer") : t("themFreelancer")}</h3>
        <p className="mt-1 text-[12px] text-slate-500">{t("moTa")}</p>
        <form onSubmit={submit} noValidate className="mt-4 space-y-3">
          <div>
            <label htmlFor={ids.name} className={LABEL}>{t("ten")} <span className="text-red-600">*</span></label>
            <input ref={nameRef} id={ids.name} value={name} onChange={(e) => setName(e.target.value)} maxLength={FREELANCER_NAME_MAX}
              required aria-invalid={error === t("loiTen") || undefined} aria-describedby={error ? ids.error : undefined} disabled={busy} className={INPUT} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={ids.phone} className={LABEL}>{t("sdt")}</label>
              <input id={ids.phone} type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={FREELANCER_PHONE_MAX}
                disabled={busy} className={INPUT} />
            </div>
            <div>
              <label htmlFor={ids.email} className={LABEL}>{t("email")}</label>
              <input id={ids.email} type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={FREELANCER_EMAIL_MAX}
                aria-invalid={error === t("loiEmail") || undefined} disabled={busy} className={INPUT} />
            </div>
          </div>
          <div>
            <label htmlFor={ids.note} className={LABEL}>{t("chuyenMonGhiChu")}</label>
            <textarea id={ids.note} value={note} onChange={(e) => setNote(e.target.value)} maxLength={FREELANCER_NOTE_MAX} rows={2}
              aria-describedby={ids.noteHint} disabled={busy}
              className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-[13px] focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60" />
            <p id={ids.noteHint} className="mt-1 text-[11px] text-amber-700">{t("khongGhiCccd")}</p>
          </div>
          {error && <p id={ids.error} role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[12px] text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {editing?.canManage && (
              <button type="button" onClick={toggleArchived} disabled={busy} data-freelancer-archive
                className="mr-auto rounded-md px-2 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60">
                {editing.archived ? t("dungLai") : t("anFreelancer")}
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy}
              className={cn("rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60", !editing?.canManage && "ml-auto")}>
              {t("huy")}
            </button>
            <button type="submit" disabled={busy} aria-busy={busy || undefined}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
              {busy ? t("dangLuu") : t("luu")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
