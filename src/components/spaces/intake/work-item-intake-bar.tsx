"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { decideIntake, getIntakeDecisionInfo, setDiscoveryProject } from "@/actions/work-item-intake";
import { actionErrorMessage } from "@/lib/action-error";
import { WorkItemIntakeDeclineDialog } from "@/components/spaces/intake/work-item-intake-decline-dialog";
import { WorkItemIntakeAcceptDialog } from "@/components/spaces/intake/work-item-intake-accept-dialog";
import { WorkItemDiscoveryBlock, WorkItemDiscoveryWait } from "@/components/spaces/intake/work-item-discovery-block";
import { availableIntakeActions, DISCOVERY_SPACE_TYPE, INTAKE_BADGE, INTAKE_TRANSITIONS, isProposableTypeName, isStampedDecision, type IntakeAction, type IntakeDecision, type IntakeDecisionInfo, type WorkItemIntake } from "@/lib/intake";
import type { IntakeDecisionInput } from "@/lib/validations/intake";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

/*
 * Discovery trên các màn có sẵn (panel work item, menu •••, dòng backlog):
 *  - useWorkItemIntakeDecision: trạng thái intake của 1 item + quyết định (optimistic, trả lại khi server từ chối).
 *  - WorkItemIntakeBar: thanh phẳng trên đầu panel cho item CHƯA vào Backlog (CẦN QUYẾT ĐỊNH / TIẾP THEO / ĐỂ SAU /
 *    KHÔNG LÀM).
 *    "Không làm…" dùng chung hộp của tab Discovery (work-item-intake-decline-dialog).
 *  - sendWorkItemBackToDiscovery: "Đưa về Discovery" (ACCEPTED → PROPOSED) dùng chung cho menu / dòng backlog.
 * Server quyết định nút nào bật (getIntakeDecisionInfo) và kiểm lại mọi quyết định (decideIntake).
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const DECIDE_FALLBACK = (tr: Translate) => (tr("khongCapNhatDuocDiscovery"));

/** "vừa xong" · "5 phút" · "3 giờ" · "3 ngày" · "2 tuần" · "4 tháng" (đã bao lâu). */
export function intakeAge(tr: Translate, date: Date | string, now: number = Date.now()): string {
  const diff = Math.max(0, now - new Date(date).getTime());
  if (diff < MINUTE_MS) return tr("vuaXong");
  if (diff < HOUR_MS) return tr("phut", { value: Math.floor(diff / MINUTE_MS) });
  if (diff < DAY_MS) return tr("gio", { value: Math.floor(diff / HOUR_MS) });
  const days = Math.floor(diff / DAY_MS);
  if (days < WEEK_DAYS) return tr("ngay", { days });
  if (days < MONTH_DAYS) return tr("tuan", { value: Math.floor(days / WEEK_DAYS) });
  return tr("thang", { value: Math.floor(days / MONTH_DAYS) });
}

/** Lozenge intake (cùng dạng, cùng cỡ 12px với chip trạng thái ở đầu chi tiết việc — OGS-279). */
export function IntakeLozenge({ intake, className = "" }: { intake: WorkItemIntake; className?: string }) {
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntakeLozenge = useTranslations("common.intake.lozenge");
  return (
    <span title={tlIntakeHint(intake)}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-semibold ${INTAKE_BADGE[intake]} ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {tlIntakeLozenge(intake)}
    </span>
  );
}

/** "Đưa về Discovery" cho 1 item (toast kết quả). true = thành công. */
export async function sendWorkItemBackToDiscovery(tr: Translate, workItemId: string, fallbackKey: string): Promise<boolean> {
  try {
    const result = await decideIntake({ decision: "SEND_BACK", ids: [workItemId] });
    toast.success(tr("toastDecision.SEND_BACK", { key: result.updated[0]?.key ?? fallbackKey }));
    return true;
  } catch (err) {
    toast.error(actionErrorMessage(err, tr("khongDuaVeDiscoveryDuoc")));
    return false;
  }
}

// ---------- Hook ----------

interface UseWorkItemIntakeOptions {
  workItemId: string;
  /** intake của item lúc tải (thiếu → ACCEPTED, giá trị mặc định của cột). */
  initialIntake?: WorkItemIntake | null;
  /** Tên loại work item — loại không vào Discovery được (Epic / Bug / Deal / Subtask) thì không hỏi server. */
  typeName?: string | null;
  /** Sau khi quyết định thành công (đã toast). */
  onChanged?: (next: WorkItemIntake, decision: IntakeDecision) => void;
}

