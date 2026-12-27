import { redirect } from "next/navigation";
import { getReleases } from "@/actions/releases";
import { getWorkItems } from "@/actions/work-items";
import { getSpace } from "@/actions/spaces";
import { ReleasesView } from "@/components/spaces/releases-view";
import { isProjectSpaceType, pickReleaseForRedirect, releasesRedirectHref } from "@/lib/space-work-filter";

export default async function ReleasesPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ spaceId }, sp] = await Promise.all([params, searchParams]);
  const space = await getSpace(spaceId);
  // OGS-284: space loại Dự án không còn tab Bản phát hành — link cũ về Danh sách lọc theo Phiên bản (phiên bản đang làm / sắp phát hành
  // gần nhất). Trang chi tiết 1 bản phát hành (/releases/<id>) vẫn mở như cũ.
  if (space && isProjectSpaceType(space.type)) {
    const releases = await getReleases(spaceId);
    redirect(releasesRedirectHref(spaceId, sp, pickReleaseForRedirect(releases)));
  }
  const [releases, stories] = await Promise.all([
    getReleases(spaceId),
    getWorkItems({ spaceId }),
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
