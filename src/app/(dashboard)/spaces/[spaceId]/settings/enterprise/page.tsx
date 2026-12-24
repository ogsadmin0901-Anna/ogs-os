import { notFound } from "next/navigation";
import { getSecurityLevels, getAutomationRules, getSlaDefinitions, getNotificationRules } from "@/actions/enterprise";
import { getSpaceMembers } from "@/actions/spaces";
import { withoutSystemUsers } from "@/lib/system-users-server";
import { EnterpriseSettings } from "@/components/spaces/enterprise-settings";
import { requireAuth } from "@/lib/require-auth";
import { getSpaceConfigAccess } from "@/lib/authz";

export default async function EnterpriseSettingsPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const session = await requireAuth();
  // Cài đặt nâng cao = quyền quản lý space (Owner / Admin) — thành viên thường thấy thông báo thay vì trang lỗi.
  const access = await getSpaceConfigAccess(session, spaceId).catch(() => null);
  if (!access) notFound();
  if (!access.canManage) {
    return (
      <div className="max-w-5xl rounded-lg border border-slate-200 bg-white px-5 py-6 text-[13px] text-slate-600">
        Chỉ Owner của space hoặc Admin mới xem và chỉnh được phần cài đặt nâng cao.
      </div>
    );
  }
  const [security, automation, sla, notifications, members] = await Promise.all([
    getSecurityLevels(spaceId),
    getAutomationRules(spaceId),
    getSlaDefinitions(spaceId),
    getNotificationRules(spaceId),
    getSpaceMembers(spaceId).then(withoutSystemUsers),
  ]);

  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="text-[20px] font-bold text-slate-900">Enterprise Features</h1>
        <p className="text-[13px] text-slate-500 mt-1">Security levels, automation, SLA, notification rules</p>
      </div>
      <EnterpriseSettings
        spaceId={spaceId}
        security={security}
        automation={automation}
        sla={sla}
        notifications={notifications}
        members={members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }))}
      />
    </div>
  );
}
