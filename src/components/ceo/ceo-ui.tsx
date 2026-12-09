import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { CEO_DENIED } from "@/lib/ceo/ceo-overview-model";

// Khung chung của Tổng quan CEO (OGS-36): breadcrumb riêng (giữ kỳ + bộ lọc trên link), tiêu đề + tab, màn "Không có quyền".

export interface Crumb {
  label: string;
  href?: string;
}

/** Breadcrumb riêng của khu CEO (breadcrumb chung theo đường dẫn không mang được kỳ / bộ lọc nên ẩn ở /ceo). */
export function CeoBreadcrumb({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-[12px]">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {items.map((c, i) => (
          <li key={`${i}-${c.label}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <span aria-hidden className="text-slate-300">/</span>}
            {c.href && i < items.length - 1 ? (
              <Link href={c.href} className="truncate text-slate-500 transition-colors hover:text-slate-800">
                {c.label}
              </Link>
            ) : (
              <span aria-current={i === items.length - 1 ? "page" : undefined} className="truncate font-medium text-slate-700">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Tiêu đề + thanh tab (hiện chỉ có tab Điều hành). */
export function CeoHeader({ subtitle }: { subtitle: string }) {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Tổng quan CEO</h1>
        <p className="mt-1 text-[13px] text-slate-500">{subtitle}</p>
      </div>
      <div role="tablist" aria-label="Tổng quan CEO" className="flex gap-1 border-b border-slate-200">
        <span role="tab" aria-selected="true" className="-mb-px border-b-2 border-blue-600 px-3 pb-2 text-[13px] font-semibold text-blue-700">
          Điều hành
        </span>
      </div>
    </div>
  );
}

/** Không có quyền "Xem Tổng quan CEO" — không nạp / không hiện dữ liệu nào. */
export function CeoNoAccess() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
        <ShieldOff size={26} className="text-slate-500" aria-hidden />
      </div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900">Không có quyền truy cập</h1>
      <p className="mt-2 max-w-md text-[14px] text-slate-500">{CEO_DENIED}. Nhờ quản trị viên gán quyền qua Vai trò nếu bạn cần xem.</p>
      <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-lg border border-slate-200 bg-white px-5 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
        Về trang chủ
      </Link>
    </div>
  );
}

/** Kỳ sai trên URL → chỉ báo lỗi (thanh lọc cũng báo), không truy vấn. */
export function CeoFilterError({ message }: { message: string }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-6 text-center text-[13px] text-red-700">
      {message}. Chọn lại kỳ ở thanh lọc để xem số liệu.
    </div>
  );
}
