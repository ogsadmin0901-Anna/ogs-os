"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Inbox } from "lucide-react";
import { assignReassignItem, getReassignQueue } from "@/actions/users";
import { actionErrorMessage } from "@/lib/action-error";
import { useSessionSync } from "@/hooks/use-session-sync";
import { useFormat } from "@/components/i18n/use-format";
import { CustomSelect } from "@/components/custom-select";
import { Button } from "@/components/ui/button";
import { ScreenEmpty, ScreenError, ScreenForbidden, ScreenLoading, StaleDataNotice } from "@/components/screen-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// Hàng chờ phân công lại (OGS-168) — Nhân sự & Phân quyền → tab "Hàng chờ phân công lại". Việc / việc con của người bị khóa (chưa
// Xong / Huỷ) chờ CEO / People / Admin chọn người nhận; chọn xong thì việc đổi người làm và mục rời danh sách. Trạng thái màn theo
// mẫu screen-state (Đang tải / Trống / Lỗi / Số liệu cũ / Không có quyền).

const HEAD = "text-[12px] font-semibold uppercase tracking-wider text-slate-400";

export function ReassignQueue() {
  const t = useTranslations("components.users.reassignQueue");
  const fmt = useFormat();
  const [version, setVersion] = useState(0);
  const sync = useSessionSync(() => getReassignQueue(), [version], t("loadFailed"));
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const data = sync.data;

  async function assign(rowId: string) {
    const receiverId = picked[rowId];
    if (!receiverId) {
      toast.error(t("pickFirst"));
      return;
    }
    setBusyId(rowId);
    try {
      await assignReassignItem(rowId, receiverId);
      toast.success(t("assigned"));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("assignFailed")));
    } finally {
      setBusyId(null);
      setVersion((v) => v + 1);
    }
  }

  if (sync.forbidden !== null) return <ScreenForbidden title={t("forbiddenTitle")} message={sync.forbidden} />;
  if (!data) {
    return sync.failed && !sync.loading ? (
      <ScreenError title={t("loadFailed")} message={sync.errorMessage ?? undefined} onRetry={sync.retry} />
    ) : (
      <ScreenLoading variant="table" rows={4} label={t("loading")} />
    );
  }

  return (
    <div className="space-y-3">
      {sync.failed && sync.lastSuccessAt !== null && (
        <StaleDataNotice updatedAt={sync.lastSuccessAt} onRetry={sync.retry} retrying={sync.loading} />
      )}
      {data.rows.length === 0 ? (
        <ScreenEmpty icon={<Inbox size={22} />} title={t("emptyTitle")} hint={t("emptyHint")} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
          <Table>
            <TableHeader>
              <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
                <TableHead className={HEAD}>{t("colTask")}</TableHead>
                <TableHead className={HEAD}>{t("colOldUser")}</TableHead>
                <TableHead className={HEAD}>{t("colQueuedAt")}</TableHead>
                <TableHead className={`w-[320px] ${HEAD}`}>{t("colReceiver")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => {
                const people = data.people[row.spaceKey] ?? [];
                const busy = busyId === row.id;
                return (
                  <TableRow key={row.id} className="border-slate-100 hover:bg-slate-50/80">
                    <TableCell className="max-w-[420px]">
                      <div className="flex flex-col gap-0.5">
                        {row.href ? (
                          <Link href={row.href} className="truncate text-[13px] font-medium text-slate-800 hover:text-blue-700 hover:underline">
                            {row.title}
                          </Link>
                        ) : (
                          <span className="truncate text-[13px] font-medium text-slate-800">{row.title}</span>
                        )}
                        <span className="text-[12px] text-slate-500">
                          {[row.taskKind === "SUBTASK" ? t("subtaskOf", { code: row.code ?? "—" }) : row.code, row.spaceName]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-[13px] text-slate-600">{row.oldUser.name}</TableCell>
                    <TableCell className="text-[13px] text-slate-500">{fmt.date(row.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <CustomSelect
                            size="sm"
                            value={picked[row.id] ?? ""}
                            onChange={(value) => setPicked((p) => ({ ...p, [row.id]: value }))}
                            options={people.filter((p) => p.id !== row.oldUser.id).map((p) => ({ value: p.id, label: p.name }))}
                            placeholder={t("pickReceiver")}
                            emptyText={t("noReceiver")}
                            label={t("colReceiver")}
                            disabled={busy}
                          />
                        </div>
                        <Button
                          size="sm"
                          onClick={() => assign(row.id)}
                          disabled={busy || !picked[row.id]}
                          className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700"
                        >
                          {busy ? t("assigning") : t("assign")}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