export interface WorkItemIntakeController {
  intake: WorkItemIntake;
  info: IntakeDecisionInfo | null;
  /** Lỗi tải thông tin quyết định (null = không lỗi). */
  loadError: string | null;
  /** Quyết định đang gửi (null = rảnh). */
  busy: IntakeDecision | null;
  /** Các nút người xem bấm được (server quyết định; [] khi chưa tải / không có quyền). */
  actions: IntakeAction[];
  /**
   * Quyết định. "Làm ngay" cho mục chưa gắn dự án (space có dự án) → mở hộp chọn dự án thay vì gửi ngay (trả false); hộp xác nhận gọi lại
   * kèm `projectId`.
   */
  decide: (decision: IntakeDecision, note?: string, projectId?: string) => Promise<boolean>;
  /** Mở hộp "Không làm…". */
  requestDecline: () => void;
  /** Hộp "Không làm…" + hộp "Làm ngay" (chọn dự án) — render ở đâu cũng được (portal). */
  declineDialog: React.ReactNode;
  /** Đổi ô Dự án của mục (null = chưa rõ). true = đã lưu. */
  setProject: (projectId: string | null) => Promise<boolean>;
  /** Đang lưu ô Dự án. */
  savingProject: boolean;
  /** Intake đổi từ chỗ khác (vd menu ••• "Đưa về Discovery") → cập nhật + tải lại thông tin. */
  applyExternal: (next: WorkItemIntake) => void;
}

