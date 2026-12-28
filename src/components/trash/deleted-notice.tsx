"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { RestoreButton } from "@/components/trash/restore-button";
import { trashTabHref } from "@/lib/trash/trash-model";
import type { DeletedNotice } from "@/lib/trash/trash-server";

// OGS-374 — mở link của Task / Project đã xoá: CEO thấy dải "Đã xoá" (mã, tên, space, người xoá, lúc xoá) + nút Khôi phục. Người khác thấy
// trang không tìm thấy (trang tự quyết — component này chỉ nhận dữ liệu khi người xem là CEO).

export function DeletedNoticeView({ notice }: { notice: DeletedNotice }) {
  const t = useTranslations("components.trash");
  const fmt = useFormat();
  const router = useRouter();
  return (
    <section data-deleted-notice={notice.kind} className="space-y-4">
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-[12px] font-semibold text-white">
          <Trash2 size={13} aria-hidden />
          {t("daXoa")}
        </span>
        <p className="min-w-0 flex-1 text-[13px] text-red-900">
          {t("daXoaBoi", { name: notice.deletedByName ?? t("khongRo"), at: fmt.dateTime(notice.deletedAt) })}
        </p>
        <RestoreButton
          kind={notice.kind}
          id={notice.id}
          code={notice.code}
          title={notice.title}
          blockedReason={notice.blockedReason}
          onRestored={() => router.refresh()}
        />
      </div>
      {notice.blockedReason && <p className="text-[13px] text-slate-600">{notice.blockedReason}</p>}
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        {notice.code && <p className="font-mono text-[12px] font-semibold text-slate-500">{notice.code}</p>}
        <h1 className="mt-0.5 break-words text-[18px] font-semibold text-slate-900">{notice.title}</h1>
        {notice.spaceName && <p className="mt-1 text-[13px] text-slate-500">{t("space", { name: notice.spaceName })}</p>}
        <p className="mt-3 text-[13px] text-slate-600">{notice.kind === "task" ? t("taskAnMoTa") : t("projectAnMoTa")}</p>
        <Link href={trashTabHref(notice.kind)} className="mt-3 inline-block text-[13px] font-medium text-blue-700 hover:underline">
          {t("veTrangDaXoa")}
        </Link>
      </div>
    </section>
  );
}
