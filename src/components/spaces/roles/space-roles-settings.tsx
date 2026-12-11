"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { getSpacePermissionSettings, type SpacePermissionSettings, type SpaceRoleMemberView, type SpaceRoleView } from "@/actions/space-roles";
import { useLeaveGuard } from "@/components/permissions/use-leave-guard";
import { RoleMatrixTab } from "./role-matrix-tab";
import { RoleMembersTab, type PickerUser } from "./role-members-tab";
import { useTranslations } from "next-intl";

export type RolesTab = "members" | "matrix";

const TAB_PARAM = "tab";

interface SpaceRolesSettingsProps {
  spaceId: string;
  initial: SpacePermissionSettings;
  users: PickerUser[];
  initialTab: RolesTab;
}

/**
 * Trang Cài đặt space → Vai trò & phân quyền (docs/SPACE-ROLES.md). Giữ dữ liệu trang trong state; mỗi lần ghi nạp lại
 * bằng getSpacePermissionSettings. Hai tab luôn mount (ẩn tab không chọn) để nháp ma trận không mất khi chuyển tab.
 */
export function SpaceRolesSettings({ spaceId, initial, users, initialTab }: SpaceRolesSettingsProps) {
  const tr = useTranslations("components.spaces.roles.spaceRolesSettings");
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [tab, setTab] = useState<RolesTab>(initialTab);
  const [dirty, setDirty] = useState(false);

  const reload = useCallback(async () => {
    try {
      setSettings(await getSpacePermissionSettings(spaceId));
    } catch {
      // Mất quyền quản trị (vd tự đổi vai trò) → nạp lại trang, server hiện bản chỉ xem.
      router.refresh();
    }
  }, [spaceId, router]);

  const patchRoles = useCallback((update: (roles: SpaceRoleView[]) => SpaceRoleView[]) => {
    setSettings((prev) => ({ ...prev, roles: update(prev.roles) }));
  }, []);
  const patchMembers = useCallback((update: (members: SpaceRoleMemberView[]) => SpaceRoleMemberView[]) => {
    setSettings((prev) => ({ ...prev, members: update(prev.members) }));
  }, []);

  // Còn thay đổi chưa lưu ở ma trận → hỏi lại khi đóng tab / tải lại trang / bấm link sang trang khác.
  const leaveGuard = useLeaveGuard(dirty);

  function selectTab(next: RolesTab) {
    setTab(next);
    // Tab nằm trên URL (chia sẻ link / tải lại giữ tab) — không điều hướng lại trang.
    const url = new URL(window.location.href);
    if (next === "members") url.searchParams.delete(TAB_PARAM);
    else url.searchParams.set(TAB_PARAM, next);
    window.history.replaceState(window.history.state, "", url);
  }

  const tabs: { id: RolesTab; label: string; count: number }[] = [
    { id: "members", label: tr("thanhVien"), count: settings.members.length },
    { id: "matrix", label: tr("phanQuyen"), count: settings.roles.length },
  ];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={tr("vaiTroPhanQuyen")} className="flex items-center gap-1 border-b border-slate-200">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              id={`roles-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`roles-panel-${t.id}`}
              onClick={() => selectTab(t.id)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${
                active ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {t.label}
              <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${active ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>{t.count}</span>
              {t.id === "matrix" && dirty && (
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" title={tr("coThayDoiChuaLuu")}>
                  <span className="sr-only">{tr("coThayDoiChuaLuuB")}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div id="roles-panel-members" role="tabpanel" aria-labelledby="roles-tab-members" hidden={tab !== "members"}>
        <RoleMembersTab spaceId={spaceId} settings={settings} users={users} patchMembers={patchMembers} reload={reload} />
      </div>
      <div id="roles-panel-matrix" role="tabpanel" aria-labelledby="roles-tab-matrix" hidden={tab !== "matrix"}>
        <RoleMatrixTab spaceId={spaceId} settings={settings} patchRoles={patchRoles} reload={reload} onDirtyChange={setDirty} />
      </div>
      {leaveGuard}
    </div>
  );
}
