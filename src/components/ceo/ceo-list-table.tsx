import Link from "next/link";
import { CEO_PAGE_SIZE, fmtYmd, type CeoListKind } from "@/lib/ceo/ceo-overview-model";
import type { CeoListPage } from "@/lib/ceo/ceo-queries";

// Bảng danh sách chung của 1 thẻ (OGS-36): mã, tên, space, PIC, Hạn, trạng thái. Bấm dòng → bản ghi gốc. Trang trên URL.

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
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Mã</th>
              <th className="px-3 py-2">Tên</th>
              <th className="px-3 py-2">Space</th>
              <th className="px-3 py-2">PIC</th>
              <th className="px-3 py-2">{dueLabel}</th>
              <th className="px-3 py-2">Trạng thái</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] text-slate-600">
                  <Link href={r.href} className="hover:text-blue-700 hover:underline">
                    {r.code ?? "—"}
                  </Link>
                </td>
                <td className="max-w-[360px] px-3 py-2">
                  <Link href={r.href} className="line-clamp-2 font-medium text-slate-800 hover:text-blue-700 hover:underline">
                    {r.title}
                  </Link>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.spaceName}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.picName ?? <span className="text-slate-400">Chưa có</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-600">{r.due ? fmtYmd(r.due) : <span className="text-slate-400">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500">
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
  if (!href) return <span className="rounded-md px-2.5 py-1 text-slate-300">{label}</span>;
  return (
    <Link href={href} className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50">
      {label}
    </Link>
  );
}
