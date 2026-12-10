import { getSpace } from "@/actions/spaces";
import { SettingsNav } from "@/components/spaces/settings-nav";
import { requireAuth } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  const [space, session] = await Promise.all([getSpace(spaceId), requireAuth()]);

  return (
    <div className="flex flex-col gap-3 md:flex-row md:gap-4">
      <SettingsNav spaceId={spaceId} spaceType={space?.type ?? "SCRUM"} isAdmin={isSystemAdmin(session)} />
      <div className="flex-1 min-w-0">
        {children}
      </div>
    </div>
  );
}
