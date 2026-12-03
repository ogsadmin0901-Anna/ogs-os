import { getReleases } from "@/actions/releases";
import { getWorkItems } from "@/actions/work-items";
import { getSpace } from "@/actions/spaces";
import { ReleasesView } from "@/components/spaces/releases-view";

export default async function ReleasesPage({ params }: { params: Promise<{ spaceId: string }> }) {
  const { spaceId } = await params;
  const [releases, stories, space] = await Promise.all([
    getReleases(spaceId),
    getWorkItems({ spaceId }),
    getSpace(spaceId),
  ]);

  return (
    <ReleasesView
      releases={releases}
      allStories={stories}
      spaceId={spaceId}
      spaceKey={space?.key ?? "TASK"}
    />
  );
}
