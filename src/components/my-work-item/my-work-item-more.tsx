"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { PrivateWorkToggle } from "@/components/spaces/private-work-toggle";
import { TaskProgressField } from "@/components/spaces/task-progress-field";
import { WorkReminderRow } from "@/components/spaces/task-fields/work-reminder-row";
import { UserAvatar } from "@/components/ui/user-avatar";
import { DmyDateInput } from "@/components/my-work-item/dmy-date-input";
import { dmyOf, formatDmy, formatDmyTime, ymdOfDateOnly } from "@/lib/my-work-item/my-work-item-model";
import { privateAssigneeBlocked } from "@/lib/private-work-model";
import { isWorkStatus } from "@/lib/work-item-status";
import { creationSourceText, type CreationSource } from "@/lib/work-item-source-model";
import type { Translate } from "@/i18n/translate";
import { cn } from "@/lib/utils";
import { RolloverBadge } from "@/components/task-row/rollover-badge";

// OGS-242: mục "Thêm" của màn việc gọn — thu gọn, mặc định đóng. Gom các trường người làm ít dùng: Dự án, Ưu tiên, % tiến độ, Ngày bắt
// đầu, Nhắc hạn, Người phối hợp, Riêng tư (chỉ người tạo — OGS-175), Lịch sử; "Trường nâng cao" chỉ Admin hệ thống (như form gọn OGS-132).
// Quyền sửa từng ô giữ như trang việc (fieldset khoá khi không sửa được việc; máy chủ vẫn kiểm).

