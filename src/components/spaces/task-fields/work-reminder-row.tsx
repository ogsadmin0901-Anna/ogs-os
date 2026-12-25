"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD_LABEL_CLASS, FIELD_LABEL_WIDTH_CLASS } from "@/components/panel/panel-kit";
import { BellRing } from "lucide-react";
import { getWorkReminders, type WorkReminderView } from "@/actions/work-reminders";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

// Dòng "Nhắc hạn" của panel việc / mốc (OGS-66): người nhận · giờ nhắc (giờ VN) · trạng thái (Chờ gửi / Đã gửi · Đã đọc|Chưa đọc /
// Đã hủy). Tự tải; `refreshKey` đổi (hạn / PIC / trạng thái vừa sửa) → tải lại sau khi lần lưu kịp xong.

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; rows: WorkReminderView[] };

const RELOAD_DELAY_MS = 800;

const STATUS_TONE: Record<WorkReminderView["status"], string> = {
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  SENT: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CANCELLED: "border-slate-200 bg-slate-50 text-slate-500",
};

export function WorkReminderRow({ workItemId, refreshKey, labelWidth }: { workItemId: string; refreshKey?: string; labelWidth?: number }) {
  const t = useTranslations("components.spaces.taskFields.workReminderRow");
  const fmt = useFormat();
  const statusText = (r: WorkReminderView) =>
    r.status === "PENDING" ? t("choGui") : r.status === "CANCELLED" ? t("daHuy") : r.read ? t("daGuiDaDoc") : t("daGuiChuaDoc");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const firstLoad = useRef(true);

  useEffect(() => {
    let alive = true;
    const run = () =>
      getWorkReminders(workItemId)
        .then((rows) => alive && setLoad({ status: "ready", rows }))
        .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocNhacHan")) }));
    // Lần đầu tải ngay; các lần sau (vừa sửa hạn / PIC / trạng thái) chờ lần lưu xong.
    const timer = setTimeout(run, firstLoad.current ? 0 : RELOAD_DELAY_MS);
    firstLoad.current = false;
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [workItemId, refreshKey, t]);

  return (
    <div className="flex items-start gap-3 py-1" data-work-reminders={workItemId}>
      {/* Không truyền labelWidth (panel việc / Epic) → cùng cỡ, bề rộng nhãn với các hàng trường của panel (OGS-262); có (màn Việc của tôi)
          → nhãn 12px, rộng theo màn đó như cũ. */}
      <span className={labelWidth === undefined ? `shrink-0 pt-1 ${FIELD_LABEL_WIDTH_CLASS} ${FIELD_LABEL_CLASS}` : "shrink-0 pt-1 text-[12px] font-medium text-slate-500"}
        style={labelWidth === undefined ? undefined : { width: labelWidth }}>
        {t("nhacHan")}
      </span>
      <div className={cn("min-w-0 flex-1 text-[12px]", labelWidth === undefined && "max-md:pt-0.5 max-md:text-[16px]")}>
        {load.status === "loading" && <span className="text-slate-400">{t("dangTai")}</span>}
        {load.status === "error" && <span className="text-rose-700">{load.message}</span>}
        {load.status === "ready" && load.rows.length === 0 && (
          <span className="text-slate-400">{t("chuaCoNhacCoHan")}</span>
        )}
        {load.status === "ready" && load.rows.length > 0 && (
          <ul className="space-y-1">
            {load.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <BellRing size={12} className="shrink-0 text-slate-400" aria-hidden />
                <span className="font-medium text-slate-700">{r.recipientName}</span>
                <span className="text-slate-500">{fmt.dateTime(r.remindAt)}</span>
                <span className={cn("rounded-full border px-1.5 py-px text-[11px] font-medium", STATUS_TONE[r.status])}>{statusText(r)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
