import Link from "next/link";
import { CEO_PAGE_SIZE, type CeoListKind } from "@/lib/ceo/ceo-overview-model";
import type { CeoListPage } from "@/lib/ceo/ceo-queries";
import { CeoListGrid } from "@/components/ceo/ceo-list-grid";

// Bảng danh sách chung của 1 thẻ (OGS-36): mã, tên, space, PIC, Hạn, trạng thái. Bấm dòng → bản ghi gốc. Trang trên URL.
// Bảng / thẻ điện thoại: CeoListGrid (DataTable — OGS-74); phần này (server) giữ trạng thái trống + phân trang.

export function CeoListTable({ kind, data, pageHref }: { kind: CeoListKind; data: CeoListPage; pageHref: (page: number) => string }) {
  if (data.total === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center">
        <p className="text-[14px] font-medium text-slate-700">Không có bản ghi nào khớp</p>
        <p className="mt-1 text-[12px] text-slate-500">Thử đổi kỳ hoặc bỏ bớt bộ lọc Team / Khách.</p>
      </div>
    );
  }
  const dueLabel = kind === "projects" ? "Kết thúc" : "Hạn";
  const first = (data.page - 1) * CEO_PAGE_SIZE + 1;
  return (
    <div className="space-y-3">
      <CeoListGrid rows={data.rows} dueLabel={dueLabel} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-slate-600">
        <span>
          Dòng {first.toLocaleString("vi-VN")}–{(first + data.rows.length - 1).toLocaleString("vi-VN")} / {data.total.toLocaleString("vi-VN")}
        </span>
        {data.pageCount > 1 && (
          <nav aria-label="Phân trang" className="flex items-center gap-1">
            <PageLink href={data.page > 1 ? pageHref(data.page - 1) : null} label="← Trước" />
            <span className="px-2">
              Trang {data.page} / {data.pageCount}
            </span>
            <PageLink href={data.page < data.pageCount ? pageHref(data.page + 1) : null} label="Sau →" />
          </nav>
        )}
      </div>
    </div>
  );
}

function PageLink({ href, label }: { href: string | null; label: string }) {
  if (!href) return <span aria-disabled="true" className="inline-flex min-h-9 items-center rounded-md px-2.5 text-slate-400">{label}</span>;
  return (
    <Link href={href} className="inline-flex min-h-9 items-center rounded-md border border-slate-200 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50">
      {label}
    </Link>
  );
}
