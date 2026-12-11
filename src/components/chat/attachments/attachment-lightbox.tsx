"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { chatAttachmentUrl, formatFileSize, type ChatAttachmentView } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Xem ảnh toàn màn hình (portal vào body): Esc đóng, ← → chuyển ảnh, bấm nền đóng, nút tải về. Dải ảnh nhỏ khi > 1 ảnh.

export const viewSrc = (a: ChatAttachmentView) => a.previewUrl ?? chatAttachmentUrl(a.id);
/** Tin lạc quan (id tạm): tải bằng object URL cục bộ; tin thật: route tải (Content-Disposition: attachment). */
export const downloadHref = (a: ChatAttachmentView) => (a.id.startsWith("local-") ? (a.previewUrl ?? "#") : chatAttachmentUrl(a.id, true));

interface LightboxProps {
  images: ChatAttachmentView[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}

const navButton =
  "absolute top-1/2 z-10 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 active:scale-95";
const barButton =
  "flex size-9 items-center justify-center rounded-lg text-white/80 transition-colors hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

export function AttachmentLightbox({ images, index, onIndexChange, onClose }: LightboxProps) {
  const t = useTranslations("components.chat.attachments.attachmentLightbox");
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: closeRef });
  const count = images.length;
  const current = images[Math.min(index, count - 1)];

  // Phím tắt + khoá cuộn trang nền. Callback mới nhất qua ref để không gắn lại listener mỗi lần đổi ảnh.
  const keysRef = useRef({ onClose, onIndexChange, index, count });
  useEffect(() => {
    keysRef.current = { onClose, onIndexChange, index, count };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keysRef.current;
      if (e.key === "Escape") k.onClose();
      else if (e.key === "ArrowLeft" && k.count > 1) k.onIndexChange((k.index - 1 + k.count) % k.count);
      else if (e.key === "ArrowRight" && k.count > 1) k.onIndexChange((k.index + 1) % k.count);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
    };
  }, []);

  if (!current) return null;
  const go = (delta: number) => onIndexChange((index + delta + count) % count);

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("anh", { value: index + 1, count, fileName: current.fileName })}
      data-testid="chat-lightbox"
      className="fixed inset-0 z-[100] flex flex-col bg-slate-950/95 text-white motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150"
      onClick={onClose}
    >
      <header className="flex shrink-0 items-center gap-3 px-3 py-2 sm:px-5" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold">{current.fileName}</p>
          <p className="text-[11px] tabular-nums text-white/60">
            {count > 1 ? `${index + 1} / ${count} · ` : ""}
            {formatFileSize(current.fileSize)}
            {current.width && current.height ? ` · ${current.width}×${current.height}` : ""}
          </p>
        </div>
        <a href={downloadHref(current)} download={current.fileName} className={barButton} aria-label={t("taiAnhVe")} title={t("taiVe")}>
          <Download className="size-[18px]" />
        </a>
        <button ref={closeRef} type="button" onClick={onClose} className={barButton} aria-label={t("dongEsc")} title={t("dongEsc")}>
          <X className="size-5" />
        </button>
      </header>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-2 sm:px-16">
        {/* eslint-disable-next-line @next/next/no-img-element -- ảnh qua route kiểm quyền → link R2 ký ngắn hạn, không qua next/image. */}
        <img
          key={current.id}
          src={viewSrc(current)}
          alt={current.fileName}
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full rounded-md object-contain shadow-2xl motion-safe:animate-in motion-safe:zoom-in-95 motion-safe:duration-150"
        />
        {count > 1 && (
          <>
            <button type="button" onClick={(e) => (e.stopPropagation(), go(-1))} className={cn(navButton, "left-2 sm:left-4")} aria-label={t("anhTruoc")}>
              <ChevronLeft className="size-6" />
            </button>
            <button type="button" onClick={(e) => (e.stopPropagation(), go(1))} className={cn(navButton, "right-2 sm:right-4")} aria-label={t("anhSau")}>
              <ChevronRight className="size-6" />
            </button>
          </>
        )}
      </div>

      {count > 1 && (
        <nav className="flex shrink-0 justify-center gap-1.5 overflow-x-auto px-3 pb-3" aria-label={t("chonAnh")} onClick={(e) => e.stopPropagation()}>
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              onClick={() => onIndexChange(i)}
              aria-label={t("anhB", { value: i + 1 })}
              aria-current={i === index}
              className={cn(
                "size-12 shrink-0 overflow-hidden rounded-md ring-2 transition focus:outline-none focus-visible:ring-white",
                i === index ? "opacity-100 ring-white" : "opacity-50 ring-transparent hover:opacity-80",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- như trên. */}
              <img src={viewSrc(img)} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </nav>
      )}
    </div>,
    document.body,
  );
}
