"use client";

import { useState, useRef, type Ref } from "react";

interface TooltipIconProps {
  label: string;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  position?: "top" | "bottom";
  /** Ẩn tooltip (vd khi popup của nút đang mở — tooltip không đè lên popup). */
  tooltipHidden?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  /** aria-expanded / aria-haspopup cho nút mở popup. */
  expanded?: boolean;
  hasPopup?: "menu" | "listbox" | "dialog";
}

export function TooltipIcon({ label, children, onClick, className = "", position = "bottom", tooltipHidden = false, buttonRef, expanded, hasPopup }: TooltipIconProps) {
  const [show, setShow] = useState(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  function handleEnter() {
    timeoutRef.current = setTimeout(() => setShow(true), 200);
  }

  function handleLeave() {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setShow(false);
  }

  return (
    <div className="relative" onMouseEnter={handleEnter} onMouseLeave={handleLeave}>
      <button ref={buttonRef} onClick={onClick} className={className} aria-label={label}
        aria-expanded={hasPopup ? expanded ?? false : undefined} aria-haspopup={hasPopup}>
        {children}
      </button>
      {show && !tooltipHidden && (
        <div className={`absolute left-1/2 -translate-x-1/2 z-50 whitespace-nowrap rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-white shadow-lg pointer-events-none normal-case tracking-normal ${
          position === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5"
        }`}>
          {label}
          <div className={`absolute left-1/2 -translate-x-1/2 border-4 border-transparent ${
            position === "bottom" ? "-top-2 border-b-slate-800" : "-bottom-2 border-t-slate-800"
          }`} />
        </div>
      )}
    </div>
  );
}
