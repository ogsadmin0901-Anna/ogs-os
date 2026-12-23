"use client";

import { useState, type CSSProperties } from "react";
import { Download, Film, ImageOff } from "lucide-react";
import { chatAttachmentUrl, formatFileSize, type ChatAttachmentView } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";
import { AttachmentLightbox, downloadHref, viewSrc } from "./attachment-lightbox";
import { FileTypeBadge, fileVisual } from "./file-visuals";
import { useTranslations } from "next-intl";

// Tệp trong 1 tin nhắn: lưới ảnh (1–4 ô, "+N"), video phát tại chỗ, chip tệp (biểu tượng theo loại, tên, dung lượng, tải về).
// Bấm ảnh → lightbox. Tin lạc quan dùng object URL cục bộ; tin thật đi qua route kiểm quyền /api/chat/attachments/<id>.

const GRID_MAX = 4;
/** Ảnh đơn: rộng tối đa / cao tối đa (px) — giữ đúng tỉ lệ khi biết kích thước. */
const SINGLE_MAX_W = 360;
const SINGLE_MAX_H = 320;
const SINGLE_MIN_W = 120;

const isLocal = (a: ChatAttachmentView) => a.id.startsWith("local-");

function formatDuration(sec: number | null): string | null {
  if (sec === null || !Number.isFinite(sec)) return null;
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/** Khung ảnh đơn theo tỉ lệ thật (không giật layout khi ảnh tải xong). */
function singleBox(img: ChatAttachmentView): CSSProperties | undefined {
  if (!img.width || !img.height) return undefined;
  const width = Math.max(SINGLE_MIN_W, Math.min(SINGLE_MAX_W, img.width, (SINGLE_MAX_H * img.width) / img.height));
  return { width, aspectRatio: `${img.width} / ${img.height}` };
}

function BrokenImage({ img, className, style }: { img: ChatAttachmentView; className?: string; style?: CSSProperties }) {
  const t = useTranslations("components.chat.attachments.messageAttachments");
  return (
    <a
      href={downloadHref(img)}
      download={img.fileName}
      className={cn("flex flex-col items-center justify-center gap-1 bg-slate-100 p-2 text-center text-slate-500 hover:bg-slate-200/70", className)}
      style={style}
      title={t("trinhDuyetKhongXemTruoc", { fileName: img.fileName })}
    >
      <ImageOff className="size-5" aria-hidden />
      <span className="line-clamp-2 break-all text-[11px] font-medium">{img.fileName}</span>
    </a>
  );
}

interface ImageTileProps {
  img: ChatAttachmentView;
  className?: string;
  style?: CSSProperties;
  overlay?: string | null;
  single?: boolean;
  onOpen: () => void;
}

function ImageTile({ img, className, style, overlay, single, onOpen }: ImageTileProps) {
  const t = useTranslations("components.chat.attachments.messageAttachments");
  const [broken, setBroken] = useState(false);
  if (broken) return <BrokenImage img={img} className={cn(className, single && "size-40 rounded-xl")} style={style} />;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("xemAnh", { fileName: img.fileName })}
      className={cn(
        "group/img relative block overflow-hidden bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1",
        className,
      )}
      style={style}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- route kiểm quyền → link R2 ký ngắn hạn, không qua next/image. */}
      <img
        src={viewSrc(img)}
        alt={img.fileName}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(true)}
        className={cn(
          "transition-transform duration-300 ease-out motion-safe:group-hover/img:scale-[1.03]",
          single && !style ? "block max-h-80 w-auto max-w-full" : "size-full object-cover",
        )}
      />
      {overlay && (
        <span className="absolute inset-0 flex items-center justify-center bg-slate-900/55 text-[22px] font-semibold tracking-tight text-white">
          {overlay}
        </span>
      )}
    </button>
  );
}

function ImageGrid({ images, onOpen }: { images: ChatAttachmentView[]; onOpen: (index: number) => void }) {
  if (images.length === 1) {
    const box = singleBox(images[0]);
    return (
      <ImageTile
        img={images[0]}
        single
        style={box}
        className="max-w-full rounded-xl border border-slate-200/80"
        onOpen={() => onOpen(0)}
      />
    );
  }
  const shown = images.slice(0, GRID_MAX);
  const extra = images.length - shown.length;
  return (
    <div className="grid w-full max-w-[22rem] grid-cols-2 gap-1 overflow-hidden rounded-xl border border-slate-200/80">
      {shown.map((img, i) => (
        <ImageTile
          key={img.id}
          img={img}
          className={images.length === 3 && i === 0 ? "col-span-2 aspect-[2/1]" : "aspect-square"}
          overlay={i === GRID_MAX - 1 && extra > 0 ? `+${extra}` : null}
          onOpen={() => onOpen(i)}
        />
      ))}
    </div>
  );
}

