"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createUser, updateUser, deleteUser, toggleLockUser } from "@/actions/users";
import { actionErrorMessage } from "@/lib/action-error";
import { UserContactCell, UserIdentityCell } from "@/components/users/user-cells";

interface User {
  id: string;
  name: string;
  username: string;
  role: string;
  locked: boolean;
  createdAt: Date;
  avatarUrl?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  contactEmail?: string | null;
}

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

const ROLE_OPTIONS = [
  { value: "ADMIN", label: "Admin" },
  { value: "QA", label: "QA" },
  { value: "DEV", label: "Dev" },
  // OGS-127: loại tài khoản SALE hiện "Business Development" (mã nội bộ giữ SALE) — cùng tên role ở tab Phân quyền.
  { value: "SALE", label: "Business Development" },
  { value: "OPERATION", label: "Operation" },
];

/** Nhãn loại tài khoản hiện ở bảng (giá trị enum → tên). Ngoài danh sách (vd SYSTEM) → hiện nguyên mã. */
const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLE_OPTIONS.map((o) => [o.value, o.label]));

/** Quyền của người xem — chỉ để ẩn nút; server (actions/users) kiểm lại từng thao tác. */
export interface UserManagementPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** roles.manage — chọn role khi tạo (không có: role mặc định DEV) + đổi role của user khác (chỉ Admin tự đổi role mình). */
  canChangeRole: boolean;
}

