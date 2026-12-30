"use client";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

// OGS-367 — khung drawer dùng chung của Create Studio V3 (form Client; OGS-368 Project, OGS-369 Task, OGS-371 Meeting dựng trên khung này).
// Bám mockup Anna (bình luận 2/4–4/4 OGS-367), bỏ tag "Sandbox":
//  - Máy tính: trượt từ phải, rộng 560–680px, lớp phủ phía sau. Màn ≤ 850px: toàn màn hình, footer dính đáy (safe-area). Lưới form 1 cột ở
//    màn ≤ 640px (STUDIO_GRID).
//  - Header: crumb · tiêu đề · dòng phụ (mỗi form truyền vào) · nút đóng · công tắc Tạo nhanh / Đầy đủ (form giữ dữ liệu khi đổi chế độ).
//  - Footer: "* Bắt buộc" | Hủy | Tạo & tạo tiếp | Tạo (nút chính, Enter). Đang lưu: khoá 2 nút Tạo + chữ "Đang lưu…", không đóng được.
//  - Đóng (Hủy, X, Esc, bấm lớp phủ) khi còn dữ liệu chưa lưu (`dirty`) → hỏi xác nhận trước khi bỏ.
//  - Lỗi chung hiện ở vùng role=alert cuối form; lỗi từng ô do form hiện dưới ô (StudioField).

export type StudioMode = "quick" | "full";

export interface StudioHeader {
  crumb: string;
  title: string;
  subtitle: string;
}

/** Lưới 2 cột của form, 1 cột ở màn ≤ 640px (spec giả định mục 12). */
export const STUDIO_GRID = "grid grid-cols-2 gap-x-4 gap-y-3.5 max-[850px]:gap-3 max-[640px]:grid-cols-1";
/** Ô chiếm cả hàng của lưới. */
export const STUDIO_FULL = "col-span-2 max-[640px]:col-span-1";
const FOCUS = "focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-os-accent/40";
/** Ô nhập của form Create Studio (mockup: cao 42px, bo 8px, chữ 14px). */
export const STUDIO_INPUT = cn(
  "min-h-[42px] w-full max-w-full rounded-lg border border-os-line bg-os-surface px-[11px] py-2.5 text-[14px] text-os-ink placeholder:text-os-muted",
  "focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20 disabled:cursor-not-allowed disabled:bg-os-page disabled:text-os-muted",
);
const BTN = cn(
  "inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-[9px] border border-os-line bg-os-surface px-4 text-[14px] font-semibold text-os-ink transition-colors hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-45",
  FOCUS,
);
const BTN_PRIMARY = cn(BTN, "border-os-accent bg-os-accent text-white hover:bg-os-primary-hover disabled:hover:bg-os-accent");

/** Tiêu đề khối (chữ hoa, màu nhấn, kẻ ngang sau chữ). */
export function StudioSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      <h3 className="mb-3 flex items-center text-[13px] font-bold uppercase tracking-[0.6px] text-os-accent after:ml-3 after:h-px after:flex-1 after:bg-os-line">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Khối thu gọn (details) của chế độ Đầy đủ. `open` / `onToggle` do form giữ (mở khối khi có lỗi bên trong). */
export function StudioDetails({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: (open: boolean) => void; children: ReactNode }) {
  return (
    <details open={open} onToggle={(e) => onToggle((e.currentTarget as HTMLDetailsElement).open)} className="group my-2.5 rounded-[11px] border border-os-line bg-os-surface">
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center justify-between px-[15px] py-[13px] text-[14px] font-bold text-os-ink group-open:border-b group-open:border-os-line [&::-webkit-details-marker]:hidden",
          FOCUS,
        )}
      >
        {title}
        <span aria-hidden className="text-[20px] leading-none text-os-accent">
          <span className="group-open:hidden">+</span>
          <span className="hidden group-open:inline">−</span>
        </span>
      </summary>
      <div className={cn(STUDIO_GRID, "p-3.5")}>{children}</div>
    </details>
  );
}

