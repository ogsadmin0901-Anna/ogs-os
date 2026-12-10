"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { X, ExternalLink } from "lucide-react";
import { useTranslations } from "next-intl";

// Xem ảnh to khi bấm ảnh trong mô tả / bình luận (chế độ xem). Nền tối phủ cả màn hình; bấm nền, nút X hoặc Esc để đóng.

interface ImageLightboxProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function ImageLightbox({ src, alt, onClose }: ImageLightboxProps) {
  const t = useTranslations("components.richText.imageLightbox");
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt || t("xemAnh")}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <div className="absolute top-3 right-3 flex items-center gap-2">
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer nofollow"
          onClick={(event) => event.stopPropagation()}
          className="flex h-9 items-center gap-1.5 rounded-md bg-white/10 px-3 text-[13px] text-white hover:bg-white/20"
        >
          <ExternalLink className="h-4 w-4" /> {t("moAnhGoc")}
        </a>
        <button
          type="button"
          aria-label={t("dong")}
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-md bg-white/10 text-white hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh R2 đã kiểm nguồn (createSafeImage), xem đúng kích thước gốc */}
      <img src={src} alt={alt} onClick={(event) => event.stopPropagation()} className="max-h-[88vh] max-w-[95vw] rounded-md object-contain shadow-2xl" />
      {alt && <p className="mt-3 max-w-[95vw] truncate text-[13px] text-white/80">{alt}</p>}
    </div>,
    document.body,
  );
}
