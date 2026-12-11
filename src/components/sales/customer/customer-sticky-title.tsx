"use client";

import { useEffect, useState } from "react";
import { CARD } from "@/components/sales/customer/customer-ui";

// OGS-142 (góp ý Anna, mobile): cuộn xuống thì đầu thẻ khách trôi khỏi màn, tên khách bị thanh trên che / cắt. Khi đầu thẻ (id
// `targetId`) đã cuộn khỏi mép trên vùng cuộn, hiện 1 dải gọn dính trên cùng: tên khách (xuống dòng, không cắt) + mã KH. Dải cao 0
// khi ẩn → không đẩy nội dung. Cuộn lên thấy lại đầu thẻ → dải ẩn.

export function CustomerStickyTitle({ targetId, name, code }: { targetId: string; name: string; code: string | null }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target || typeof IntersectionObserver === "undefined") return;
    const root = document.getElementById("app-main");
    const io = new IntersectionObserver(
      ([entry]) => {
        const top = entry.rootBounds?.top ?? 0;
        setShown(!entry.isIntersecting && entry.boundingClientRect.top < top);
      },
      { root, threshold: 0 },
    );
    io.observe(target);
    return () => io.disconnect();
  }, [targetId]);

  return (
    <div className="pointer-events-none sticky top-0 z-30 h-0" aria-hidden={!shown}>
      {shown && (
        <div className={`${CARD} pointer-events-auto flex items-baseline gap-2 px-4 py-2 shadow-md`}>
          <span className="min-w-0 flex-1 break-words text-[15px] font-bold leading-5 text-slate-900">{name}</span>
          {code && <span className="shrink-0 font-mono text-[12px] font-semibold text-slate-500">{code}</span>}
        </div>
      )}
    </div>
  );
}
