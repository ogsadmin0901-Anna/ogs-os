"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ResetPasswordDialog, type ResetPasswordTarget } from "@/components/users/reset-password-dialog";
import { History, KeyRound, Lock, LockOpen, Trash2, Wallet } from "lucide-react";
import { HrModal } from "@/components/hr/hr-ui";
import { AuditHistory } from "@/components/audit/audit-history";
import { getUserAuditHistory } from "@/actions/audit-history";
import { RowActionsMenu, type RowActionItem } from "@/components/os/row-actions-menu";
import { userRowActions, type UserRowMenuAction } from "@/lib/users/user-row-actions-model";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createUser, updateUser, deleteUser, lockUser, unlockUser, setSalaryAccess, type UserListRow } from "@/actions/users";
import { disconnectUserAiConnection, listUserAiConnections } from "@/actions/mcp-oauth";
import { AiConnectionChips, AiConnectionsBlock, useAiAppName } from "@/components/users/user-ai-connections";
import {
  AI_CONNECTION_MSG,
  matchesAiConnectionFilter,
  withoutAiConnection,
  type AiConnectionFilter,
  type AiConnectionView,
  type AiConnectionsByUser,
} from "@/lib/mcp/ai-connections-model";
import { listUserLoginSessions, revokeUserLoginSession } from "@/actions/login-sessions";
import { LoginSessionCell, LoginSessionsBlock, useSessionDeviceName } from "@/components/users/user-login-sessions";
import {
  LOGIN_SESSION_MSG,
  matchesLoginSessionFilter,
  withoutLoginSession,
  type LoginSessionFilter,
  type LoginSessionView,
  type LoginSessionsByUser,
} from "@/lib/users/login-session-model";
import { setUserV63Roles } from "@/actions/v63-access";
import {
  V63_ROLE_CHOICES,
  toggleV63Role,
  v63RoleFieldMode,
  v63RoleOptionDisabled,
  v63RolesChanged,
  v63RolesFieldError,
  v63RolesToField,
} from "@/lib/users/v63-role-field-model";
import { STATUS_BADGE } from "@/lib/users/account-status-model";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import { UserContactCell, UserIdentityCell } from "@/components/users/user-cells";
import { ActivityFilterBar, ActivitySortHeader, UserActivityCell } from "@/components/users/user-activity";
import {
  ACTIVITY_REFRESH_MS,
  countByActivity,
  matchesActivityFilter,
  nextActivitySort,
  sortByActivity,
  type ActivityFilter,
  type ActivityRow,
  type ActivitySort,
} from "@/lib/users/user-activity-model";

type User = UserListRow;

const ROLE_DOT: Record<string, string> = {
  ADMIN: "bg-violet-500",
  QA: "bg-blue-500",
  DEV: "bg-green-500",
  SALE: "bg-amber-500",
  OPERATION: "bg-teal-500",
  SYSTEM: "bg-slate-400",
};

const ROLE_BADGE: Record<string, string> = {
  ADMIN: "bg-violet-50 text-violet-700",
  QA: "bg-blue-50 text-blue-700",
  DEV: "bg-green-50 text-green-700",
  SALE: "bg-amber-50 text-amber-700",
  OPERATION: "bg-teal-50 text-teal-700",
  SYSTEM: "bg-slate-100 text-slate-600",
};

// Tên loại tài khoản = tên riêng của role (giống tab Phân quyền), giữ nguyên ở cả 2 ngôn ngữ.
const ROLE_OPTIONS = [
  { value: "ADMIN", label: "Admin" }, // i18n-ignore — tên loại tài khoản
  { value: "QA", label: "QA" },
  { value: "DEV", label: "Dev" }, // i18n-ignore — tên loại tài khoản
  // OGS-127: loại tài khoản SALE hiện "Business Development" (mã nội bộ giữ SALE) — cùng tên role ở tab Phân quyền.
  { value: "SALE", label: "Business Development" }, // i18n-ignore — tên loại tài khoản
  { value: "OPERATION", label: "Operation" }, // i18n-ignore — tên loại tài khoản
];

/** Nhãn loại tài khoản hiện ở bảng (giá trị enum → tên). Ngoài danh sách (vd SYSTEM) → hiện nguyên mã. */
const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLE_OPTIONS.map((o) => [o.value, o.label]));

