import { getSpace } from "@/actions/spaces";
import { SettingsNav } from "@/components/spaces/settings-nav";

export default async function SettingsLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  const space = await getSpace(spaceId);

  return (
    <div className="flex flex-col gap-3 md:flex-row md:gap-4">
      <SettingsNav spaceId={spaceId} spaceType={space?.type ?? "SCRUM"} />
      <div className="flex-1 min-w-0">
        {children}
      </div>
    </div>
  );
}
