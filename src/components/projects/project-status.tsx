import { CustomSelect } from "@/components/custom-select";
import { GoalStatusLozenge } from "@/components/goals/goal-ui";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import {
  TARGET_STATUS_OPTIONS,
  TARGET_STATUS_UNSET,
  toCheckInStatus,
  type ProjectStatus,
} from "@/lib/projects/check-in";
import { LIB_FORMAT_NS, checkInLabel } from "@/components/i18n/lib-format";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Viên trạng thái check-in của dự án (EXC-1401) — đúng viên / nhãn / màu của Goal (GOAL_STATUS_META) + chữ nhỏ "Check-in dd/MM"
// (giờ VN) hoặc "Chưa check-in". Dòng danh sách Projects + đầu trang dự án. Tách riêng với viên trạng thái plan của Agent PO.
// Viên hiện nhãn theo ngôn ngữ (common.goalStatus, OGS-100); rê chuột / trình đọc màn hình có nhãn của ô chọn trạng thái ở tab Check-in.

export function ProjectCheckInStatus({
  status,
  updatedAt,
  className,
}: {
  status: ProjectStatus;
  /** ISO lúc check-in mới nhất; null = chưa check-in. */
  updatedAt: string | null;
  className?: string;
}) {
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const t = useTranslations("components.projects.projectStatus");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const viLabel = tlCheckInStatus(status);
  return (
    <span data-project-status={status} className={cn("inline-flex shrink-0 items-center gap-1.5", className)}>
      <GoalStatusLozenge status={status} title={t("trangThaiCheckIn", { viLabel })} />
      <span className="sr-only">{t("trangThaiCheckIn2", { viLabel })}</span>
      <span className="text-[12px] tabular-nums text-slate-600">{checkInLabel(tLib, updatedAt)}</span>
    </span>
  );
}

/**
 * Nhãn trạng thái của 1 chỉ tiêu (EXC-1828): màu của Key Result (GOAL_STATUS_META), chữ tiếng Việt theo spec mục 5
 * ("Đúng tiến độ", "Có rủi ro"… — chỉ tiêu chưa chọn lần nào hiện "Chưa cập nhật"). Danh sách Projects, khối Mục tiêu, check-in tuần.
 */
export function TargetStatusBadge({ status, className }: { status: ProjectStatus; className?: string }) {
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const t = useTranslations("components.projects.projectStatus");
  const label = tlCheckInStatus(status);
  return (
    <span
      data-target-status={status}
      title={t("trangThaiChiTieu", { label })}
      className={cn(
        "inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded px-1.5 py-px text-[11px] font-semibold leading-4",
        GOAL_STATUS_META[status].lozenge,
        className,
      )}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", GOAL_STATUS_META[status].dot)} />
      <span className="sr-only">{t("trangThai")} </span>
      {label}
    </span>
  );
}

/**
 * Ô chọn "Trạng thái" của 1 chỉ tiêu (check-in tuần bước 1, hộp Sửa chỉ tiêu): lựa chọn đầu "Chưa chọn" = giữ trạng thái cũ,
 * sau đó 6 trạng thái của Key Result. Chỉ hiện cho người sửa được chỉ tiêu — server vẫn kiểm.
 */
export function TargetStatusSelect({
  value,
  onChange,
  targetName,
  disabled,
  id,
}: {
  value: ProjectStatus | null;
  onChange: (next: ProjectStatus | null) => void;
  targetName: string;
  disabled?: boolean;
  id?: string;
}) {
  const tlTargetStatusOption = useTranslations("common.targetStatusOption");
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const t = useTranslations("components.projects.projectStatus");
  return (
    <CustomSelect
      id={id}
      size="sm"
      aria-label={t("trangThai2", { targetName })}
      value={value ?? TARGET_STATUS_UNSET}
      onChange={(v) => onChange(toCheckInStatus(v))}
      disabled={disabled}
      emptyText={t("khongCoTrangThaiKhop")}
      options={TARGET_STATUS_OPTIONS.map((o) => ({ ...o, label: tlTargetStatusOption(o.value || "none") })).map((o) => ({ ...o, label: tlCheckInStatus(o.value || "none") })).map((o) => ({ ...o, label: tlCheckInStatus(o.value || "none") })).map((o) => {
        const status = toCheckInStatus(o.value);
        return {
          ...o,
          leading: <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", status ? GOAL_STATUS_META[status].dot : "bg-slate-300")} />,
        };
      })}
    />
  );
}