const HEAD = "text-[12px] font-semibold uppercase tracking-wider text-slate-400";

/** Quyền của người xem — chỉ để ẩn nút; server (actions/users) kiểm lại từng thao tác. */
export interface UserManagementPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** roles.manage / users.role — chọn role khi tạo (không có: role mặc định DEV) + đổi role của user khác (chỉ Admin tự đổi role mình). */
  canChangeRole: boolean;
  /** users.salary_grant (chỉ CEO — OGS-168): nút bật / tắt quyền xem lương riêng từng người. */
  canGrantSalary: boolean;
  /** OGS-219: đổi ô "Vai trò V6.3" (Admin hoặc CEO) — không có: ô chỉ xem. */
  canEditV63Role: boolean;
  /** OGS-219: gán / gỡ vai CEO (chỉ CEO — giữ quyền cấp lương); không có: lựa chọn CEO mờ. */
  canAssignV63Ceo: boolean;
}

const STATUS_TONE = {
  amber: { pill: "bg-amber-50 text-amber-700", dot: "bg-amber-500" },
  green: { pill: "bg-green-50 text-green-600", dot: "bg-green-500" },
  red: { pill: "bg-red-50 text-red-600", dot: "bg-red-500" },
} as const;

type ConfirmState = { kind: "delete" | "lock"; user: User } | null;
type AiDisconnectTarget = { user: User; connection: AiConnectionView } | null;
type SessionRevokeTarget = { user: User; session: LoginSessionView } | null;

const activityRow = (u: User): ActivityRow => ({ isAgent: !!u.isAgent, lastActiveAt: u.lastActiveAt ?? null });

