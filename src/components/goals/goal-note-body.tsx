"use client";

import { useEffect, useId, useRef, useState } from "react";
import { NOTE_FOCUS_RING } from "@/components/goals/goal-note-kinds";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

/** Khớp class `line-clamp-4` bên dưới. */
const CLAMP_LINES = 4;

/**
 * Nội dung learning / rủi ro / quyết định: giữ xuống dòng, gập còn 4 dòng khi dài
 * (VD log "Weekly dd/mm/yyyy" đã chuyển đổi) kèm nút "Xem thêm / Thu gọn".
 * Đo tràn thật bằng ResizeObserver → chỉ hiện nút khi chữ thực sự bị cắt ở độ rộng hiện tại.
 */
export function GoalNoteBody({ text, muted = false }: { text: string; muted?: boolean }) {
  const t = useTranslations("components.goals.goalNoteBody");
  const bodyId = useId();
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  // > 4 dòng thật thì chắc chắn bị gập → hiện nút ngay từ SSR (đỡ nhảy layout); còn lại để ResizeObserver đo.
  const [overflowing, setOverflowing] = useState(() => text.split("\n").length > CLAMP_LINES);

  useEffect(() => {
    const el = ref.current;
    // Đang mở rộng → giữ nguyên kết quả đo lúc gập (để còn nút "Thu gọn").
    if (!el || expanded) return;
    const measure = () => setOverflowing(el.scrollHeight - el.clientHeight > 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="mt-1">
      <p
        id={bodyId}
        ref={ref}
        className={cn(
          "whitespace-pre-wrap break-words text-[13px] leading-5",
          muted ? "text-slate-600" : "text-slate-700",
          !expanded && "line-clamp-4",
        )}
      >
        {text}
      </p>
      {(overflowing || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded((v) => !v)}
          className={cn("mt-1 rounded-sm text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline", NOTE_FOCUS_RING)}
        >
          {expanded ? t("thuGon") : t("xemThem")}
        </button>
      )}
    </div>
  );
}
