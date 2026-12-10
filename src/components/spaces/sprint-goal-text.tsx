"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

/**
 * Sprint goal text — clamped to 2 lines, wraps (even long unbroken tokens), never widens its
 * container. "Xem thêm" only appears when the text actually overflows; full text also in `title`.
 */
export function SprintGoalText({ goal, className = "", textClassName = "text-[12px] leading-[18px]" }: {
  goal: string;
  className?: string;
  textClassName?: string;
}) {
  const tr = useTranslations("components.spaces.sprintGoalText");
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const el = textRef.current;
    // Only measure while clamped — expanded text never overflows, keep the toggle visible.
    if (!el || expanded) return;
    let active = true;
    const measure = () => { if (active) setOverflowing(el.scrollHeight > el.clientHeight + 1); };
    measure();
    // Width changes re-measure; a late web-font swap reflows text without resizing the clamped box.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    document.fonts?.ready.then(measure).catch(() => {});
    return () => { active = false; observer.disconnect(); };
  }, [goal, expanded]);

  return (
    <div className={`min-w-0 ${className}`}>
      <p ref={textRef} title={expanded ? undefined : goal}
        className={`whitespace-pre-line text-slate-500 [overflow-wrap:anywhere] ${textClassName} ${expanded ? "" : "line-clamp-2"}`}>
        {goal}
      </p>
      {(overflowing || expanded) && (
        <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
          className="mt-0.5 rounded-sm text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-300">
          {expanded ? tr("showLess") : tr("showMore")}
        </button>
      )}
    </div>
  );
}