export function UserManagement({
  users,
  currentUserId,
  permissions,
}: {
  users: User[];
  currentUserId: string;
  permissions: UserManagementPermissions;
}) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedRole, setSelectedRole] = useState<string>("DEV");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [confirmTarget, setConfirmTarget] = useState<User | null>(null);
  const dialogTitleId = useId();
  const dialogRef = useFocusTrap<HTMLDivElement>({ active: dialogOpen });
  // Chỉ ADMIN mới cấp được role Admin / sửa, khoá, xoá tài khoản Admin (server chặn trong actions/users — ở đây chỉ ẩn nút).
  const isAdmin = users.some((u) => u.id === currentUserId && u.role === "ADMIN");
  const canManage = (user: User) => isAdmin || user.role !== "ADMIN";
  const roleOptions = isAdmin ? ROLE_OPTIONS : ROLE_OPTIONS.filter((o) => o.value !== "ADMIN");
  // Chọn / đổi role cần roles.manage (không có: tạo user với role mặc định DEV); chỉ Admin tự đổi role của mình.
  const roleEditable = permissions.canChangeRole && (isAdmin || !editingUser || editingUser.id !== currentUserId);

  // Close the user create/edit modal on Escape.
  useEffect(() => {
    if (!dialogOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDialogOpen(false);
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [dialogOpen]);

  const filtered = users.filter((u) => {
    if (search && !u.name.toLowerCase().includes(search.toLowerCase()) && !u.username.toLowerCase().includes(search.toLowerCase())) return false;
    if (roleFilter !== "all" && u.role !== roleFilter) return false;
    return true;
  });

  function openCreate() {
    setEditingUser(null);
    setSelectedRole("DEV");
    setDialogOpen(true);
  }

  function openEdit(user: User) {
    setEditingUser(user);
    setSelectedRole(user.role);
    setDialogOpen(true);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
          ...(roleEditable ? { role: data.role } : {}),
        };
        if (data.password) updateData.password = data.password;
        await updateUser(editingUser.id, updateData);
        toast.success("User updated");
      } else {
        await createUser(data as Parameters<typeof createUser>[0]);
        toast.success("User created");
      }
      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Something went wrong"));
    } finally {
      setLoading(false);
    }
  }

  function requestDelete(user: User) {
    if (user.id === currentUserId) {
      toast.error("Cannot delete yourself");
      return;
    }
    setConfirmTarget(user);
  }

  async function handleDelete(user: User) {
    setConfirmTarget(null);
    try {
      await deleteUser(user.id);
      toast.success("User deleted");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to delete"));
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <svg className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="8" />
            <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
          </svg>
          <Input
            placeholder="Search name or username..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-[13px] focus:border-blue-500 focus:bg-white"
          />
        </div>
        <div className="w-[120px]">
          <CustomSelect
            value={roleFilter}
            onChange={setRoleFilter}
            placeholder="All Roles"
            options={[{ value: "all", label: "All Roles" }, ...ROLE_OPTIONS]}
          />
        </div>
        {permissions.canCreate && (
          <div className="ml-auto">
            <Button
              onClick={openCreate}
              className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm hover:bg-blue-700"
            >
              Add User
            </Button>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Name</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Username</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Liên hệ</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400" title="Quyền hệ thống">Role</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Status</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Created</TableHead>
              <TableHead className="w-[160px] text-[12px] font-semibold uppercase tracking-wider text-slate-400">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((user) => (
              <TableRow key={user.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80">
                <TableCell><UserIdentityCell userId={user.id} name={user.name} avatarUrl={user.avatarUrl} jobTitle={user.jobTitle} /></TableCell>
                <TableCell className="text-[13px] text-slate-600">{user.username}</TableCell>
                <TableCell><UserContactCell phone={user.phone} contactEmail={user.contactEmail} /></TableCell>
                <TableCell>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ROLE_BADGE[user.role] ?? "bg-slate-100 text-slate-600"}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${ROLE_DOT[user.role] ?? "bg-slate-400"}`} />
                    {ROLE_LABEL[user.role] ?? user.role}
                  </span>
                </TableCell>
                <TableCell>
                  {user.locked ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" /> Locked
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-green-500" /> Active
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-[13px] text-slate-400">
                  {formatDate(user.createdAt)}
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    {permissions.canEdit && canManage(user) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEdit(user)}
                        className="h-8 px-2.5 text-[12px] font-medium text-slate-600 transition-colors hover:text-blue-600 hover:bg-blue-50"
                      >
                        Edit
                      </Button>
                    )}
                    {user.id !== currentUserId && canManage(user) && (
                      <>
                        {permissions.canEdit && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            try {
                              const result = await toggleLockUser(user.id);
                              toast.success(result.locked ? "User locked" : "User unlocked");
                              router.refresh();
                            } catch (err) {
                              toast.error(actionErrorMessage(err, "Failed"));
                            }
                          }}
                          className={`h-8 px-2.5 text-[12px] font-medium transition-colors ${
                            user.locked
                              ? "text-green-500 hover:text-green-700 hover:bg-green-50"
                              : "text-amber-500 hover:text-amber-700 hover:bg-amber-50"
                          }`}
                        >
                          {user.locked ? "Unlock" : "Lock"}
                        </Button>
                        )}
                        {permissions.canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2.5 text-[12px] font-medium text-red-400 transition-colors hover:text-red-600 hover:bg-red-50"
                            onClick={() => requestDelete(user)}
                          >
                            Delete
                          </Button>
                        )}
                      </>
                    )}
                  </div>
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
            className="relative w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <h2 id={dialogTitleId} className="mb-4 text-lg font-semibold tracking-tight text-slate-900">
              {editingUser ? "Edit User" : "Add User"}
            </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-[13px] font-medium text-slate-700">Name</Label>
              <Input
                id="name"
                name="name"
                defaultValue={editingUser?.name}
                required
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="username" className="text-[13px] font-medium text-slate-700">Username</Label>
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
                Password{editingUser ? " (leave empty to keep current)" : ""}
              </Label>
              <PasswordInput
                id="password"
                name="password"
                required={!editingUser}
                minLength={6}
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[13px] font-medium text-slate-700">Role</Label>
              {roleEditable ? (
                <CustomSelect
                  value={selectedRole}
                  onChange={setSelectedRole}
                  options={roleOptions}
                />
              ) : (
                <p className="text-[13px] text-slate-600">
                  {editingUser?.role ?? selectedRole}
                  <span className="ml-2 text-[12px] text-slate-400">— đổi role cần quyền quản lý role</span>
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="h-10 border-slate-200 px-4 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="h-10 bg-blue-600 px-4 text-[13px] font-medium shadow-sm transition-all duration-200 hover:bg-blue-700 hover:shadow-md"
              >
                {loading
                  ? "Saving..."
                  : editingUser
                    ? "Update"
                    : "Create"}
              </Button>
            </div>
          </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete user?"
        description={
          confirmTarget
            ? `Delete user ${confirmTarget.name}? This cannot be undone.`
            : undefined
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          if (confirmTarget) handleDelete(confirmTarget);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  );
}