export function useWorkItemIntakeDecision({ workItemId, initialIntake, typeName, onChanged }: UseWorkItemIntakeOptions): WorkItemIntakeController {
  const tr = useTranslations("components.spaces.intake.workItemIntakeBar");
  const startIntake = initialIntake ?? "ACCEPTED";
  const [intake, setIntake] = useState<WorkItemIntake>(startIntake);
  // Prop đổi (router.refresh trên trang chi tiết) = nguồn mới.
  const [syncedFrom, setSyncedFrom] = useState(startIntake);
  if (syncedFrom !== startIntake) { setSyncedFrom(startIntake); setIntake(startIntake); }

  const [info, setInfo] = useState<IntakeDecisionInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<IntakeDecision | null>(null);
  const busyRef = useRef(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [savingProject, setSavingProject] = useState(false);

  // Item ACCEPTED loại không vào Discovery được (Epic, Bug…) → không có gì để hỏi server.
  const proposableHint = typeName === undefined || isProposableTypeName(typeName);
  const shouldLoad = intake !== "ACCEPTED" || proposableHint;

  useEffect(() => {
    if (!shouldLoad) return;
    let alive = true;
    getIntakeDecisionInfo(workItemId)
      .then((next) => { if (alive) { setInfo(next); setLoadError(null); } })
      .catch((err) => { if (alive) setLoadError(actionErrorMessage(err, tr("khongTaiDuocTrangThai"))); });
    return () => { alive = false; };
  }, [workItemId, shouldLoad, reloadToken, tr]);

  const decide = useCallback(async (decision: IntakeDecision, note?: string, projectId?: string): Promise<boolean> => {
    if (busyRef.current) return false;
    // Làm ngay cần dự án (spec 2026-11-10 mục 4.4): mục chưa gắn dự án → chọn trong hộp trước.
    const discovery = info?.discovery;
    if (decision === "ACCEPT" && !projectId && discovery && !discovery.project && discovery.projects.length > 0) {
      setAcceptOpen(true);
      return false;
    }
    busyRef.current = true;
    setBusy(decision);
    const prevIntake = intake;
    const prevInfo = info;
    const next = INTAKE_TRANSITIONS[decision].to;
    // Optimistic: đổi ngay, server từ chối → trả lại như cũ.
    setIntake(next);
    setInfo((cur) => (cur ? optimisticInfo(cur, decision, note ?? null, typeName) : cur));
    try {
      const ids = [workItemId];
      const input: IntakeDecisionInput = decision === "DECLINE"
        ? { decision, ids, note: note ?? "" }
        : decision === "ACCEPT" ? { decision, ids, note: note ?? null, projectId: projectId ?? null } : { decision, ids, note: note ?? null };
      const result = await decideIntake(input);
      toast.success(tr(`toastDecision.${decision}`, { key: result.updated[0]?.key ?? prevInfo?.key ?? tr("mucNay") }));
      onChanged?.(next, decision);
      setReloadToken((t) => t + 1);
      return true;
    } catch (err) {
      setIntake(prevIntake);
      setInfo(prevInfo);
      toast.error(actionErrorMessage(err, DECIDE_FALLBACK(tr)));
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [info, intake, typeName, workItemId, tr, onChanged]);

  const applyExternal = useCallback((next: WorkItemIntake) => {
    setIntake(next);
    setReloadToken((t) => t + 1);
  }, []);

  const requestDecline = useCallback(() => setDeclineOpen(true), []);
  const closeDecline = useCallback(() => { if (!busyRef.current) setDeclineOpen(false); }, []);

  async function confirmDecline(note: string) {
    const ok = await decide("DECLINE", note);
    if (ok) setDeclineOpen(false);
  }

  const closeAccept = useCallback(() => { if (!busyRef.current) setAcceptOpen(false); }, []);
  async function confirmAccept(projectId: string) {
    const ok = await decide("ACCEPT", undefined, projectId);
    if (ok) setAcceptOpen(false);
  }

  const setProject = useCallback(async (projectId: string | null): Promise<boolean> => {
    setSavingProject(true);
    try {
      await setDiscoveryProject({ workItemId, projectId });
      setReloadToken((t) => t + 1);
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongDoiDuocDuAn")));
      return false;
    } finally {
      setSavingProject(false);
    }
  }, [tr, workItemId]);

  const declineDialog = (
    <>
      <WorkItemIntakeDeclineDialog
        target={declineOpen ? (info?.key ?? "đề xuất này") : null}
        busy={busy === "DECLINE"}
        onConfirm={confirmDecline}
        onCancel={closeDecline}
      />
      <WorkItemIntakeAcceptDialog
        target={acceptOpen ? (info?.key ?? "mục này") : null}
        projects={info?.discovery?.projects ?? []}
        busy={busy === "ACCEPT"}
        onConfirm={(projectId) => void confirmAccept(projectId)}
        onCancel={closeAccept}
      />
    </>
  );

  // Chỉ dùng thông tin khớp intake hiện tại (tránh hiện nút cũ trong lúc tải lại).
  const actions = info && info.intake === intake ? info.actions : [];
  return { intake, info, loadError, busy, actions, decide, requestDecline, declineDialog, applyExternal, setProject, savingProject };
}

/** Thông tin sau quyết định, trước khi server trả lời (nút của trạng thái mới, dấu quyết định tạm). */
function optimisticInfo(cur: IntakeDecisionInfo, decision: IntakeDecision, note: string | null, typeName?: string | null): IntakeDecisionInfo {
  const next = INTAKE_TRANSITIONS[decision].to;
  const decided = isStampedDecision(decision);
  return {
    ...cur,
    intake: next,
    note: decided ? note : null,
    decidedAt: decided ? new Date() : null,
    decidedBy: decided ? cur.decidedBy : null,
    actions: availableIntakeActions(
      // i18n-ignore — tên loại việc (dữ liệu so khớp), không hiển thị
      { intake: next, status: "TODO", sprintId: null, releaseId: null, typeName: typeName ?? "Story", spaceType: DISCOVERY_SPACE_TYPE },
      cur.canEdit,
    ),
    sendBackReason: null,
  };
}

// ---------- Thanh intake ----------

const BUTTON_BASE = "inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_TONE: Record<IntakeAction["tone"], string> = {
  primary: "bg-blue-600 text-white shadow-sm hover:bg-blue-700 active:bg-blue-800 focus-visible:ring-blue-500",
  danger: "border border-red-200 bg-white text-red-600 hover:border-red-300 hover:bg-red-50 active:bg-red-100 focus-visible:ring-red-400",
  neutral: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-blue-500",
};

/** Nhãn đầu thanh (chữ hoa nhỏ, không phải lozenge — lozenge trạng thái nằm ở hero ngay dưới). */
const EYEBROW_TONE: Record<WorkItemIntake, string> = {
  PROPOSED: "text-violet-700",
  NEXT: "text-teal-700",
  LATER: "text-amber-800",
  ACCEPTED: "text-blue-700",
  DECLINED: "text-slate-600",
};

/** Chữ trước "bởi X" của item đã xếp Tiếp theo / Để sau. */
const PLANNED_VERB = (tr: Translate): Partial<Record<WorkItemIntake, string>> => ({ NEXT: tr("xepTiepTheo"), LATER: tr("deSau") });

function actionLabel(tlIntake: Translate, action: IntakeAction): string {
  const label = tlIntake(`decision.${action.decision}`);
  return action.decision === "DECLINE" ? `${label}…` : label;
}

/** Thanh phẳng trên đầu panel cho item chưa vào Backlog: "CẦN QUYẾT ĐỊNH · đề xuất bởi X · 3 ngày" + các nút. */
export function WorkItemIntakeBar({ ctl }: { ctl: WorkItemIntakeController }) {
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntakeLozenge = useTranslations("common.intake.lozenge");
  const tlIntake = useTranslations("common.intake");
  const tr = useTranslations("components.spaces.intake.workItemIntakeBar");
  const { intake, info, loadError, busy, actions } = ctl;
  // Đã Làm ngay: chỉ hiện dòng chờ ("Chờ plan dự án được duyệt" / "Dự án chưa có Agent lên plan") nếu PO chưa nhận được.
  if (intake === "ACCEPTED") return <WorkItemDiscoveryWait ctl={ctl} />;
  const ready = info !== null && info.intake === intake;
  const declined = intake === "DECLINED";

  return (
    <section aria-label={tr("discovery")} data-testid="work-item-intake-bar"
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200/70 pb-3">
      <p className="min-w-0 flex-1 text-[12px] leading-5 text-slate-500">
        <span title={tlIntakeHint(intake)}
          className={`inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider ${EYEBROW_TONE[intake]}`}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {declined ? <path d="M18 6L6 18M6 6l12 12" /> : <><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5 5-2z" /></>}
          </svg>
          {tlIntakeLozenge(intake)}
        </span>
        {" · "}
        {!ready ? (
          loadError ?? tr("dangTai")
        ) : declined ? (
          <>
            {tr("khongLam")}{info.decidedBy && <> {tr("boi")} <strong className="font-medium text-slate-700">{info.decidedBy.name}</strong></>}
            {info.decidedAt && <> · {intakeAge(tr, info.decidedAt)}</>}
          </>
        ) : PLANNED_VERB(tr)[intake] && info.decidedAt ? (
          <>
            {PLANNED_VERB(tr)[intake]}{info.decidedBy && <> {tr("boi")} <strong className="font-medium text-slate-700">{info.decidedBy.name}</strong></>}
            {tr("deXuatBoi", { value: intakeAge(tr, info.decidedAt) })} <strong className="font-medium text-slate-700">{info.proposedBy?.name ?? "—"}</strong>
          </>
        ) : (
          <>
            {tr("deXuatBoi2")} <strong className="font-medium text-slate-700">{info.proposedBy?.name ?? "—"}</strong>
            {" · "}{intakeAge(tr, info.proposedAt)}
          </>
        )}
      </p>
      {ready && actions.length > 0 && (
        <div className="flex shrink-0 items-center gap-2">
          {actions.map((action) => (
            <button key={action.decision} type="button"
              disabled={!action.enabled || busy !== null}
              title={action.reason ?? undefined}
              aria-busy={busy === action.decision || undefined}
              onClick={() => (action.decision === "DECLINE" ? ctl.requestDecline() : void ctl.decide(action.decision))}
              className={`${BUTTON_BASE} ${BUTTON_TONE[action.tone]}`}>
              {busy === action.decision ? tr("dangLuu") : actionLabel(tlIntake, action)}
            </button>
          ))}
        </div>
      )}
      {ready && declined && info.note && (
        <p className="w-full text-[12px] text-slate-600">
          <span className="font-medium text-slate-500">{tr("lyDo")} </span>{info.note}
        </p>
      )}
      {ready && !info.canEdit && (
        <p className="w-full text-[11px] text-slate-500">{tlIntake("INTAKE_NO_PERMISSION_HINT")}</p>
      )}
      {ready && <WorkItemDiscoveryBlock ctl={ctl} />}
      {ctl.declineDialog}
    </section>
  );
}
