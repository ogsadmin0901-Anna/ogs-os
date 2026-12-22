"use client";

import { FeedbackFormPanel } from "@/components/feedback-widget";

/** Tab "Gửi góp ý" của trang /feedback (OGS-214): đúng form của nút góp ý góc màn hình, hiện thẳng trong trang. */
export function FeedbackSendTab() {
  return <FeedbackFormPanel open inline onClose={() => {}} />;
}
