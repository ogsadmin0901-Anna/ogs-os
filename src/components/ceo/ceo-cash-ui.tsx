import type { ReactNode } from "react";
import { MoneyText } from "@/components/os/os-ui";
import { KeepTogether } from "@/components/os/keep-together";
import { kpiFitFontSize } from "@/lib/kpi-fit-model";
import { cn } from "@/lib/utils";

// Mảnh giao diện của tab «Dòng tiền & Công nợ» dựng theo CSS mockup Anna 28/12 (OGS-361 — giá trị nguyên văn ở spec «Yêu cầu gốc»): thẻ,
// thẻ số, thanh ngang, bảng, pill, số tiền tự giảm cỡ chữ khi dài. File thường (không "use client") để cả phần máy chủ lẫn phần chạy trên
// máy dùng được. Tiền luôn đủ chữ số (không rút gọn «tỷ / tr»).

/** Màu của mockup (CSS chung + Tab 3). */
export const CASH_MOCK = {
  ink: "#172b25",
  muted: "#667a70",
  line: "#dce5dc",
  green: "#3b795e",
  balance: "#35754f",
  receivable: "#a96d25",
  spent: "#c8a96a",
  orange: "#c88c40",
  red: "#a84839",
  track: "#e7eee4",
} as const;

/** Thẻ chung của mockup: nền trắng, viền #dce5dc, bo 16px, padding 20px (≤700px: 13px), bóng nhẹ. */
export const mockCard = "min-w-0 rounded-[16px] border border-[#dce5dc] bg-white p-5 text-[#172b25] shadow-[0_4px_18px_#203e3010] max-[700px]:p-[13px]";

/** Lưới hàng 2 / hàng 3 của mockup: 1.7fr : 1fr, gap 14px; ≤1100px 1 cột. */
export const mockRow = "grid grid-cols-1 gap-[14px] min-[1101px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]";

/** Bảng của mockup: chữ 14px; th 12px chữ hoa nền #f6f8f5 màu #697c71; td padding 12px, viền dưới #e8eee6; hover dòng #f7faf5. */
export const mockTable = {
  table: "w-full border-collapse text-[14px] text-[#172b25]",
  th: "whitespace-nowrap bg-[#f6f8f5] px-3 py-[11px] text-left text-[12px] font-semibold uppercase tracking-[0.02em] text-[#697c71]",
  td: "border-b border-[#e8eee6] p-3 align-middle",
  tr: "hover:bg-[#f7faf5]",
  num: "text-right tabular-nums whitespace-nowrap",
} as const;

