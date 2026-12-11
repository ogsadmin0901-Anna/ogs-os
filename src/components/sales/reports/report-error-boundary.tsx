"use client";

import { Component, useTransition, type ReactNode } from "react";
import { unstable_rethrow, useRouter } from "next/navigation";
import { RotateCw, TriangleAlert } from "lucide-react";
import { actionErrorMessage } from "@/lib/action-error";
import { BTN_SM_SECONDARY } from "@/components/sales/reports/report-ui";
import { useTranslations } from "next-intl";

// Ranh giới lỗi của phần nội dung báo cáo: lỗi khi tải (server action / server component) → khung báo lỗi tại chỗ
// (giữ tab + bộ lọc), câu báo lỗi qua actionErrorMessage (ActionError giữ câu tiếng Việt cả ở production).
// Đổi bộ lọc (resetKey đổi) → tự thử lại. Lỗi điều hướng của Next (redirect / notFound) ném tiếp lên trên.

interface Props {
  /** Đổi giá trị (vd query string) → xoá trạng thái lỗi. */
  resetKey: string;
  fallbackMessage: string;
  children: ReactNode;
}

interface State {
  error: unknown;
  hasError: boolean;
  resetKey: string;
}

export class ReportErrorBoundary extends Component<Props, State> {
  state: State = { error: null, hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    unstable_rethrow(error);
    return { error, hasError: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (props.resetKey === state.resetKey) return null;
    return { error: null, hasError: false, resetKey: props.resetKey };
  }

  private reset = () => this.setState({ error: null, hasError: false });

  render() {
    if (!this.state.hasError) return this.props.children;
    return <ReportErrorState message={actionErrorMessage(this.state.error, this.props.fallbackMessage)} onReset={this.reset} />;
  }
}

function ReportErrorState({ message, onReset }: { message: string; onReset: () => void }) {
  const t = useTranslations("components.sales.reports.reportErrorBoundary");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const retry = () =>
    startTransition(() => {
      router.refresh();
      onReset();
    });

  return (
    <div role="alert" data-testid="report-error" className="rounded-lg border border-red-200 bg-red-50/50 px-4 py-8 text-center">
      <TriangleAlert size={20} className="mx-auto text-red-600" aria-hidden />
      <p className="mt-2 text-[13px] font-semibold text-red-800">{t("khongTaiDuocBaoCao")}</p>
      <p className="mx-auto mt-0.5 max-w-md text-[13px] text-red-700">{message}</p>
      <button type="button" onClick={retry} disabled={pending} className={`${BTN_SM_SECONDARY} mt-4`}>
        <RotateCw size={13} className={pending ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
        {t("thuLai")}
      </button>
    </div>
  );
}
