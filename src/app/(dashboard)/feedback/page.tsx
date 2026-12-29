import { forbidden, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace, isId } from "@/lib/authz";
import { findFeedbackSpace } from "@/lib/feedback-space";
import { v63RolesOf } from "@/lib/rbac/forbidden";
import { OsTabs } from "@/components/os/os-ui";
import { UnderConstruction } from "@/components/os/under-construction";
import { FeedbackSendTab } from "@/components/feedback/feedback-send-tab";
import { FeedbackBoxView } from "@/components/feedback/feedback-box-view";
import { getFeedbackInbox, getMyFeedback } from "@/actions/feedback";
import { countUnseenFeedback, isOwnBoxFeedback } from "@/lib/feedback-box";
import { feedbackInboxHref, feedbackMineHref } from "@/lib/feedback-box-model";
import { feedbackTabAllowed, parseFeedbackTab, visibleFeedbackTabs, type FeedbackTab } from "@/lib/app-shell/v63-frame-model";

// Trang Gửi góp ý (OGS-214 — khung V6.3), mở từ mục "Trợ giúp và Gửi góp ý" của menu Account. 4 tab ?tab=: send (Gửi góp ý — form của
// nút góp ý góc màn hình) · mine (Góp ý của tôi — OGS-265: chỉ góp ý của chính mình) · inbox (Hộp góp ý — OGS-265: chỉ CEO/Admin = vai CEO
// V6.3 hoặc ADMIN hệ thống; người khác mở link → màn Không có quyền 403) · admin (chỉ CEO, "Đang xây dựng").
// ?selected=<id> mở chi tiết góp ý ngay trong tab. Link cũ không có ?tab= → CEO/Admin vào Hộp góp ý; người gửi vào Góp ý của tôi; còn lại
// chuyển sang tab Feedback của space phát triển như trước (chỉ thành viên space đó / ADMIN).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function FeedbackPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await requireAuth().catch(() => null);
  if (!session) redirect("/login");
  const params = await searchParams;
  const rawSelected = Array.isArray(params.selected) ? params.selected[0] : params.selected;
  const selected = isId(rawSelected) ? rawSelected : null;

  const [role, t] = await Promise.all([v63RolesOf(session.user.id), getTranslations("app.dashboard.feedback.page")]);
  const systemAdmin = session.user.role === "ADMIN";
  const boxAdmin = feedbackTabAllowed("inbox", role, systemAdmin);

  if (selected && params.tab === undefined) {
    if (boxAdmin) redirect(feedbackInboxHref(selected));
    if (await isOwnBoxFeedback(session.user.id, selected)) redirect(feedbackMineHref(selected));
    const space = await findFeedbackSpace();
    if (!space || !(await canAccessSpace(session, space.id))) redirect("/calendar");
    redirect(`/spaces/${space.id}/feedback?selected=${encodeURIComponent(selected)}`);
  }

  const tab = parseFeedbackTab(params.tab);
  if (!feedbackTabAllowed(tab, role, systemAdmin)) forbidden();

  const [mine, inbox, unseen] = await Promise.all([
    tab === "mine" ? getMyFeedback() : null,
    tab === "inbox" ? getFeedbackInbox() : null,
    boxAdmin ? countUnseenFeedback() : 0,
  ]);
  const label: Record<FeedbackTab, string> = { send: t("tabSend"), mine: t("tabMine"), inbox: t("tabInbox"), admin: t("tabAdmin") };
  const tabs = visibleFeedbackTabs(role, systemAdmin).map((key) => ({
    key,
    label: label[key],
    href: key === "send" ? "/feedback" : `/feedback?tab=${key}`,
    ...(key === "inbox" && unseen > 0 ? { count: unseen } : {}),
  }));
  return (
    <div data-page="feedback" data-feedback-tab={tab}>
      <OsTabs ariaLabel={t("tabsLabel")} active={tab} tabs={tabs} />
      {tab === "send" ? (
        <FeedbackSendTab />
      ) : mine ? (
        <FeedbackBoxView key="mine" mode="mine" items={mine} selectedId={selected} />
      ) : inbox ? (
        <FeedbackBoxView key="inbox" mode="inbox" items={inbox} selectedId={selected} />
      ) : (
        <UnderConstruction title={label[tab]} tab />
      )}
    </div>
  );
}
