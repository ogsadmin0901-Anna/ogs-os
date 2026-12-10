"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CodeReviewView } from "@/lib/agent/code-review-view";
import { safeHttpUrl } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Lưới ảnh đính kèm của khối Duyệt code — bấm để xem lớn. Tách ảnh bot chụp theo vai bot ("Ảnh UI/UX" / "Ảnh Tester"; bot không rõ vai:
// "Ảnh bot chụp") với ảnh người đính kèm ("Ảnh đính kèm").

type ReviewImage = CodeReviewView["images"][number];

function Lightbox({ image, onClose }: { image: ReviewImage; onClose: () => void }) {
  const t = useTranslations("components.spaces.codeReviewImages");
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // không đóng luôn panel việc bên dưới
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      previous?.focus(); // trả focus cho ảnh vừa bấm
    };
  }, [onClose]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={image.name} className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <button ref={closeRef} type="button" onClick={onClose} aria-label={t("dongAnh")}
        className="absolute right-4 top-4 rounded-md bg-white/90 px-3 py-1.5 text-[12px] font-medium text-slate-800 hover:bg-white">
        {t("dong")}
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đính kèm từ kho tệp, kích thước tuỳ ý */}
      <img src={safeHttpUrl(image.url)} alt={image.name} className="relative max-h-[90vh] max-w-[92vw] rounded-md object-contain shadow-2xl" />
    </div>,
    document.body,
  );
}

function ImageGrid({ title, images, onOpen }: { title: string; images: readonly ReviewImage[]; onOpen: (img: ReviewImage) => void }) {
  if (images.length === 0) return null;
  return (
    <div className="px-1 pt-1.5">
      <p className="pb-1 text-[12px] font-medium text-slate-500">{title} ({images.length})</p>
      <div className="grid grid-cols-3 gap-1.5">
        {images.map((img, i) => (
          <button key={`${i}-${img.url}`} type="button" onClick={() => onOpen(img)} title={img.name}
            className="aspect-video overflow-hidden rounded-md border border-slate-200 bg-slate-50 transition-colors hover:border-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
            {/* eslint-disable-next-line @next/next/no-img-element -- ảnh đính kèm từ kho tệp */}
            <img src={safeHttpUrl(img.url)} alt={img.name} loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function CodeReviewImages({ images }: { images: CodeReviewView["images"] }) {
  const t = useTranslations("components.spaces.codeReviewImages");
  const [open, setOpen] = useState<ReviewImage | null>(null);
  if (images.length === 0) return null;
  return (
    <>
      <ImageGrid title={t("anhUIUX")} images={images.filter((img) => img.byBot && img.botRole === "uiux")} onOpen={setOpen} />
      <ImageGrid title={t("anhTester")} images={images.filter((img) => img.byBot && img.botRole === "tester")} onOpen={setOpen} />
      <ImageGrid title={t("anhBotChup")} images={images.filter((img) => img.byBot && img.botRole === null)} onOpen={setOpen} />
      <ImageGrid title={t("anhDinhKem")} images={images.filter((img) => !img.byBot)} onOpen={setOpen} />
      {open && <Lightbox image={open} onClose={() => setOpen(null)} />}
    </>
  );
}
