"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { disconnectMcpConnection, type McpConnectionView } from "@/actions/mcp-oauth";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

// Thẻ "Ứng dụng đã kết nối" của trang hồ sơ: ứng dụng (vd Claude) đang được phép làm việc trên Ogs OS dưới tên mình qua connector
// MCP (docs/MCP.md) — ngắt là ứng dụng mất quyền ngay. OGS-289: trang Hồ sơ chỉ hiện thẻ cho CEO hoặc người đang có kết nối;
// `hideWhenEmpty` (người không phải CEO) → ngắt hết thì ẩn thẻ, không hiện câu hướng dẫn kết nối (chữ kỹ thuật).

export function ConnectedAppsCard({ initial, hideWhenEmpty = false }: { initial: McpConnectionView[]; hideWhenEmpty?: boolean }) {
  const fmt = useFormat();
  const t = useTranslations("components.profile.connectedAppsCard");
  const id = useId();
  const [rows, setRows] = useState(initial);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function disconnect(row: McpConnectionView) {
    setBusyId(row.id);
    try {
      await disconnectMcpConnection(row.id);
      setRows((list) => list.filter((r) => r.id !== row.id));
      toast.success(t("daNgatKetNoi", { app: row.app }));
    } catch (err) {
      toastActionError(err, t("khongNgatDuocKetNoi"));
    } finally {
      setBusyId(null);
    }
  }

  if (hideWhenEmpty && rows.length === 0) return null;

  return (
    <section id="ung-dung-da-ket-noi" aria-labelledby={`${id}-title`} className="rounded-xl border border-slate-200/60 bg-white">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 id={`${id}-title`} className="text-[13px] font-semibold text-slate-800">{t("ungDungDaKetNoi")}</h2>
        <p className="mt-0.5 text-[12px] text-slate-500">
          {t("ungDungDuocPhepLam")}
        </p>
      </header>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-slate-500">
          {t("chuaKetNoiUngDung")}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-slate-800">
                  {row.app}
                  {row.host && <span className="ml-1.5 font-normal text-slate-500">({row.host})</span>}
                </p>
                <p className="text-[12px] text-slate-500">
                  {t("ketNoi")} <span className="tabular-nums">{fmt.date(row.connectedAt)}</span>
                  {" · "}
                  {row.lastUsedAt ? (
                    <>
                      {t("dungGanNhat")} <span className="tabular-nums">{fmt.date(row.lastUsedAt)}</span>
                    </>
                  ) : (
                    t("chuaDung")
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => disconnect(row)}
                disabled={busyId !== null}
                aria-busy={busyId === row.id || undefined}
                className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-semibold text-red-600 transition-colors hover:border-red-200 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30 disabled:opacity-60"
              >
                {busyId === row.id ? t("dangNgat") : t("ngatKetNoi")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
