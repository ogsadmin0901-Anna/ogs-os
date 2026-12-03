import { File, FileArchive, FileSpreadsheet, FileText, Film, Image as ImageIcon, Presentation, type LucideIcon } from "lucide-react";
import { fileExtension } from "@/lib/chat-attachments";
import { cn } from "@/lib/utils";

// Biểu tượng + màu theo loại tệp (chip tệp trong tin, khay chờ gửi). Màu mang nghĩa: đỏ = PDF, xanh dương = Word,
// xanh lá = bảng tính, cam = trình chiếu, hổ phách = nén, xám = văn bản thường.

interface FileVisual {
  icon: LucideIcon;
  /** Nền + chữ của ô biểu tượng. */
  tone: string;
  label: string;
}

const VISUALS: Readonly<Record<string, FileVisual>> = {
  pdf: { icon: FileText, tone: "bg-red-50 text-red-600 ring-red-100", label: "PDF" },
  doc: { icon: FileText, tone: "bg-blue-50 text-blue-600 ring-blue-100", label: "Word" },
  docx: { icon: FileText, tone: "bg-blue-50 text-blue-600 ring-blue-100", label: "Word" },
  odt: { icon: FileText, tone: "bg-blue-50 text-blue-600 ring-blue-100", label: "Văn bản" },
  xls: { icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600 ring-emerald-100", label: "Excel" },
  xlsx: { icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600 ring-emerald-100", label: "Excel" },
  ods: { icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600 ring-emerald-100", label: "Bảng tính" },
  csv: { icon: FileSpreadsheet, tone: "bg-emerald-50 text-emerald-600 ring-emerald-100", label: "CSV" },
  ppt: { icon: Presentation, tone: "bg-orange-50 text-orange-600 ring-orange-100", label: "PowerPoint" },
  pptx: { icon: Presentation, tone: "bg-orange-50 text-orange-600 ring-orange-100", label: "PowerPoint" },
  odp: { icon: Presentation, tone: "bg-orange-50 text-orange-600 ring-orange-100", label: "Trình chiếu" },
  zip: { icon: FileArchive, tone: "bg-amber-50 text-amber-700 ring-amber-100", label: "ZIP" },
  txt: { icon: FileText, tone: "bg-slate-100 text-slate-600 ring-slate-200", label: "Văn bản" },
};

const IMAGE_VISUAL: FileVisual = { icon: ImageIcon, tone: "bg-sky-50 text-sky-600 ring-sky-100", label: "Ảnh" };
const VIDEO_VISUAL: FileVisual = { icon: Film, tone: "bg-violet-50 text-violet-600 ring-violet-100", label: "Video" };
const DEFAULT_VISUAL: FileVisual = { icon: File, tone: "bg-slate-100 text-slate-600 ring-slate-200", label: "Tệp" };

export function fileVisual(fileName: string, mimeType?: string): FileVisual {
  const byExt = VISUALS[fileExtension(fileName)];
  if (byExt) return byExt;
  if (mimeType?.startsWith("image/")) return IMAGE_VISUAL;
  if (mimeType?.startsWith("video/")) return VIDEO_VISUAL;
  return DEFAULT_VISUAL;
}

/** Ô biểu tượng loại tệp (bo góc, nền nhạt theo loại). */
export function FileTypeBadge({ fileName, mimeType, className }: { fileName: string; mimeType?: string; className?: string }) {
  const { icon: Icon, tone } = fileVisual(fileName, mimeType);
  return (
    <span className={cn("flex shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", tone, className ?? "size-9")}>
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}