function VideoAttachment({ video }: { video: ChatAttachmentView }) {
  const t = useTranslations("components.chat.attachments.messageAttachments");
  const duration = formatDuration(video.durationSec);
  const ratio = video.width && video.height ? `${video.width} / ${video.height}` : "16 / 9";
  return (
    <figure className="w-full max-w-[26rem] overflow-hidden rounded-xl border border-slate-200 bg-white">
      <video
        controls
        preload="metadata"
        playsInline
        src={viewSrc(video)}
        aria-label={video.fileName}
        className="block max-h-80 w-full bg-slate-950"
        style={{ aspectRatio: ratio }}
      />
      <figcaption className="flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-slate-500">
        <Film className="size-3.5 shrink-0 text-violet-500" aria-hidden />
        <span className="min-w-0 flex-1 truncate font-medium text-slate-700" title={video.fileName}>
          {video.fileName}
        </span>
        <span className="shrink-0 tabular-nums">{[duration, formatFileSize(video.fileSize)].filter(Boolean).join(" · ")}</span>
        {!isLocal(video) && (
          <a href={downloadHref(video)} download={video.fileName} className="shrink-0 rounded p-0.5 hover:bg-slate-100 hover:text-slate-800" aria-label={t("tai", { fileName: video.fileName })}>
            <Download className="size-3.5" />
          </a>
        )}
      </figcaption>
    </figure>
  );
}

function FileChip({ file }: { file: ChatAttachmentView }) {
  const tFileVisuals = useTranslations("components.chat.attachments.fileVisuals");
  const t = useTranslations("components.chat.attachments.messageAttachments");
  const local = isLocal(file);
  const meta = `${fileVisual(tFileVisuals, file.fileName, file.mimeType).label} · ${formatFileSize(file.fileSize)}`;
  const body = (
    <>
      <span className="block truncate text-[13px] font-medium text-slate-800 group-hover/file:text-blue-700">{file.fileName}</span>
      <span className="block text-[11px] text-slate-500">{local ? t("dangGui", { meta }) : meta}</span>
    </>
  );
  return (
    <div
      className="group/file flex w-full max-w-[22rem] items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2 pr-1.5 transition-colors hover:border-slate-300 hover:bg-slate-50"
      data-testid="chat-file-chip"
    >
      <FileTypeBadge fileName={file.fileName} mimeType={file.mimeType} />
      {local ? (
        <span className="min-w-0 flex-1">{body}</span>
      ) : (
        <a href={chatAttachmentUrl(file.id)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 focus:outline-none" title={t("mo", { fileName: file.fileName })}>
          {body}
        </a>
      )}
      {!local && (
        <a
          href={downloadHref(file)}
          download={file.fileName}
          aria-label={t("tai", { fileName: file.fileName })}
          title={t("taiVe")}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white hover:text-slate-700 hover:shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-200"
        >
          <Download className="size-4" />
        </a>
      )}
    </div>
  );
}

/** Tệp đính kèm của 1 tin (không render gì khi không có). */
/** `align="end"`: tệp canh phải — bong bóng của mình trong chat riêng (OGS-225). Mặc định canh trái như cũ. */
export function MessageAttachments({ attachments, align = "start" }: { attachments?: ChatAttachmentView[]; align?: "start" | "end" }) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  if (!attachments || attachments.length === 0) return null;
  const images = attachments.filter((a) => a.kind === "IMAGE");
  const videos = attachments.filter((a) => a.kind === "VIDEO");
  const files = attachments.filter((a) => a.kind === "FILE");
  return (
    <div className={cn("mt-1.5 flex flex-col gap-1.5", align === "end" ? "items-end" : "items-start")} data-testid="chat-attachments">
      {images.length > 0 && <ImageGrid images={images} onOpen={setLightboxIndex} />}
      {videos.map((v) => (
        <VideoAttachment key={v.id} video={v} />
      ))}
      {files.map((f) => (
        <FileChip key={f.id} file={f} />
      ))}
      {lightboxIndex !== null && images.length > 0 && (
        <AttachmentLightbox
          images={images}
          index={Math.min(lightboxIndex, images.length - 1)}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}
