import { forbidden, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";
import { findFeedbackSpace } from "@/lib/feedback-space";
import { v63RoleOf } from "@/lib/rbac/forbidden";
import { PageBanner, OsTabs } from "@/components/os/os-ui";
import { UnderConstruction } from "@/components/os/under-construction";
import { FeedbackSendTab } from "@/components/feedback/feedback-send-tab";
import { feedbackTabAllowed, parseFeedbackTab, visibleFeedbackTabs, type FeedbackTab } from "@/lib/app-shell/v63-frame-model";

// Trang Gửi góp ý (OGS-214 — khung V6.3), mở từ mục "Trợ giúp và Gửi góp ý" của menu Account. 4 tab ?tab=: send (Gửi góp ý — form của
// nút góp ý góc màn hình, luồng gửi giữ nguyên) · mine (Góp ý của tôi) · inbox (Hộp góp ý — mọi vai) · admin (chỉ CEO; vai khác mở link
// → màn Không có quyền 403). 3 tab sau "Đang xây dựng".
// Link cũ /feedback?selected=<id> → vẫn chuyển sang tab Feedback của space phát triển như trước (chỉ thành viên space đó / ADMIN).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function FeedbackPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  const params = await searchParams;
  const selected = Array.isArray(params.selected) ? params.selected[0] : params.selected;
  if (typeof selected === "string" && selected) {
    const space = await findFeedbackSpace();
    if (!space || !(await canAccessSpace(session, space.id))) redirect("/calendar");
    redirect(`/spaces/${space.id}/feedback?selected=${encodeURIComponent(selected)}`);
  }

  const [role, t] = await Promise.all([v63RoleOf(session.user.id), getTranslations("app.dashboard.feedback.page")]);
  const tab = parseFeedbackTab(params.tab);
  if (!feedbackTabAllowed(tab, role)) forbidden();
  const label: Record<FeedbackTab, string> = { send: t("tabSend"), mine: t("tabMine"), inbox: t("tabInbox"), admin: t("tabAdmin") };
  const tabs = visibleFeedbackTabs(role).map((key) => ({ key, label: label[key], href: key === "send" ? "/feedback" : `/feedback?tab=${key}` }));
  return (
    <div data-page="feedback" data-feedback-tab={tab}>
      <PageBanner title={t("title")} />
      <OsTabs ariaLabel={t("tabsLabel")} active={tab} tabs={tabs} />
      {tab === "send" ? <FeedbackSendTab /> : <UnderConstruction title={label[tab]} tab />}
    </div>
  );
}