type AutoSave = (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;

export interface MoreActivity {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date | string;
  user: { id: string; name: string; avatarUrl?: string | null };
}

export interface MyWorkItemMoreProps {
  workItemId: string;
  canEdit: boolean;
  status: string;
  onStatus: (status: string) => void;
  projectName: string | null;
  priority: string;
  progress: number | null;
  subtasks: readonly { id: string; status: string; progress?: number | null }[];
  startDate: Date | string | null;
  /** OGS-312: số lần hệ thống tự dời Ngày làm — nhãn "dời N lần" khi ≥ 1. */
  rolloverCount?: number;
  /** Đổi Hạn / người làm / trạng thái → Nhắc hạn tải lại. */
  reminderKey: string;
  collaborators: readonly { id: string; name: string }[];
  isPrivate: boolean;
  viewerIsCreator: boolean;
  assigneeId: string;
  reporterId: string;
  isSystemAdmin: boolean;
  estimate: number | null;
  reporterName: string | null;
  /** OGS-348: "Nguồn tạo" (getWorkItem) — null = không rõ → "—". Ai xem được việc đều thấy, không sửa được. */
  creationSource: CreationSource | null;
  sprintName: string | null;
  createdAt: Date | string;
  activities: readonly MoreActivity[];
  /** Tên người theo id (lịch sử đổi người làm…). */
  personName: (id: string) => string | null;
  statusLabel: (status: string) => string;
  autoSave: AutoSave;
}

const PRIORITY_KEYS = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
const PRIORITY_LABEL_KEY: Record<string, string> = { CRITICAL: "uuTienKhanCap", HIGH: "uuTienCao", MEDIUM: "uuTienTrungBinh", LOW: "uuTienThap" };
const PERSON_FIELDS = new Set(["assigneeId", "reporterId", "managerId"]);
const FIELD_LABEL_KEY: Record<string, string> = {
  status: "truongTrangThai",
  priority: "truongUuTien",
  assigneeId: "truongPic",
  reporterId: "truongNguoiTao",
  createdVia: "truongNguonTao", // i18n-ignore — khoá trường lịch sử → khoá chữ
  managerId: "truongNguoiPhuTrach",
  estimate: "truongUocLuong",
  deadline: "truongHan",
  deadlineAt: "truongHan",
  title: "truongTenViec", // i18n-ignore — khoá trường lịch sử → khoá chữ
};

export function MyWorkItemMore(props: MyWorkItemMoreProps) {
  const t = useTranslations("components.myWorkItem.more");
  const [open, setOpen] = useState(false);
  const [priority, setPriority] = useState(props.priority);
  const [startDate, setStartDate] = useState(ymdOfDateOnly(props.startDate));
  const [isPrivate, setIsPrivate] = useState(props.isPrivate);
  const [estimate, setEstimate] = useState(props.estimate?.toString() ?? "");
  const privateBlocked = privateAssigneeBlocked({ isPrivate, assigneeId: props.assigneeId, ownerId: props.reporterId || null });

  const onPriority = (v: string) => { const prev = priority; setPriority(v); void props.autoSave({ priority: v }, () => setPriority(prev)); };
  const onStartDate = (ymd: string) => { const prev = startDate; setStartDate(ymd); void props.autoSave({ startDate: ymd || null }, () => setStartDate(prev)); };
  const onPrivate = (v: boolean) => {
    const prev = isPrivate;
    setIsPrivate(v);
    if (privateAssigneeBlocked({ isPrivate: v, assigneeId: props.assigneeId, ownerId: props.reporterId || null })) return;
    void props.autoSave({ isPrivate: v }, () => setIsPrivate(prev));
  };
  const onEstimate = () => {
    const next = estimate.trim();
    if (next === (props.estimate?.toString() ?? "")) return;
    const value = next ? Number(next.replace(",", ".")) : null;
    if (value !== null && (!Number.isFinite(value) || value < 0)) { setEstimate(props.estimate?.toString() ?? ""); return; }
    void props.autoSave({ estimate: value }, () => setEstimate(props.estimate?.toString() ?? ""));
  };

  const panelId = `more-${props.workItemId}`;
  return (
    <section className="rounded-xl border border-slate-200 bg-white" data-my-work-more>
      <h2>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={panelId}
          className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-[14px] font-semibold text-slate-800 hover:bg-slate-50 sm:text-[13px]">
          <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-slate-400 transition-transform", open ? "" : "-rotate-90")} />
          {t("them")}
          <span className="ml-auto text-[12px] font-normal text-slate-500">{t("themMoTa")}</span>
        </button>
      </h2>
      {open && (
        <div id={panelId} className="space-y-1 border-t border-slate-100 px-3 py-2">
          <fieldset disabled={!props.canEdit} className="min-w-0 space-y-1">
            <Row label={t("duAn")}><span className="text-[13px] text-slate-700">{props.projectName ?? "—"}</span></Row>
            <Row label={t("uuTien")}>
              <CustomSelect value={priority} onChange={onPriority} size="sm" aria-label={t("uuTien")}
                options={PRIORITY_KEYS.map((p) => ({ value: p, label: t(PRIORITY_LABEL_KEY[p]) }))} />
            </Row>
            <Row label={t("tienDo")}>
              <TaskProgressField task={{ kind: "item", id: props.workItemId }} status={props.status} progress={props.progress}
                subtasks={props.subtasks} onSaved={(r) => props.onStatus(r.status)} />
            </Row>
            <Row label={t("ngayBatDau")}>
              <div className="flex min-w-0 flex-col gap-1">
                <DmyDateInput value={startDate} onSave={onStartDate} disabled={!props.canEdit} label={t("ngayBatDau")} />
                {/* OGS-312: việc chưa xong đã tự dời Ngày làm N lần. */}
                <RolloverBadge count={props.rolloverCount} />
              </div>
            </Row>
          </fieldset>
          <WorkReminderRow workItemId={props.workItemId} refreshKey={props.reminderKey} labelWidth={120} />
          <Row label={t("nguoiPhoiHop")}>
            <span className="text-[13px] text-slate-700">{props.collaborators.length > 0 ? props.collaborators.map((c) => c.name).join(", ") : "—"}</span>
          </Row>
          {/* OGS-348: mọi người xem được việc đều thấy (Người tạo / Ngày tạo ở "Trường nâng cao" chỉ Admin hệ thống). */}
          <Row label={t("nguonTao")}>
            <span className="text-[13px] text-slate-700" data-creation-source>{props.creationSource ? creationSourceText(props.creationSource, t("ketNoiAi")) : "—"}</span>
          </Row>
          {props.viewerIsCreator && (
            <div className="py-1">
              <PrivateWorkToggle checked={isPrivate} onChange={onPrivate} disabled={!props.canEdit} assigneeBlocked={privateBlocked} />
            </div>
          )}
          {props.isSystemAdmin && (
            <div className="mt-2 rounded-lg border border-dashed border-slate-200 px-2.5 py-2" data-my-work-advanced>
              <p className="mb-1 text-[12px] font-semibold text-slate-600">{t("truongNangCao")}</p>
              <fieldset disabled={!props.canEdit} className="min-w-0 space-y-1">
                <Row label={t("uocLuongGio")}>
                  <input type="text" inputMode="decimal" value={estimate} aria-label={t("uocLuongGio")} onChange={(e) => setEstimate(e.target.value)}
                    onBlur={onEstimate} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                    className="h-11 w-[96px] rounded-md border border-slate-200 px-2.5 text-[14px] tabular-nums focus:border-blue-400 focus:outline-none sm:h-9 sm:text-[13px]" />
                </Row>
              </fieldset>
              <Row label={t("nguoiTao")}><span className="text-[13px] text-slate-700">{props.reporterName ?? "—"}</span></Row>
              <Row label={t("sprint")}><span className="text-[13px] text-slate-700">{props.sprintName ?? "—"}</span></Row>
              <Row label={t("ngayTao")}><span className="text-[13px] tabular-nums text-slate-700">{formatDmy(props.createdAt)}</span></Row>
            </div>
          )}
          <History activities={props.activities} personName={props.personName} statusLabel={props.statusLabel} />
        </div>
      )}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 py-1 sm:flex-row sm:items-center sm:gap-3">
      <span className="shrink-0 text-[12px] font-medium text-slate-500 sm:w-[120px]">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function historyValue(t: Translate, props: Pick<MyWorkItemMoreProps, "personName" | "statusLabel">, field: string, value: string | null): string {
  if (!value) return "—";
  if (field === "status" && isWorkStatus(value)) return props.statusLabel(value);
  if (field === "priority" && PRIORITY_LABEL_KEY[value]) return t(PRIORITY_LABEL_KEY[value]);
  if (PERSON_FIELDS.has(field)) return props.personName(value) ?? value;
  if (field === "deadline") return dmyOf(value) || value;
  return value;
}

function History({ activities, personName, statusLabel }: { activities: readonly MoreActivity[] } & Pick<MyWorkItemMoreProps, "personName" | "statusLabel">) {
  const t = useTranslations("components.myWorkItem.more");
  return (
    <div className="border-t border-slate-100 pt-2" data-my-work-history>
      <p className="mb-1 text-[12px] font-semibold text-slate-600">{t("lichSu", { count: activities.length })}</p>
      {activities.length === 0 ? (
        <p className="py-2 text-[12px] text-slate-500">{t("chuaCoLichSu")}</p>
      ) : (
        <ul className="space-y-1.5">
          {activities.map((a) => (
            <li key={a.id} className="flex items-start gap-2 text-[12px]">
              <UserAvatar name={a.user.name} avatarUrl={a.user.avatarUrl} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-600" />
              <div className="min-w-0 flex-1 break-words">
                <span className="font-medium text-slate-700">{a.user.name}</span>{" "}
                <span className="text-slate-500">{t("daDoi")}</span>{" "}
                <span className="font-medium text-slate-700">{FIELD_LABEL_KEY[a.field] ? t(FIELD_LABEL_KEY[a.field]) : a.field}</span>
                <span className="text-slate-500">: {historyValue(t, { personName, statusLabel }, a.field, a.oldValue)} → {historyValue(t, { personName, statusLabel }, a.field, a.newValue)}</span>
                <div className="text-[11px] tabular-nums text-slate-500">{formatDmyTime(a.createdAt)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
