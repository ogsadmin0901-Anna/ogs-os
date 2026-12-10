"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  MAX_ZOOM,
  MIN_ZOOM,
  centeredOffset,
  clampOffset,
  displayScale,
  encodeAvatar,
  zoomAroundCenter,
  type CropGeometry,
  type CropOffset,
  type EncodedAvatar,
} from "@/lib/avatar-image";
import { useTranslations } from "next-intl";

/** Cạnh khung cắt (px CSS) — vừa màn hình 320px trừ lề dialog. */
const VIEWPORT_PX = 264;
const ZOOM_STEP = 0.1;
const NUDGE_PX = 8;
const NUDGE_FAST_PX = 32;

interface AvatarCropDialogProps {
  image: HTMLImageElement;
  /** Đang tải lên → khoá nút + Esc / backdrop. */
  busy: boolean;
  onCancel: () => void;
  onConfirm: (avatar: EncodedAvatar) => void;
}

/** Hộp cắt ảnh đại diện: kéo (chuột / chạm / phím mũi tên) để căn, thanh trượt để phóng to; xem trước khung tròn. */
export function AvatarCropDialog({ image, busy, onCancel, onConfirm }: AvatarCropDialogProps) {
  const t = useTranslations("components.profile.avatarCropDialog");
  const titleId = useId();
  const zoomId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const geometry: CropGeometry = { naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, viewport: VIEWPORT_PX, zoom };
  const [offset, setOffset] = useState<CropOffset>(() => centeredOffset({ ...geometry, zoom: MIN_ZOOM }));
  const [encoding, setEncoding] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; y: number; origin: CropOffset } | null>(null);
  const locked = busy || encoding;

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || locked) return;
      e.preventDefault();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [locked, onCancel]);

  function changeZoom(next: number) {
    const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
    setOffset(zoomAroundCenter(geometry, offset, clamped));
    setZoom(clamped);
  }

  function moveBy(dx: number, dy: number) {
    setOffset(clampOffset(geometry, { x: offset.x + dx, y: offset.y + dy }));
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, origin: offset };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    setOffset(clampOffset(geometry, { x: d.origin.x + e.clientX - d.x, y: d.origin.y + e.clientY - d.y }));
  }

  function onCropKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? NUDGE_FAST_PX : NUDGE_PX;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) moveBy(...moves[e.key]);
    else if (e.key === "+" || e.key === "=") changeZoom(zoom + ZOOM_STEP);
    else if (e.key === "-") changeZoom(zoom - ZOOM_STEP);
    else return;
    e.preventDefault();
  }

  async function handleConfirm() {
    setEncoding(true);
    try {
      onConfirm(await encodeAvatar(image, geometry, offset));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("khongXuLyDuocAnh"));
    } finally {
      setEncoding(false);
    }
  }

  const scale = displayScale(geometry);

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/30" onClick={locked ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative w-full max-w-[360px] rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 id={titleId} className="text-[15px] font-semibold text-slate-900">{t("catAnhDaiDien")}</h2>
          <button type="button" onClick={onCancel} disabled={locked} aria-label={t("dong")}
            className="flex size-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        </div>

        <div className="flex flex-col items-center gap-4 px-5 py-5">
          <div
            role="group"
            tabIndex={0}
            aria-label={t("vungCatAnhKeoHoac")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            onKeyDown={onCropKeyDown}
            data-testid="avatar-crop-area"
            className="relative cursor-grab touch-none overflow-hidden rounded-lg bg-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 active:cursor-grabbing"
            style={{ width: VIEWPORT_PX, height: VIEWPORT_PX }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- object URL cục bộ của ảnh đang cắt */}
            <img
              src={image.src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-0 top-0 max-w-none select-none"
              style={{
                width: image.naturalWidth * scale,
                height: image.naturalHeight * scale,
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              }}
            />
            {/* Xem trước khung tròn: phần ngoài vòng tối đi (ảnh lưu vẫn là hình vuông đầy đủ). */}
            <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_9999px_rgba(15,23,42,0.55)] ring-2 ring-white/80" />
          </div>

          <div className="flex w-full items-center gap-2.5">
            <button type="button" onClick={() => changeZoom(zoom - ZOOM_STEP)} disabled={locked || zoom <= MIN_ZOOM} aria-label={t("thuNho")}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3.5 8h9" /></svg>
            </button>
            <label htmlFor={zoomId} className="sr-only">{t("thuPhongAnh")}</label>
            <input id={zoomId} type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={zoom} disabled={locked}
              onChange={(e) => changeZoom(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-blue-600" />
            <button type="button" onClick={() => changeZoom(zoom + ZOOM_STEP)} disabled={locked || zoom >= MAX_ZOOM} aria-label={t("phongTo")}
              className="flex size-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M3.5 8h9M8 3.5v9" /></svg>
            </button>
          </div>
          <p className="text-center text-[12px] text-slate-500">{t("keoAnhDeCanChinh")}</p>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={locked}>{t("huy")}</Button>
          <Button type="button" size="sm" onClick={handleConfirm} disabled={locked} aria-busy={locked || undefined}
            className="bg-blue-600 text-white hover:bg-blue-700">
            {busy ? t("dangTaiLen") : encoding ? t("dangXuLy") : t("luuAnh")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