export function UserManagement({
  users,
  currentUserId,
  permissions,
  aiConnections = null,
  loginSessions = null,
  showActivity,
  serverNow,
}: {
  users: User[];
  currentUserId: string;
  permissions: UserManagementPermissions;
  /**
   * OGS-435: kết nối AI đang nối của từng người (userId → danh sách) — máy chủ chỉ trả cho CEO V6.3; null = không phải CEO → ẩn cột chip,
   * bộ lọc, câu chú thích và khối Kết nối AI. Nút Ngắt gọi action tự kiểm lại quyền.
   */
  aiConnections?: AiConnectionsByUser | null;
  /**
   * OGS-436: phiên đăng nhập còn mở của từng người (userId → danh sách) — máy chủ chỉ trả cho CEO V6.3; null = không phải CEO → ẩn cột,
   * bộ lọc và khối Phiên đăng nhập. Nút Đăng xuất gọi action tự kiểm lại quyền.
   */
  loginSessions?: LoginSessionsByUser | null;
  /** Admin: cột Hoạt động + bộ lọc Online / Offline + sắp xếp (OGS-147). Dữ liệu lần hoạt động cuối chỉ server trả cho Admin. */
  showActivity: boolean;
  /** Giờ máy chủ lúc tải trang (ms) — mốc tính Online khi chưa có nhịp làm mới (khớp server / client khi hiển thị lần đầu). */
  serverNow: number;
}) {
  const t = useTranslations("components.users.userManagement");
  const tRole = useTranslations("common.v63Nav.role");
  const fmt = useFormat();
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedRole, setSelectedRole] = useState<string>("DEV");
  // OGS-329: ô Vai trò chọn nhiều — danh sách vai đang tick (vai tick đầu tiên = vai chính).
  const [selectedV63, setSelectedV63] = useState<string[]>([]);
  const [v63Error, setV63Error] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [activitySort, setActivitySort] = useState<ActivitySort>(null);
  const [tick, setTick] = useState(0);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmState>(null);
  // OGS-236: hộp "Đặt lại mật khẩu" (mật khẩu tạm, người dùng phải đổi khi đăng nhập).
  const [resetTarget, setResetTarget] = useState<ResetPasswordTarget | null>(null);
  // OGS-421: khung chi tiết người dùng (thông tin + khối Lịch sử thay đổi).
  const [detailUser, setDetailUser] = useState<User | null>(null);
  // OGS-435: kết nối AI (bản tại chỗ — ngắt xong bỏ dòng ngay; dữ liệu mới từ máy chủ thay bản tại chỗ).
  const [aiSource, setAiSource] = useState(aiConnections);
  const [aiMap, setAiMap] = useState(aiConnections);
  if (aiSource !== aiConnections) {
    setAiSource(aiConnections);
    setAiMap(aiConnections);
  }
  const [aiFilter, setAiFilter] = useState<AiConnectionFilter>("all");
  const [aiTarget, setAiTarget] = useState<AiDisconnectTarget>(null);
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);
  // Đổi khoá → khối Lịch sử thay đổi tải lại (vừa ngắt kết nối thì thấy dòng mới).
  const [auditVersion, setAuditVersion] = useState(0);
  const aiAppName = useAiAppName();
  // OGS-436: phiên đăng nhập (bản tại chỗ — đăng xuất xong bỏ dòng ngay; dữ liệu mới từ máy chủ — tự làm mới mỗi phút — thay bản tại chỗ).
  const [sessionSource, setSessionSource] = useState(loginSessions);
  const [sessionMap, setSessionMap] = useState(loginSessions);
  if (sessionSource !== loginSessions) {
    setSessionSource(loginSessions);
    setSessionMap(loginSessions);
  }
  const [sessionFilter, setSessionFilter] = useState<LoginSessionFilter>("all");
  const [sessionTarget, setSessionTarget] = useState<SessionRevokeTarget>(null);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const sessionDeviceName = useSessionDeviceName();
  const dialogTitleId = useId();
  const v63LabelId = useId();
  const v63HintId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>({ active: dialogOpen });
  // Chỉ ADMIN mới cấp được role Admin / sửa, khoá, xoá tài khoản Admin (server chặn trong actions/users — ở đây chỉ ẩn nút;
  // luật ẩn / hiện từng thao tác của dòng: lib/users/user-row-actions-model).
  const isAdmin = users.some((u) => u.id === currentUserId && u.role === "ADMIN");
  const roleOptions = isAdmin ? ROLE_OPTIONS : ROLE_OPTIONS.filter((o) => o.value !== "ADMIN");
  // Chọn / đổi role cần roles.manage (không có: tạo user với role mặc định DEV); chỉ Admin tự đổi role của mình.
  const roleEditable = permissions.canChangeRole && (isAdmin || !editingUser || editingUser.id !== currentUserId);
  const now = useMemo(() => new Date(Math.max(serverNow, tick)), [serverNow, tick]);
  // Ô "Vai trò" (vai V6.3 — OGS-219; OGS-226: ô duy nhất của hộp sửa, ô loại tài khoản cũ ẩn) — máy chủ (setUserV63Role) tự kiểm lại
  // Admin / CEO và luật chỉ-CEO-gán-CEO.
  const v63Mode = editingUser
    ? v63RoleFieldMode({
        canEdit: permissions.canEditV63Role,
        actorIsCeo: permissions.canAssignV63Ceo,
        targetAccountRole: editingUser.role,
        targetV63Role: v63RolesToField(editingUser),
      })
    : null;
  // Tên vai dùng chung với menu / ô Account (common.v63Nav.role — OGS-226: Việt hoá, có vai gộp Tài chính & Nhân sự).
  // OGS-329: nhiều vai → tên các vai cách nhau bằng dấu phẩy; chưa có vai → "Chưa gán".
  const v63Names = (roles: readonly string[]) => (roles.length ? roles.map((r) => tRole(r)).join(", ") : t("v63RoleUnset"));
  const v63Options = V63_ROLE_CHOICES.map((value) => ({
    value,
    label: tRole(value),
    disabled: v63RoleOptionDisabled(permissions.canAssignV63Ceo, value),
  }));
  function toggleV63(value: string) {
    setV63Error(null);
    setSelectedV63((cur) => toggleV63Role(cur, value));
  }

  // Close the user create/edit modal on Escape.
  useEffect(() => {
    if (!dialogOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDialogOpen(false);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [dialogOpen]);

  // Tự làm mới ~1 phút/lần khi tab đang xem (+ ngay khi quay lại tab): người đóng OS chuyển Offline mà không phải tải lại trang.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      setTick(Date.now());
      router.refresh();
    };
    const interval = setInterval(refresh, ACTIVITY_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  const matched = users.filter((u) => {
    if (search && !u.name.toLowerCase().includes(search.toLowerCase()) && !u.username.toLowerCase().includes(search.toLowerCase())) return false;
    if (roleFilter !== "all" && u.role !== roleFilter) return false;
    if (aiMap && !matchesAiConnectionFilter(aiMap[u.id], aiFilter)) return false;
    if (sessionMap && !matchesLoginSessionFilter(sessionMap[u.id], sessionFilter)) return false;
    return true;
  });
  // Số đếm theo các dòng đang khớp tìm kiếm / vai trò → bấm Online thì số dòng = số đếm.
  const activityCounts = countByActivity(matched.map(activityRow), now);
  const filtered = showActivity
    ? sortByActivity(
        matched.filter((u) => matchesActivityFilter(activityRow(u), activityFilter, now)).map((u) => ({ ...activityRow(u), user: u })),
        activitySort,
      ).map((x) => x.user)
    : matched;

  function openCreate() {
    setEditingUser(null);
    setSelectedRole("DEV");
    setDialogOpen(true);
  }

  function openEdit(user: User) {
    setEditingUser(user);
    setSelectedRole(user.role);
    setSelectedV63(v63RolesToField(user));
    setV63Error(null);
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // OGS-329 (AC8): bỏ hết vai → báo "Chọn ít nhất 1 vai", không lưu gì (máy chủ cũng chặn).
    const before = editingUser ? v63RolesToField(editingUser) : [];
    const v63Dirty = !!editingUser && v63Mode === "edit" && v63RolesChanged(before, selectedV63);
    if (v63Dirty) {
      const fieldError = v63RolesFieldError(selectedV63);
      if (fieldError) {
        setV63Error(t("v63RolesRequired"));
        toast.error(t("v63RolesRequired"));
        return;
      }
    }
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const data = {
      name: formData.get("name") as string,
      username: formData.get("username") as string,
      password: formData.get("password") as string,
      role: selectedRole,
    };

    try {
      if (editingUser) {
        const updateData: Record<string, string> = {
          name: data.name,
          username: data.username,
          // OGS-226: hộp sửa không còn ô loại tài khoản — không gửi, loại tài khoản giữ nguyên.
        };
        if (data.password) updateData.password = data.password;
        await updateUser(editingUser.id, updateData);
        toast.success(t("userUpdated"));
        if (v63Dirty) {
          try {
            await setUserV63Roles(editingUser.id, selectedV63);
            toast.success(t("v63RoleUpdated", { name: data.name, role: v63Names(selectedV63) }));
          } catch (err) {
            // Bị từ chối / lỗi: báo và giữ hộp mở, giữ nguyên các vai đang tick (phần thông tin khác đã lưu).
            toast.error(actionErrorMessage(err, t("v63RoleFailed")));
            router.refresh();
            return;
          }
        }
      } else {
        await createUser(data as Parameters<typeof createUser>[0]);
        toast.success(t("userCreated"));
      }
      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("genericError")));
    } finally {
      setLoading(false);
    }
  }

  async function reloadAiConnections() {
    try {
      setAiMap(await listUserAiConnections());
    } catch (err) {
      toast.error(actionErrorMessage(err, t("aiLoadFailed")));
    }
  }

  async function handleAiDisconnect(target: NonNullable<AiDisconnectTarget>) {
    setAiTarget(null);
    setAiBusyId(target.connection.id);
    try {
      await disconnectUserAiConnection(target.user.id, target.connection.id);
      setAiMap((cur) => (cur ? withoutAiConnection(cur, target.user.id, target.connection.id) : cur));
      toast.success(t("aiDisconnected", { app: aiAppName(target.connection.app), name: target.user.name }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("aiDisconnectFailed")));
      // Đã bị ngắt / hết hạn trước đó → tải lại danh sách cho đúng.
      if (actionErrorSource(err) === AI_CONNECTION_MSG.notActive) await reloadAiConnections();
    } finally {
      setAiBusyId(null);
      setAuditVersion((v) => v + 1);
    }
  }

  async function reloadLoginSessions() {
    try {
      setSessionMap(await listUserLoginSessions());
    } catch (err) {
      toast.error(actionErrorMessage(err, t("sessionLoadFailed")));
    }
  }

  async function handleSessionRevoke(target: NonNullable<SessionRevokeTarget>) {
    setSessionTarget(null);
    setSessionBusyId(target.session.id);
    const device = sessionDeviceName(target.session);
    try {
      await revokeUserLoginSession(target.user.id, target.session.id);
      setSessionMap((cur) => (cur ? withoutLoginSession(cur, target.user.id, target.session.id) : cur));
      toast.success(t("sessionRevoked", { device, name: target.user.name }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("sessionRevokeFailed")));
      // Phiên đã kết thúc trước đó → tải lại danh sách cho đúng.
      if (actionErrorSource(err) === LOGIN_SESSION_MSG.notActive) await reloadLoginSessions();
    } finally {
      setSessionBusyId(null);
      setAuditVersion((v) => v + 1);
    }
  }

  function requestDelete(user: User) {
    if (user.id === currentUserId) {
      toast.error(t("cannotDeleteSelf"));
      return;
    }
    setConfirmTarget({ kind: "delete", user });
  }

  async function handleDelete(user: User) {
    setConfirmTarget(null);
    try {
      await deleteUser(user.id);
      toast.success(t("userDeleted"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("deleteFailed")));
    }
  }

  async function handleLock(user: User) {
    setConfirmTarget(null);
    try {
      const result = await lockUser(user.id);
      toast.success(result.queued > 0 ? t("userLockedQueued", { count: result.queued }) : t("userLocked"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("actionFailed")));
    }
  }

  async function handleUnlock(user: User) {
    try {
      await unlockUser(user.id);
      toast.success(t("userUnlocked"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("actionFailed")));
    }
  }

  async function handleSalary(user: User) {
    const next = !user.salaryAccess;
    try {
      await setSalaryAccess(user.id, next);
      toast.success(next ? t("salaryEnabled", { name: user.name }) : t("salaryDisabled", { name: user.name }));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("actionFailed")));
    }
  }

  // OGS-251: cột Thao tác = "Sửa" + menu "⋯" (Bật/Tắt xem lương, Đặt lại mật khẩu, Khoá / Mở khoá, Xoá cuối) — 1 dòng.
  function renderRowActions(user: User) {
    const actions = userRowActions({
      canEdit: permissions.canEdit,
      canDelete: permissions.canDelete,
      canGrantSalary: permissions.canGrantSalary,
      viewerIsAdmin: isAdmin,
      isSelf: user.id === currentUserId,
      role: user.role,
      locked: user.accountStatus === "LOCKED",
    });
    const item: Record<UserRowMenuAction, RowActionItem> = {
      salary: {
        key: "salary",
        label: user.salaryAccess ? t("salaryOff") : t("salaryOn"),
        icon: <Wallet size={15} />,
        onSelect: () => void handleSalary(user),
      },
      resetPassword: {
        key: "resetPassword",
        label: t("resetPassword"),
        icon: <KeyRound size={15} />,
        onSelect: () => setResetTarget({ userId: user.id, name: user.name, username: user.username }),
      },
      lock: { key: "lock", label: t("lock"), icon: <Lock size={15} />, onSelect: () => setConfirmTarget({ kind: "lock", user }) },
      unlock: { key: "unlock", label: t("unlock"), icon: <LockOpen size={15} />, onSelect: () => void handleUnlock(user) },
      delete: { key: "delete", label: t("delete"), icon: <Trash2 size={15} />, danger: true, onSelect: () => requestDelete(user) },
    };
    // OGS-421: "Chi tiết & lịch sử" — ai mở được màn đều xem được (máy chủ kiểm users.view).
    const history: RowActionItem = { key: "history", label: t("detailHistory"), icon: <History size={15} />, onSelect: () => setDetailUser(user) };
    return (
      <RowActionsMenu
        name={user.name}
        editLabel={t("edit")}
        onEdit={actions.edit ? () => openEdit(user) : undefined}
        items={[history, ...actions.menu.map((a) => item[a])]}
      />
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-none">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <Input
            placeholder={t("searchPlaceholder")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px] focus:border-blue-500 focus:bg-white"
          />
        </div>
        <div className="w-[160px]">
          <CustomSelect
            value={roleFilter}
            onChange={setRoleFilter}
            placeholder={t("allRoles")}
            options={[{ value: "all", label: t("allRoles") }, ...ROLE_OPTIONS]}
          />
        </div>
        {aiMap && (
          <div className="w-[170px]">
            <CustomSelect
              value={aiFilter}
              onChange={(v) => setAiFilter(v as AiConnectionFilter)}
              placeholder={t("aiFilterAll")}
              options={[
                { value: "all", label: t("aiFilterAll") },
                { value: "connected", label: t("aiFilterConnected") },
                { value: "notConnected", label: t("aiFilterNotConnected") },
              ]}
            />
          </div>
        )}
        {sessionMap && (
          <div className="w-[170px]">
            <CustomSelect
              value={sessionFilter}
              onChange={(v) => setSessionFilter(v as LoginSessionFilter)}
              placeholder={t("sessionFilterAll")}
              options={[
                { value: "all", label: t("sessionFilterAll") },
                { value: "open", label: t("sessionFilterOpen") },
                { value: "none", label: t("sessionFilterNone") },
              ]}
            />
          </div>
        )}
        {showActivity && <ActivityFilterBar value={activityFilter} counts={activityCounts} onChange={setActivityFilter} />}
        {permissions.canCreate && (
          <div className="ml-auto">
            <Button
              onClick={openCreate}
              className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
            >
              {t("addUser")}
            </Button>
          </div>
        )}
        {aiMap && <p className="w-full text-[12px] leading-snug text-slate-500">{t("aiNote")}</p>}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-none">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className={HEAD}>{t("colName")}</TableHead>
              <TableHead className={HEAD}>{t("colUsername")}</TableHead>
              <TableHead className={`hidden md:table-cell ${HEAD}`}>{t("colContact")}</TableHead>
              <TableHead className={HEAD} title={t("colRoleHint")}>{t("colRole")}</TableHead>
              <TableHead className={HEAD}>{t("colStatus")}</TableHead>
              {sessionMap && <TableHead className={HEAD}>{t("colSession")}</TableHead>}
              {aiMap && <TableHead className={HEAD}>{t("colAi")}</TableHead>}
              {showActivity && (
                <TableHead className={HEAD} aria-sort={activitySort === "desc" ? "descending" : activitySort === "asc" ? "ascending" : "none"}>
                  <ActivitySortHeader sort={activitySort} onToggle={() => setActivitySort(nextActivitySort)} />
                </TableHead>
              )}
              <TableHead className={`hidden md:table-cell ${HEAD}`}>{t("colCreated")}</TableHead>
              <TableHead className={`w-px whitespace-nowrap ${HEAD}`}>{t("colActions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={7 + (showActivity ? 1 : 0) + (aiMap ? 1 : 0) + (sessionMap ? 1 : 0)} className="py-8 text-center text-[13px] text-slate-500">{t("noMatches")}</TableCell>
              </TableRow>
            )}
            {filtered.map((user) => (
              <TableRow key={user.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80">
                <TableCell><UserIdentityCell userId={user.id} name={user.name} avatarUrl={user.avatarUrl} jobTitle={user.jobTitle} /></TableCell>
                <TableCell className="text-[13px] text-slate-600">{user.username}</TableCell>
                <TableCell className="hidden md:table-cell"><UserContactCell phone={user.phone} contactEmail={user.contactEmail} /></TableCell>
                <TableCell>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ROLE_BADGE[user.role] ?? "bg-slate-100 text-slate-600"}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${ROLE_DOT[user.role] ?? "bg-slate-400"}`} />
                    {ROLE_LABEL[user.role] ?? user.role}
                  </span>
                  {(user.v63Roles?.length ?? 0) > 0 && (
                    <span className="mt-1 block max-w-[200px] text-[11px] leading-snug text-slate-500">{v63Names(user.v63Roles ?? [])}</span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <span
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[STATUS_BADGE[user.accountStatus].tone].pill}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_TONE[STATUS_BADGE[user.accountStatus].tone].dot}`} />{" "}
                      {t(STATUS_BADGE[user.accountStatus].key)}
                    </span>
                    {user.salaryAccess && (
                      <span className="inline-flex items-center rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700" title={t("salaryHint")}>
                        {t("salaryBadge")}
                      </span>
                    )}
                  </div>
                </TableCell>
                {sessionMap && (
                  <TableCell>
                    <LoginSessionCell sessions={sessionMap[user.id]} />
                  </TableCell>
                )}
                {aiMap && (
                  <TableCell>
                    <AiConnectionChips connections={aiMap[user.id]} />
                  </TableCell>
                )}
                {showActivity && (
                  <TableCell><UserActivityCell row={activityRow(user)} now={now} /></TableCell>
                )}
                <TableCell className="hidden text-[13px] text-slate-400 md:table-cell">
                  {fmt.date(user.createdAt)}
                </TableCell>
                <TableCell className="w-px whitespace-nowrap">
                  {renderRowActions(user)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {dialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/30" onClick={() => setDialogOpen(false)} />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h2 id={dialogTitleId} className="mb-4 text-lg font-semibold tracking-tight text-slate-900">
              {editingUser ? t("editUser") : t("addUser")}
            </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-[13px] font-medium text-slate-700">{t("fieldName")}</Label>
              <Input
                id="name"
                name="name"
                defaultValue={editingUser?.name}
                required
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="username" className="text-[13px] font-medium text-slate-700">{t("fieldUsername")}</Label>
              <Input
                id="username"
                name="username"
                defaultValue={editingUser?.username}
                required
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password" className="text-[13px] font-medium text-slate-700">
                {editingUser ? t("fieldPasswordKeep") : t("fieldPassword")}
              </Label>
              <PasswordInput
                id="password"
                name="password"
                required={!editingUser}
                minLength={6}
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            {/* Loại tài khoản (Admin / QA / Dev…) chỉ chọn khi tạo người dùng; hộp sửa chỉ còn 1 ô "Vai trò" (OGS-226). */}
            {!editingUser && (
              <div className="space-y-2">
                <Label className="text-[13px] font-medium text-slate-700">{t("fieldRole")}</Label>
                {roleEditable ? (
                  <CustomSelect value={selectedRole} onChange={setSelectedRole} options={roleOptions} />
                ) : (
                  <p className="text-[13px] text-slate-600">
                    {ROLE_LABEL[selectedRole] ?? selectedRole}
                    <span className="ml-2 text-[12px] text-slate-400">{t("roleChangeNeedsPermission")}</span>
                  </p>
                )}
              </div>
            )}
            {editingUser && v63Mode && (
              <div className="space-y-2">
                <Label id={v63LabelId} className="text-[13px] font-medium text-slate-700">{t("fieldV63Role")}</Label>
                {v63Mode === "edit" ? (
                  <>
                    {/* OGS-329: danh sách tick chọn nhiều vai — mỗi dòng cao ≥ 44px để bấm dễ trên iPhone, chữ xuống dòng không tràn. */}
                    <div role="group" aria-labelledby={v63LabelId} aria-describedby={v63HintId} className="space-y-1">
                      {v63Options.map((o) => {
                        const checked = selectedV63.includes(o.value);
                        const primary = checked && selectedV63[0] === o.value;
                        return (
                          <label
                            key={o.value}
                            className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-[14px] transition-colors md:min-h-10 md:text-[13px] ${
                              o.disabled
                                ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-400"
                                : checked
                                  ? "cursor-pointer border-blue-200 bg-blue-50/60 text-slate-800"
                                  : "cursor-pointer border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="h-5 w-5 shrink-0 accent-blue-600 md:h-4 md:w-4"
                              checked={checked}
                              disabled={o.disabled || loading}
                              onChange={() => toggleV63(o.value)}
                            />
                            <span className="min-w-0 flex-1 break-words">{o.label}</span>
                            {primary && selectedV63.length > 1 && (
                              <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">{t("v63RolePrimary")}</span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                    <p id={v63HintId} className="text-[12px] leading-snug text-slate-400">{t("v63RolesHint")}</p>
                    {v63Error && (
                      <p role="alert" className="text-[12px] font-medium leading-snug text-red-600">{v63Error}</p>
                    )}
                    {!permissions.canAssignV63Ceo && (
                      <p className="text-[12px] leading-snug text-slate-400">{t("v63RoleCeoOnly")}</p>
                    )}
                  </>
                ) : (
                  <div className="space-y-1">
                    <p className="text-[13px] text-slate-600">{v63Names(v63RolesToField(editingUser))}</p>
                    <p className="text-[12px] leading-snug text-slate-400">
                      {v63Mode === "bot" ? t("v63RoleBot") : v63Mode === "ceoLocked" ? t("v63RoleCeoLocked") : t("v63RoleReadonly")}
                    </p>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="h-10 border-slate-200 px-4 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                {t("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="h-10 bg-blue-600 px-4 text-[13px] font-medium shadow-sm transition-all duration-200 hover:bg-blue-700 hover:shadow-md"
              >
                {loading
                  ? t("saving")
                  : editingUser
                    ? t("update")
                    : t("create")}
              </Button>
            </div>
          </form>
          </div>
        </div>
      )}

      <HrModal
        open={detailUser !== null}
        title={detailUser ? t("detailTitle", { name: detailUser.name }) : ""}
        onClose={() => setDetailUser(null)}
        width={560}
        footer={
          <Button type="button" variant="outline" onClick={() => setDetailUser(null)} className="h-9 border-slate-200 px-4 text-[13px]">
            {t("close")}
          </Button>
        }
      >
        {detailUser && (
          <div className="space-y-4">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[13px] sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{t("colUsername")}</dt>
                <dd className="break-words text-slate-700">{detailUser.username}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{t("detailEmail")}</dt>
                <dd className="break-words text-slate-700">{detailUser.contactEmail ?? t("noData")}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{t("colRole")}</dt>
                <dd className="break-words text-slate-700">
                  {ROLE_LABEL[detailUser.role] ?? detailUser.role}
                  {(detailUser.v63Roles?.length ?? 0) > 0 && <span className="text-slate-500"> · {v63Names(detailUser.v63Roles ?? [])}</span>}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{t("colStatus")}</dt>
                <dd className="text-slate-700">{t(STATUS_BADGE[detailUser.accountStatus].key)}</dd>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-[11px] font-medium uppercase tracking-wider text-slate-400">{t("lastActivity")}</dt>
                <dd className="text-slate-700">
                  <UserActivityCell row={activityRow(detailUser)} now={now} />
                </dd>
              </div>
            </dl>
            {sessionMap && (
              <LoginSessionsBlock
                sessions={sessionMap[detailUser.id] ?? []}
                busyId={sessionBusyId}
                onRevoke={(session) => setSessionTarget({ user: detailUser, session })}
              />
            )}
            {aiMap && (
              <AiConnectionsBlock
                connections={aiMap[detailUser.id] ?? []}
                busyId={aiBusyId}
                onDisconnect={(connection) => setAiTarget({ user: detailUser, connection })}
              />
            )}
            <AuditHistory key={`${detailUser.id}-${auditVersion}`} load={() => getUserAuditHistory(detailUser.id)} />
          </div>
        )}
      </HrModal>

      <ResetPasswordDialog target={resetTarget} onClose={() => setResetTarget(null)} onDone={() => router.refresh()} />

      <ConfirmDialog
        open={confirmTarget !== null}
        title={confirmTarget?.kind === "lock" ? t("lockTitle") : t("deleteTitle")}
        description={
          confirmTarget
            ? confirmTarget.kind === "lock"
              ? t("lockDescription", { name: confirmTarget.user.name })
              : t("deleteDescription", { name: confirmTarget.user.name })
            : undefined
        }
        confirmLabel={confirmTarget?.kind === "lock" ? t("lock") : t("delete")}
        variant="danger"
        onConfirm={() => {
          if (!confirmTarget) return;
          if (confirmTarget.kind === "lock") handleLock(confirmTarget.user);
          else handleDelete(confirmTarget.user);
        }}
        onCancel={() => setConfirmTarget(null)}
      />

      <ConfirmDialog
        open={aiTarget !== null}
        title={t("aiDisconnectTitle")}
        description={aiTarget ? t("aiDisconnectDescription", { app: aiAppName(aiTarget.connection.app), name: aiTarget.user.name }) : undefined}
        confirmLabel={t("aiDisconnect")}
        variant="danger"
        onConfirm={() => {
          if (aiTarget) void handleAiDisconnect(aiTarget);
        }}
        onCancel={() => setAiTarget(null)}
      />

      <ConfirmDialog
        open={sessionTarget !== null}
        title={t("sessionRevokeTitle")}
        description={
          sessionTarget ? t("sessionRevokeDescription", { device: sessionDeviceName(sessionTarget.session), name: sessionTarget.user.name }) : undefined
        }
        confirmLabel={t("sessionRevoke")}
        variant="danger"
        onConfirm={() => {
          if (sessionTarget) void handleSessionRevoke(sessionTarget);
        }}
        onCancel={() => setSessionTarget(null)}
      />
    </>
  );
}