/** Thẻ có tiêu đề 17px + dòng phụ 13px; `action` = nút góc phải. */
export function MockCard({
  id,
  title,
  sub,
  action,
  className,
  children,
  attrs,
}: {
  id?: string;
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
  attrs?: Record<string, string>;
}) {
  return (
    <section id={id} className={cn(mockCard, className)} aria-label={title} {...attrs}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold tracking-[-0.3px] text-[#172b25]">{title}</h3>
          {sub && <p className="mt-0.5 text-[13px] text-[#667a70]">{sub}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * Số tiền đủ chữ số, KHÔNG cắt / không rút gọn: cỡ chữ tự giảm theo bề ngang khung (`@container` gần nhất) và độ dài chuỗi, trong khoảng
 * [min, max] px. Nơi đặt phải có lớp `@container`.
 */
export function FitMoney({ value, max, min, className }: { value: string; max: number; min: number; className?: string }) {
  // ~0,6em mỗi ký tự số (tabular-nums, đậm); "₫" nhỏ 0,6em nên chuỗi thật hẹp hơn một chút.
  const per = (value.length * 0.6).toFixed(2);
  return (
    <span className={cn("block whitespace-nowrap tabular-nums", className)} style={{ fontSize: `clamp(${min}px, calc(100cqi / ${per}), ${max}px)` }}>
      <MoneyText value={value} />
    </span>
  );
}

/** Chữ xám thay số khi không có nguồn ("Chưa có dữ liệu") hoặc lỗi — không bao giờ ghi 0. */
export function MockMissing({ children, big }: { children: ReactNode; big?: boolean }) {
  return <span className={cn("font-medium text-[#667a70]", big ? "text-[17px]" : "text-[13px]")}>{children}</span>;
}

/** OGS-442: cỡ số thiết kế 31px; lưới thẻ bọc trong KpiFitGroup co chữ cả nhóm khi số dài (giữ số cột). */
const MOCK_STAT_FONT = { fontSize: kpiFitFontSize("31px") };

/**
 * Thẻ số của mockup: nền trắng, viền #dce5dc, bo 14px, padding 16px (≤700px: 13px); nhãn 13px đậm 650; số đậm 760; dòng nhỏ 12px.
 * OGS-442: số tiền luôn 1 dòng (data-kpi-fit) — lưới chứa thẻ PHẢI là <KpiFitGroup> để số dài co chữ cho vừa ô; dòng nhỏ giữ cụm
 * "số + đơn vị" liền nhau.
 */
export function MockStat({
  label,
  value,
  small,
  color,
  chip,
  attrs,
}: {
  label: string;
  /** Chuỗi tiền → số 1 dòng, co chữ theo nhóm; node → hiện nguyên (vd «Chưa có dữ liệu»). */
  value: string | ReactNode;
  small?: ReactNode;
  color?: string;
  chip?: string;
  attrs?: Record<string, string>;
}) {
  return (
    <div className="@container min-w-0 rounded-[14px] border border-[#dce5dc] bg-white p-4 text-[#172b25] max-[700px]:p-[13px]" {...attrs}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-[650] text-[#667a70]">{label}</span>
        {chip && <span className="shrink-0 rounded-full bg-[#f6f8f5] px-2 py-0.5 text-[11px] font-semibold text-[#697c71]">{chip}</span>}
      </div>
      <div className="mt-1.5 font-[760] leading-tight" style={color ? { color } : undefined}>
        {typeof value === "string" ? (
          <div className="whitespace-nowrap tabular-nums" style={MOCK_STAT_FONT} data-kpi-fit="">
            <MoneyText value={value} />
          </div>
        ) : (
          value
        )}
      </div>
      {small && (
        <small className="mt-1 block text-[12px] text-[#667a70]">
          <KeepTogether>{small}</KeepTogether>
        </small>
      )}
    </div>
  );
}

/** 1 dòng thanh ngang của mockup: tên trái, số phải (14px), rãnh cao 10px nền #e7eee4 bo 6px. */
export function MockBar({ label, value, ratio, color, attrs }: { label: string; value: ReactNode; ratio: number; color: string; attrs?: Record<string, string> }) {
  return (
    <li className="space-y-1.5" {...attrs}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[14px]">
        <span className="min-w-0 text-[#172b25]">{label}</span>
        <b className="ml-auto whitespace-nowrap text-right font-semibold tabular-nums text-[#172b25]">{value}</b>
      </div>
      <div className="h-[10px] overflow-hidden rounded-[6px] bg-[#e7eee4]" aria-hidden>
        <i className="block h-full rounded-[6px]" style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, background: color }} />
      </div>
    </li>
  );
}

/** Pill trạng thái của bảng Công nợ theo khách: «Theo dõi» (xanh) / «Cần rà» (cam). */
export function MockPill({ tone, children }: { tone: "watch" | "review"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold",
        tone === "review" ? "bg-[#fff0d9] text-[#94601b]" : "bg-[#e8f0e4] text-[#456c49]",
      )}
    >
      {children}
    </span>
  );
}

/** Nút nhỏ viền xanh nhạt (Xem, Nguồn dữ liệu). */
export const mockButton =
  "inline-flex h-8 items-center whitespace-nowrap rounded-[9px] border border-[#dce5dc] bg-white px-3 text-[13px] font-semibold text-[#172b25] hover:bg-[#f7faf5]";

/** Câu báo lỗi trong khối (nguồn null). */
export function MockBlockError({ text }: { text: string }) {
  return (
    <p role="alert" data-screen-state="error" className="py-6 text-center text-[13px] text-[#a84839]">
      {text}
    </p>
  );
}

/** Khối trống. */
export function MockEmpty({ text }: { text: string }) {
  return (
    <p data-screen-state="empty" className="py-6 text-center text-[13px] text-[#667a70]">
      {text}
    </p>
  );
}
