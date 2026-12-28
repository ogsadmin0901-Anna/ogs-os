"use client";

import Link from "next/link";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { TrashList } from "@/actions/trash";
import { useFormat } from "@/components/i18n/use-format";
import { ScreenEmpty } from "@/components/screen-state";
import { RestoreButton } from "@/components/trash/restore-button";

// OGS-374 — bảng của trang Đã xoá: Mã · Tên · Space · Người xoá · Lúc xoá · Khôi phục. Trống → "Chưa có mục nào đã xoá". Tên mở link chi
// tiết (CEO thấy dải "Đã xoá" + nút Khôi phục ở đó).

function detailHref(tab: TrashList["tab"], spaceId: string | null, id: string): string | null {
  if (!spaceId) return null;
  return tab === "task" ? `/spaces/${spaceId}/work-items/${id}` : `/spaces/${spaceId}/projects/${id}`;
}

export function TrashTable({ list }: { list: TrashList }) {
  const t = useTranslations("components.trash");
  const fmt = useFormat();
  if (list.rows.length === 0) return <ScreenEmpty title={t("trong")} icon={<Trash2 size={22} />} />;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table data-trash-table={list.tab} className="w-full min-w-[720px] text-left text-[13px]">
        <thead className="bg-slate-50 text-[12px] font-semibold text-slate-600">
          <tr>
            <th scope="col" className="px-3 py-2">{t("cot.ma")}</th>
            <th scope="col" className="px-3 py-2">{t("cot.ten")}</th>
            <th scope="col" className="px-3 py-2">{t("cot.space")}</th>
            <th scope="col" className="px-3 py-2">{t("cot.nguoiXoa")}</th>
            <th scope="col" className="px-3 py-2">{t("cot.lucXoa")}</th>
            <th scope="col" className="px-3 py-2 text-right">
              <span className="sr-only">{t("khoiPhuc")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {list.rows.map((row) => {
            const href = detailHref(list.tab, row.spaceId, row.id);
            return (
              <tr key={row.id} data-trash-row={row.id} className="align-middle">
                <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] text-slate-500">{row.code ?? "—"}</td>
                <td className="max-w-[360px] px-3 py-2">
                  {href ? (
                    <Link href={href} className="break-words font-medium text-slate-900 hover:text-blue-700 hover:underline">
                      {row.title}
                    </Link>
                  ) : (
                    <span className="break-words font-medium text-slate-900">{row.title}</span>
                  )}
                  {row.blockedReason && <span className="mt-0.5 block text-[12px] text-amber-700">{row.blockedReason}</span>}
                </td>
                <td className="px-3 py-2 text-slate-600">{row.spaceName ?? "—"}</td>
                <td className="px-3 py-2 text-slate-600">{row.deletedByName ?? t("khongRo")}</td>
                <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fmt.dateTime(row.deletedAt)}</td>
                <td className="px-3 py-2 text-right">
                  <RestoreButton kind={list.tab} id={row.id} code={row.code} title={row.title} blockedReason={row.blockedReason} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {list.truncated && <p className="border-t border-slate-100 px-3 py-2 text-[12px] text-slate-500">{t("chiHienMoiNhat")}</p>}
    </div>
  );
}
