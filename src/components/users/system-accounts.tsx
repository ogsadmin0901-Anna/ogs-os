"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { History, KeyRound, Lock, LockOpen } from "lucide-react";
import { lockUser, unlockUser } from "@/actions/users";
import { getUserAuditHistory } from "@/actions/audit-history";
import { AuditHistory } from "@/components/audit/audit-history";
import { HrModal } from "@/components/hr/hr-ui";
import { useFormat } from "@/components/i18n/use-format";
import { RowActionsMenu, type RowActionItem } from "@/components/os/row-actions-menu";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ResetPasswordDialog, type ResetPasswordTarget } from "@/components/users/reset-password-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { STATUS_BADGE } from "@/lib/users/account-status-model";
import { systemAccountProfile, type SystemAccountRow } from "@/lib/users/system-accounts-model";
import { userRowActions } from "@/lib/users/user-row-actions-model";
import { cn } from "@/lib/utils";

// Mục "Tài khoản hệ thống" (OGS-421): 5 Bot + tài khoản dịch vụ. Cột: Tên · Người phụ trách · Mục đích · Phạm vi · Trạng thái · Vai ·
// Lần chạy gần nhất. Người phụ trách / mục đích / phạm vi của 5 Bot ghi cố định (messages …systemAccounts.bot.<vai>); tài khoản khác
// "Chưa có dữ liệu". Không có token / secret ở đây. Tài khoản dịch vụ (không phải bot) vẫn Đặt lại mật khẩu / Khoá được như ở Người
// dùng (cùng action, máy chủ kiểm lại); Bot quản lý ở Agent AI.

// i18n-ignore — tên loại tài khoản
const ROLE_LABEL: Readonly<Record<string, string>> = {
  ADMIN: "Admin",
  QA: "QA",
  DEV: "Dev",
  SALE: "Business Development",
  OPERATION: "Operation",
  SYSTEM: "System",
};

const HEAD = "text-[12px] font-semibold uppercase tracking-wider text-slate-400";
const TONE = {
  amber: "bg-amber-50 text-amber-700",
  green: "bg-green-50 text-green-600",
  red: "bg-red-50 text-red-600",
} as const;

