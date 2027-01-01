"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { PERMISSION_LABELS_NS, permissionMessageId } from "@/components/permissions/permission-labels";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import { auditActionMessageId, type AuditChange } from "@/lib/audit/audit-model";
import type { AuditHistoryItem } from "@/lib/audit/audit-history";
import { ACCOUNT_STATUSES, STATUS_BADGE, type AccountStatusValue } from "@/lib/users/account-status-model";
import { CONNECTOR_APP } from "@/lib/mcp/connector-app-model";
import { UNKNOWN_DEVICE_CODE } from "@/lib/users/login-session-model";
import { cn } from "@/lib/utils";

// Khối "Lịch sử thay đổi" (OGS-421): dùng ở khung chi tiết người dùng và mục Quyền theo vai trò. Dữ liệu tải ở client qua server action
// (tự kiểm quyền — ai mở được màn thì xem được). Chỉ hiện mã vai / mã quyền / cờ đã dịch — không có số lương, mật khẩu, token.

/** Tên loại tài khoản — giữ nguyên ở 2 ngôn ngữ (cùng bảng ở màn Người dùng). */
// i18n-ignore — tên loại tài khoản
const ACCOUNT_TYPE_LABEL: Readonly<Record<string, string>> = {
  ADMIN: "Admin",
  QA: "QA",
  DEV: "Dev",
  SALE: "Business Development",
  OPERATION: "Operation",
  SYSTEM: "System",
};

export function AuditHistory({
  load,
  showTarget = false,
  className,
}: {
  /** Server action trả danh sách (đã kiểm quyền ở máy chủ). */
  load: () => Promise<AuditHistoryItem[]>;
  /** Hiện tên người / vai bị đổi (khối của mục Quyền theo vai trò). */
  showTarget?: boolean;
  className?: string;
}) {
  const t = useTranslations("components.audit.history");
  const tPerm = useTranslations(PERMISSION_LABELS_NS);
  const tRole = useTranslations("common.v63Nav.role");
  const tStatus = useTranslations("components.users.userManagement");
  const fmt = useFormat();
  const [items, setItems] = useState<AuditHistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const headingId = useId();

  // Hàm tải mới mỗi lần cha vẽ lại (vd () => getUserAuditHistory(id)) — giữ ở ref để chỉ tải khi mở khối / bấm Làm mới.
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });
  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await loadRef.current());
    } catch (err) {
      setError(actionErrorMessage(err, t("loadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const one = (field: string, code: string): string => {
    if (code === "true") return t("on");
    if (code === "false") return t("off");
    if (field === "permission" || field === "attempted") {
      const id = `global.${permissionMessageId(code)}`;
      if (tPerm.has(id)) return tPerm(id);
      const action = `action.${auditActionMessageId(code)}`;
      return t.has(action) ? t(action) : code;
    }
    if (field === "v63Role" || field === "v63Roles") return tRole.has(code) ? tRole(code) : code;
    if (field === "role") return ACCOUNT_TYPE_LABEL[code] ?? code;
    // OGS-435: tên AI ở dòng ngắt kết nối AI (Claude / ChatGPT giữ nguyên; AI lạ theo ngôn ngữ giao diện).
    if (field === "app") return code === CONNECTOR_APP.unknown ? t("field.appUnknown") : code;
    // OGS-436: dòng CEO đăng xuất phiên — thiết bị (không nhận ra → theo ngôn ngữ giao diện) + lúc đăng nhập (giờ theo người xem).
    if (field === "device") return code === UNKNOWN_DEVICE_CODE ? t("field.deviceUnknown") : code;
    if (field === "loginAt") return Number.isNaN(Date.parse(code)) ? code : fmt.dateTime(code);
    if (field === "accountStatus" && (ACCOUNT_STATUSES as readonly string[]).includes(code)) {
      return tStatus(STATUS_BADGE[code as AccountStatusValue].key);
    }
    return code;
  };
  const value = (field: string, raw: string | null): string => {
    if (raw === null) return "—";
    if (raw === "") return t("emptyValue");
    if (field === "reason") return localizeActionText(raw);
    if (field === "v63Roles" || field === "roles") return raw.split(", ").map((c) => one(field === "roles" ? "roleKey" : field, c)).join(", ");
    return one(field, raw);
  };
  const fieldLabel = (field: string) => (t.has(`field.${field}`) ? t(`field.${field}`) : field);
  const actionLabel = (action: string) => {
    const id = `action.${auditActionMessageId(action)}`;
    return t.has(id) ? t(id) : action;
  };
  const changeText = (c: AuditChange) => {
    if (c.before === null) return `${fieldLabel(c.field)}: ${value(c.field, c.after)}`;
    if (c.after === null) return `${fieldLabel(c.field)}: ${value(c.field, c.before)} → —`;
    return `${fieldLabel(c.field)}: ${value(c.field, c.before)} → ${value(c.field, c.after)}`;
  };

  return (
    <section aria-labelledby={headingId} className={cn("min-w-0 rounded-xl border border-slate-200 bg-white", className)}>
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
        <h3 id={headingId} className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
          <History className="size-4 text-slate-400" aria-hidden />
          {t("title")}
        </h3>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          aria-label={t("refresh")}
          title={t("refresh")}
          className="inline-flex size-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} aria-hidden />
        </button>
      </div>
      {error ? (
        <p role="alert" className="px-4 py-6 text-center text-[13px] text-red-600">
          {error}
        </p>
      ) : items === null ? (
        <p className="px-4 py-6 text-center text-[13px] text-slate-500">{t("loading")}</p>
      ) : items.length === 0 ? (
        <p className="px-4 py-6 text-center text-[13px] text-slate-500">{t("empty")}</p>
      ) : (
        <ol className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
          {items.map((item) => (
            <li key={item.id} className="space-y-1 px-4 py-2.5 text-[12px]" data-audit-action={item.action}>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className={cn("font-semibold", item.action === "access.denied" ? "text-red-700" : "text-slate-800")}>
                  {actionLabel(item.action)}
                </span>
                {showTarget && item.targetName && <span className="min-w-0 break-words text-slate-600">· {item.targetName}</span>}
              </div>
              {item.changes.length > 0 && (
                <ul className="space-y-0.5 text-slate-600">
                  {item.changes.map((c) => (
                    <li key={c.field} className="break-words">
                      {changeText(c)}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-slate-400">
                {t("byAt", { actor: item.actorName ?? t("system"), at: fmt.dateTime(item.at) })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