/** 1 ô: nhãn (dấu * đỏ khi bắt buộc), nội dung, lỗi đỏ ngay dưới ô (hoặc gợi ý xám). `children` nhận id + id mô tả để gắn aria. */
export function StudioField({
  label,
  required,
  error,
  hint,
  full,
  children,
}: {
  label: string;
  required?: boolean;
  error?: ReactNode;
  hint?: ReactNode;
  full?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const descId = `${id}-desc`;
  const hasDesc = !!error || !!hint;
  return (
    <div className={cn("min-w-0", full && STUDIO_FULL)}>
      <label htmlFor={id} className="mb-[5px] block text-[14px] font-semibold text-os-ink">
        {label}
        {required && <em className="ml-0.5 not-italic text-os-danger">*</em>}
      </label>
      {children(id, hasDesc ? descId : undefined)}
      {error ? (
        <p id={descId} className="mt-[5px] text-[12px] leading-snug text-os-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="mt-[5px] text-[12px] leading-snug text-os-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type StudioDrawerProps = {
  open: boolean;
  header: StudioHeader;
  mode: StudioMode;
  onModeChange: (mode: StudioMode) => void;
  /** Còn dữ liệu chưa lưu → đóng thì hỏi xác nhận. */
  dirty: boolean;
  /** Đang lưu → khoá 2 nút Tạo, không đóng được. */
  saving: boolean;
  /** false → khoá 2 nút Tạo nhưng vẫn đóng được (vd đang nạp dữ liệu form). */
  canSubmit?: boolean;
  /** Lỗi chung (vùng role=alert). */
  error?: ReactNode;
  /** Bấm Tạo (`next` = false, cả Enter) hoặc Tạo & tạo tiếp (`next` = true). */
  onSubmit: (next: boolean) => void;
  /** Đóng thật (đã xác nhận bỏ dữ liệu nếu cần). */
  onClose: () => void;
  /** Chữ nút chính (mặc định "Tạo") — vd Giao đồng loạt: "Xác nhận" (OGS-370). */
  submitLabel?: string;
  /** Dòng nhắc ngay trên hàng nút (vd "Sẽ tạo 3 task riêng" — OGS-370). */
  footerNote?: ReactNode;
  children: ReactNode;
};

// OGS-407 — tách khung thành VỎ (lớp phủ + khung trượt + khoá cuộn + giữ con trỏ trong khung) và RUỘT (đầu, form, chân, hỏi bỏ dữ liệu).
// Form cần nạp dữ liệu trước (Tạo việc) giữ 1 vỏ suốt từ lúc mở, chỉ thay ruột "Đang tải…" → form: khung trượt vào và lớp phủ hiện đúng
// 1 lần (trước đây 2 khung khác nhau → khung trượt vào lại, lớp phủ nháy, con trỏ nhảy ra nút rồi vào lại).
type StudioFrameValue = {
  titleId: string;
  subId: string;
  /** Ruột đang hiện gắn hàm "xin đóng" (hỏi xác nhận khi còn dữ liệu) — bấm lớp phủ gọi hàm này. */
  closeRef: RefObject<(() => void) | null>;
  confirming: boolean;
  setConfirming: (on: boolean) => void;
};
const StudioFrameContext = createContext<StudioFrameValue | null>(null);

/** Vỏ khung Create Studio: giữ nguyên khi ruột đổi (vd "Đang tải…" → form). Ruột là `StudioDrawerBody`. */
export function StudioDrawerFrame({ open = true, children }: { open?: boolean; children: ReactNode }) {
  const titleId = useId();
  const subId = useId();
  const closeRef = useRef<(() => void) | null>(null);
  const [confirming, setConfirming] = useState(false);
  const panelRef = useFocusTrap<HTMLElement>({ active: open && !confirming });
  const frame = useMemo<StudioFrameValue>(() => ({ titleId, subId, closeRef, confirming, setConfirming }), [titleId, subId, confirming]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <StudioFrameContext.Provider value={frame}>
      <div className="fixed inset-0 z-50" data-create-studio>
        <div className="absolute inset-0 bg-black/30 motion-safe:animate-in motion-safe:fade-in-0" onClick={() => closeRef.current?.()} aria-hidden />
        <aside
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={subId}
          className={cn(
            "absolute inset-y-0 right-0 flex h-[100dvh] w-[clamp(560px,46vw,680px)] min-w-0 max-w-full flex-col border-l border-os-line bg-os-surface text-os-ink shadow-[-12px_0_40px_rgba(21,54,35,0.08)]",
            "motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-200",
            "max-[850px]:inset-0 max-[850px]:w-full max-[850px]:border-0 max-[850px]:shadow-none",
          )}
        >
          {children}
        </aside>
      </div>
    </StudioFrameContext.Provider>,
    document.body,
  );
}

/** Khung Create Studio đầy đủ (vỏ + ruột) — dùng khi form không phải đổi ruột lúc mở. */
export function StudioDrawer({ open, ...body }: StudioDrawerProps) {
  return (
    <StudioDrawerFrame open={open}>
      <StudioDrawerBody {...body} />
    </StudioDrawerFrame>
  );
}

/** Ruột khung Create Studio (đầu · nội dung · chân) — phải nằm trong `StudioDrawerFrame`. */
export function StudioDrawerBody({
  header,
  mode,
  onModeChange,
  dirty,
  saving,
  canSubmit = true,
  error,
  onSubmit,
  onClose,
  submitLabel,
  footerNote,
  children,
}: Omit<StudioDrawerProps, "open">) {
  const t = useTranslations("components.createStudio.drawer");
  const frame = useContext(StudioFrameContext);
  if (!frame) throw new Error("StudioDrawerBody phải nằm trong StudioDrawerFrame");
  const { titleId, subId, closeRef, confirming, setConfirming } = frame;

  const requestClose = () => {
    if (saving) return;
    if (dirty) setConfirming(true);
    else onClose();
  };

  // Bấm lớp phủ (thuộc vỏ) → hàm xin đóng của ruột đang hiện.
  useEffect(() => {
    closeRef.current = requestClose;
    return () => {
      if (closeRef.current === requestClose) closeRef.current = null;
    };
  });
  // Ruột bị gỡ khi đang hỏi bỏ dữ liệu → tắt hộp hỏi.
  useEffect(() => () => setConfirming(false), [setConfirming]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Esc đã được dùng (đóng ô chọn, hộp xác nhận…) → bỏ qua.
      if (e.key !== "Escape" || e.defaultPrevented || confirming) return;
      e.preventDefault();
      if (saving) return;
      if (dirty) setConfirming(true);
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirming, saving, dirty, onClose, setConfirming]);

  return (
    <>
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving && canSubmit) onSubmit(false);
        }}
      >
        <header className="border-b border-os-line px-[26px] pb-[15px] pt-[23px] max-[850px]:px-[18px] max-[850px]:pt-[max(18px,env(safe-area-inset-top))]">
          <div className="flex items-center justify-between gap-2.5">
            <span className="text-[13px] text-os-muted">{header.crumb}</span>
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              aria-label={t("dong")}
              className={cn("-mr-2 inline-flex h-9 w-9 items-center justify-center rounded-lg text-os-muted hover:bg-os-page hover:text-os-ink disabled:opacity-45", FOCUS)}
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          <h2 id={titleId} className="my-[5px] text-[25px] font-bold tracking-[-0.5px] max-[420px]:text-[23px]">
            {header.title}
          </h2>
          <p id={subId} className="text-[14px] text-os-muted">
            {header.subtitle}
          </p>
          <div role="group" aria-label={t("cheDo")} className="mt-3 flex gap-1 rounded-[10px] bg-os-page p-1">
            {(["quick", "full"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => onModeChange(m)}
                className={cn(
                  "flex-1 whitespace-nowrap rounded-[9px] border border-transparent px-1 py-[9px] text-[14px] font-semibold text-os-muted",
                  mode === m && "border-os-line bg-os-surface text-os-accent shadow-[0_1px_6px_rgba(31,68,33,0.1)]",
                  FOCUS,
                )}
              >
                {t(m === "quick" ? "taoNhanh" : "dayDu")}
              </button>
            ))}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-auto px-[26px] pb-5 pt-[23px] max-[850px]:px-[18px]">
          {children}
          <div role="alert" className={cn("mt-3 text-[13px] text-os-danger", !error && "hidden")}>
            {error}
          </div>
        </div>

        {footerNote && (
          <p
            role="status"
            className="border-t border-os-line bg-os-accent-soft px-[26px] py-2.5 text-right text-[13px] font-semibold text-os-accent-ink max-[850px]:px-[18px]"
            data-studio-footer-note
          >
            {footerNote}
          </p>
        )}
        <footer
          className={cn(
            "flex items-center justify-between gap-3 border-t border-os-line bg-os-surface px-[26px] py-4",
            "max-[850px]:px-[18px] max-[850px]:pb-[max(14px,env(safe-area-inset-bottom))] max-[850px]:shadow-[0_-5px_20px_rgba(14,38,16,0.08)] max-[420px]:justify-end",
          )}
        >
          <span className="text-[12px] text-os-muted max-[850px]:hidden">{t("batBuoc")}</span>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={requestClose} disabled={saving} className={BTN}>
              {t("huy")}
            </button>
            <button type="button" onClick={() => onSubmit(true)} disabled={saving || !canSubmit} className={BTN}>
              {t("taoVaTaoTiep")}
            </button>
            <button type="submit" disabled={saving || !canSubmit} aria-busy={saving || undefined} className={BTN_PRIMARY}>
              {saving && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
              {saving ? t("dangLuu") : (submitLabel ?? t("tao"))}
            </button>
          </div>
        </footer>
      </form>
      <ConfirmDialog
        open={confirming}
        variant="danger"
        title={t("boDuLieuTieuDe")}
        description={t("boDuLieuMoTa")}
        confirmLabel={t("boDuLieu")}
        cancelLabel={t("tiepTucNhap")}
        onConfirm={() => {
          setConfirming(false);
          onClose();
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