export function SystemAccounts({
  rows,
  currentUserId,
  canEdit,
  viewerIsAdmin,
}: {
  rows: SystemAccountRow[];
  currentUserId: string;
  /** users.edit — Đặt lại mật khẩu / Khoá tài khoản dịch vụ. */
  canEdit: boolean;
  viewerIsAdmin: boolean;
}) {
  const t = useTranslations("components.users.systemAccounts");
  const tUm = useTranslations("components.users.userManagement");
  const tRole = useTranslations("common.v63Nav.role");
  const fmt = useFormat();
  const router = useRouter();
  const [resetTarget, setResetTarget] = useState<ResetPasswordTarget | null>(null);
  const [lockTarget, setLockTarget] = useState<SystemAccountRow | null>(null);
  const [detail, setDetail] = useState<SystemAccountRow | null>(null);
  const noData = <span className="text-slate-400">{t("noData")}</span>;

  async function handleLock(row: SystemAccountRow) {
    setLockTarget(null);
    try {
      await lockUser(row.id);
      toast.success(tUm("userLocked"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tUm("actionFailed")));
    }
  }

  async function handleUnlock(row: SystemAccountRow) {
    try {
      await unlockUser(row.id);
      toast.success(tUm("userUnlocked"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tUm("actionFailed")));
    }
  }

  function actions(row: SystemAccountRow) {
    const history: RowActionItem = { key: "history", label: tUm("detailHistory"), icon: <History size={15} />, onSelect: () => setDetail(row) };
    // Bot: chỉ xem (quản lý ở Agent AI). Tài khoản dịch vụ: Đặt lại mật khẩu / Khoá như ở Người dùng — không Xoá, không quyền lương.
    const menu = row.isAgent
      ? []
      : userRowActions({
          canEdit,
          canDelete: false,
          canGrantSalary: false,
          viewerIsAdmin,
          isSelf: row.id === currentUserId,
          role: row.role,
          locked: row.accountStatus === "LOCKED",
        }).menu;
    const items: RowActionItem[] = [history];
    for (const a of menu) {
      if (a === "resetPassword") {
        items.push({ key: a, label: tUm("resetPassword"), icon: <KeyRound size={15} />, onSelect: () => setResetTarget({ userId: row.id, name: row.name, username: row.username }) });
      } else if (a === "lock") {
        items.push({ key: a, label: tUm("lock"), icon: <Lock size={15} />, onSelect: () => setLockTarget(row) });
      } else if (a === "unlock") {
        items.push({ key: a, label: tUm("unlock"), icon: <LockOpen size={15} />, onSelect: () => void handleUnlock(row) });
      }
    }
    return <RowActionsMenu name={row.name} editLabel={tUm("edit")} items={items} />;
  }

  return (
    <>
      <p className="text-[12px] text-slate-500">{t("hint")}</p>
      <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200/60 bg-white">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className={HEAD}>{t("colName")}</TableHead>
              <TableHead className={HEAD}>{t("colOwner")}</TableHead>
              <TableHead className={HEAD}>{t("colPurpose")}</TableHead>
              <TableHead className={HEAD}>{t("colScope")}</TableHead>
              <TableHead className={HEAD}>{t("colStatus")}</TableHead>
              <TableHead className={HEAD}>{t("colRole")}</TableHead>
              <TableHead className={HEAD}>{t("colLastRun")}</TableHead>
              <TableHead className={`w-px whitespace-nowrap ${HEAD}`}>{t("colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-8 text-center text-[13px] text-slate-500">
                  {t("empty")}
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => {
              const profile = systemAccountProfile(row.botRole);
              const badge = STATUS_BADGE[row.accountStatus];
              return (
                <TableRow key={row.id} className="border-slate-100 align-top hover:bg-slate-50/80" data-system-account={row.username}>
                  <TableCell>
                    <span className="block text-[13px] font-medium text-slate-700">{row.name}</span>
                    <span className="block text-[12px] text-slate-500">
                      {row.username} · {row.isAgent ? t("kindBot") : t("kindService")}
                    </span>
                  </TableCell>
                  <TableCell className="text-[13px] text-slate-600">{profile.owner ? t("ownerAdminOs") : noData}</TableCell>
                  <TableCell className="min-w-[180px] max-w-[260px] whitespace-normal text-[12px] text-slate-600">
                    {profile.profileKey ? t(`bot.${profile.profileKey}.purpose`) : noData}
                  </TableCell>
                  <TableCell className="min-w-[180px] max-w-[260px] whitespace-normal text-[12px] text-slate-600">
                    {profile.profileKey ? t(`bot.${profile.profileKey}.scope`) : noData}
                  </TableCell>
                  <TableCell>
                    <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE[badge.tone])}>{tUm(badge.key)}</span>
                  </TableCell>
                  <TableCell className="text-[12px] text-slate-600">
                    <span className="block">{ROLE_LABEL[row.role] ?? row.role}</span>
                    {row.v63Roles.length > 0 && <span className="block text-slate-500">{row.v63Roles.map((r) => (tRole.has(r) ? tRole(r) : r)).join(", ")}</span>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-[12px] text-slate-600">{row.lastRunAt ? fmt.dateTime(row.lastRunAt) : noData}</TableCell>
                  <TableCell className="w-px whitespace-nowrap">{actions(row)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <HrModal
        open={detail !== null}
        title={detail ? tUm("detailTitle", { name: detail.name }) : ""}
        onClose={() => setDetail(null)}
        width={560}
        footer={
          <Button type="button" variant="outline" onClick={() => setDetail(null)} className="h-9 border-slate-200 px-4 text-[13px]">
            {tUm("close")}
          </Button>
        }
      >
        {detail && <AuditHistory key={detail.id} load={() => getUserAuditHistory(detail.id)} />}
      </HrModal>

      <ResetPasswordDialog target={resetTarget} onClose={() => setResetTarget(null)} onDone={() => router.refresh()} />
      <ConfirmDialog
        open={lockTarget !== null}
        title={tUm("lockTitle")}
        description={lockTarget ? tUm("lockDescription", { name: lockTarget.name }) : undefined}
        confirmLabel={tUm("lock")}
        variant="danger"
        onConfirm={() => {
          if (lockTarget) void handleLock(lockTarget);
        }}
        onCancel={() => setLockTarget(null)}
      />
    </>
  );
}
