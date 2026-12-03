"use client";

import { formatMinutes, vnMinuteOfDay, vnYmd, type Ymd } from "@/lib/calendar-time";
import { subjectColor } from "./calendar-colors";
import { useCalendarColorMode } from "./calendar-color-mode";
import { blockHeightPx, minutesToPx } from "./calendar-constants";
import { useNowMinute } from "./calendar-hooks";
import { useDraft, type DraftPreview, type DraftStore } from "./draft-store";

// Lớp phủ trên các cột ngày (không nhận chuột): khối nháp + vạch "bây giờ".
// Mỗi lớp tự đăng ký nguồn dữ liệu riêng → đổi nháp / sang phút mới không render lại cả lưới.

function columnBox(index: number, count: number): { left: string; width: string } {
  return { left: `${(index / count) * 100}%`, width: `${100 / count}%` };
}

/** Kéo việc vào lịch: nháp vẽ như khối thật (đặc màu loại việc, chữ trắng). */
function PreviewBlock({ preview, startMin, endMin }: { preview: DraftPreview; startMin: number; endMin: number }) {
  // Nháp kéo việc vào: chưa có màu riêng / epic → màu như khối mới sẽ có theo chế độ đang xem.
  const mode = useCalendarColorMode();
  const color = subjectColor({ type: preview.type, userId: preview.userId }, mode);
  return (
    <div
      className={`absolute inset-x-1 overflow-hidden rounded-[5px] px-1.5 py-0.5 shadow-lg ring-1 ring-white ${color.fill}`}
      style={{ top: minutesToPx(startMin), height: blockHeightPx(endMin - startMin) }}
    >
      <span className="block truncate text-[12px] font-semibold leading-4">{preview.title}</span>
      <span className="block truncate text-[11px] leading-4 tabular-nums">
        {formatMinutes(startMin)} – {formatMinutes(endMin)}
      </span>
    </div>
  );
}

/** Khối nháp khi kéo tạo / đang mở form tạo (nhạt, viền xanh) hoặc khi kéo việc vào (đặc). */
export function DraftOverlay({ store, days }: { store: DraftStore; days: Ymd[] }) {
  const draft = useDraft(store);
  if (!draft) return null;
  const index = days.indexOf(draft.day);
  if (index === -1) return null;
  const box = columnBox(index, days.length);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 z-[5]" style={box}>
      {draft.preview ? (
        <PreviewBlock preview={draft.preview} startMin={draft.startMin} endMin={draft.endMin} />
      ) : (
        <div
          className="absolute inset-x-1 overflow-hidden rounded-[5px] border-l-[3px] border-blue-600 bg-blue-500/20 px-1.5 py-0.5 shadow-sm ring-1 ring-blue-500/30"
          style={{ top: minutesToPx(draft.startMin), height: blockHeightPx(draft.endMin - draft.startMin) }}
        >
          <span className="block truncate text-[11px] font-semibold leading-4 text-blue-900">
            {formatMinutes(draft.startMin)} – {formatMinutes(draft.endMin)}
          </span>
        </div>
      )}
    </div>
  );
}

/** Vạch đỏ + chấm ở cột hôm nay theo giờ VN, cập nhật mỗi phút. */
export function NowLine({ days }: { days: Ymd[] }) {
  const now = useNowMinute();
  if (now === null) return null;
  const instant = new Date(now);
  const index = days.indexOf(vnYmd(instant));
  if (index === -1) return null;
  const box = columnBox(index, days.length);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-[16]"
      style={{ ...box, top: minutesToPx(vnMinuteOfDay(instant)) }}
    >
      <div className="relative h-0.5 -translate-y-1/2 bg-red-600">
        <span className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-red-600" />
      </div>
    </div>
  );
}
