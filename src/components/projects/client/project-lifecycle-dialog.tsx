"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, Archive, CalendarPlus, ExternalLink, Plus, Trash2 } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { closeProject, getProjectLifecycleOptions, renewProject, type LifecycleOptions } from "@/actions/finance-projects";
import { actionErrorMessage } from "@/lib/action-error";
import { ISSUED_CONTRACT_STATUS } from "@/lib/annexes/annex-model";
import { RENEW_SERVICES_MAX } from "@/lib/projects/client-project-model";
import { cn } from "@/lib/utils";
import { projectHref } from "../project-ui";
import { useProjectStatusLabel } from "./client-ui";

// OGS-212 — nút "Đóng / gia hạn" ở cuối trang dự án khách (chỉ CEO / Finance — máy chủ vẫn kiểm lại, API trả 403) mở màn W21 "Đóng và gia hạn
// dự án": thẻ Đóng dự án (Việc còn mở: n → Xác nhận Đã kết thúc) + thẻ Gia hạn (PRJ tiền nhiệm chỉ đọc → Cấp PRJ mới mở form W20). Form W20:
// Khách / Nhãn chỉ đọc · Định danh phụ lục (chỉ phụ lục Đã ký, có file ký, chưa cấp PRJ, cùng Nhãn) · File hai bên ký (link chỉ đọc) · Kỳ ·
// Dịch vụ nhiều dòng (chép từ PRJ cũ, sửa được) · Status HĐ khi tạo "Đang thực hiện" (chỉ đọc). Hộp thoại portal ra document.body (GoalModal).

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: LifecycleOptions };
type ServiceDraft = { key: string; serviceId: string; picUserId: string };

const CARD = "rounded-xl border border-os-line bg-os-surface p-4";
const NONE = "";
let draftSeq = 0;
const draftKey = () => `svc-${++draftSeq}`;

function RenewForm({ data, projectId, onBack, onDone }: { data: LifecycleOptions; projectId: string; onBack: () => void; onDone: () => void }) {
  const t = useTranslations("components.projects.clientProject.lifecycle");
  const statusLabel = useProjectStatusLabel();
  const router = useRouter();
  const ids = { annex: useId(), from: useId(), to: useId(), services: useId() };
  const [annexId, setAnnexId] = useState(data.annexes.length === 1 ? data.annexes[0].id : NONE);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [services, setServices] = useState<ServiceDraft[]>(() =>
    data.services.map((s) => ({ key: draftKey(), serviceId: s.serviceId, picUserId: s.picUserId ?? NONE })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const annex = data.annexes.find((a) => a.id === annexId) ?? null;
  const noAnnex = data.annexes.length === 0;
  const serviceOptions = data.serviceOptions.map((s) => ({ value: s.id, label: s.name }));
  const peopleOptions = [{ value: NONE, label: t("khongPic") }, ...data.people.map((p) => ({ value: p.id, label: p.name }))];

  const setRow = (key: string, patch: Partial<ServiceDraft>) => setServices((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function submit() {
    if (saving) return;
    if (!annexId) return setError(t("chonPhuLucTruoc"));
    if (services.some((s) => !s.serviceId)) return setError(t("chonDichVuTungDong"));
    if (new Set(services.map((s) => s.serviceId)).size !== services.length) return setError(t("dichVuTrung"));
    if (startDate && endDate && endDate < startDate) return setError(t("ngayKetThucTruoc"));
    setError(null);
    setSaving(true);
    try {
      const created = await renewProject(projectId, {
        annexId,
        startDate: startDate || null,
        endDate: endDate || null,
        services: services.map((s) => ({ serviceId: s.serviceId, picUserId: s.picUserId || null })),
      });
      toast.success(t("daCapPrj", { code: created.code ?? "PRJ" }));
      onDone();
      router.push(projectHref(created.spaceId, created.id));
    } catch (err) {
      setError(actionErrorMessage(err, t("khongCapDuoc")));
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("w20Title")}
      subtitle={t("w20Sub")}
      onClose={onDone}
      width="max-w-2xl"
      footer={
        <>
          <button type="button" className={BTN_SECONDARY} onClick={onBack} disabled={saving}>
            {t("quayLai")}
          </button>
          <div className="flex-1" />
          <button type="button" data-renew-submit className={BTN_PRIMARY} onClick={() => void submit()} disabled={saving || noAnnex || !data.canIssue}>
            {saving ? t("dangCap") : t("capPrj")}
          </button>
        </>
      }
    >
      <div className="space-y-4" data-renew-form>
        {noAnnex && (
          <p role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
            <AlertTriangle size={15} aria-hidden className="mt-0.5 shrink-0" />
            <span className="min-w-0">{t("canhBaoThieuFile")}</span>
          </p>
        )}
        <ModalField label={t("prjTienNhiem")}>
          <p className="break-words text-[13px] font-medium text-os-ink">{data.project.projectCode ? `${data.project.projectCode} · ${data.project.name}` : data.project.name}</p>
        </ModalField>
        <ModalField label={t("khachNhan")}>
          <p className="break-words text-[13px] text-os-ink">{`${data.customer?.name ?? "—"} → ${data.brand?.name ?? "—"}`}</p>
        </ModalField>
        <ModalField label={t("dinhDanhPhuLuc")} labelId={ids.annex} required>
          <CustomSelect
            value={annexId}
            onChange={(v) => {
              setAnnexId(v);
              setError(null);
            }}
            options={data.annexes.map((a) => ({ value: a.id, label: a.number }))}
            placeholder={noAnnex ? t("khongCoPhuLucHopLe") : t("chonPhuLuc")}
            aria-labelledby={ids.annex}
            alwaysSearchable
            disabled={noAnnex || saving}
          />
        </ModalField>
        <ModalField label={t("fileHaiBenKy")}>
          {annex?.signedFileUrl ? (
            <a href={annex.signedFileUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 break-all text-[13px] font-medium text-blue-700 hover:underline">
              <span className="min-w-0 break-all">{annex.signedFileUrl}</span>
              <ExternalLink size={13} aria-hidden className="shrink-0" />
            </a>
          ) : (
            <p className="text-[13px] text-os-muted">{t("chuaCoFile")}</p>
          )}
        </ModalField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ModalField label={t("kyTu")} htmlFor={ids.from}>
            <input id={ids.from} type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} disabled={saving} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label={t("kyDen")} htmlFor={ids.to}>
            <input id={ids.to} type="date" value={endDate} min={startDate || undefined} onChange={(e) => setEndDate(e.target.value)} disabled={saving} className={MODAL_INPUT} />
          </ModalField>
        </div>
        <div className="space-y-2">
          <p id={ids.services} className="text-[12px] font-medium text-slate-600">
            {t("dichVu")}
          </p>
          {services.length === 0 && <p className="text-[13px] text-os-muted">{t("chuaCoDichVu")}</p>}
          <ul className="space-y-2" aria-labelledby={ids.services}>
            {services.map((s, i) => (
              <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-lg border border-os-line p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <CustomSelect
                    value={s.serviceId}
                    onChange={(v) => setRow(s.key, { serviceId: v })}
                    options={serviceOptions}
                    placeholder={t("chonDichVu")}
                    aria-label={t("dichVuDong", { index: i + 1 })}
                    alwaysSearchable
                    disabled={saving}
                  />
                </div>
                <div className="order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1">
                  <CustomSelect
                    value={s.picUserId}
                    onChange={(v) => setRow(s.key, { picUserId: v })}
                    options={peopleOptions}
                    placeholder={t("chonPic")}
                    aria-label={t("picDong", { index: i + 1 })}
                    alwaysSearchable
                    disabled={saving}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setServices((rows) => rows.filter((r) => r.key !== s.key))}
                  disabled={saving}
                  aria-label={t("xoaDong", { index: i + 1 })}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {services.length < RENEW_SERVICES_MAX && (
            <button
              type="button"
              onClick={() => setServices((rows) => [...rows, { key: draftKey(), serviceId: NONE, picUserId: NONE }])}
              disabled={saving}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-medium text-blue-700 hover:bg-blue-50"
            >
              <Plus size={14} aria-hidden />
              {t("themDichVu")}
            </button>
          )}
        </div>
        <ModalField label={t("statusKhiTao")}>
          <p className="text-[13px] font-medium text-os-ink">{statusLabel(ISSUED_CONTRACT_STATUS)}</p>
        </ModalField>
        {!noAnnex && <p className="text-[12px] text-os-muted">{t("canhBaoThieuFile")}</p>}
        {error && (
          <p role="alert" data-renew-error className="text-[13px] font-medium text-red-700">
            {error}
          </p>
        )}
      </div>
    </GoalModal>
  );
}

export function ProjectLifecycleDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useTranslations("components.projects.clientProject.lifecycle");
  const statusLabel = useProjectStatusLabel();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [step, setStep] = useState<"main" | "renew">("main");
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getProjectLifecycleOptions(projectId)
      .then((data) => alive && setLoad({ status: "ready", data }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [projectId, t]);

  async function close() {
    if (closing) return;
    setClosing(true);
    try {
      await closeProject(projectId);
      toast.success(t("daDong"));
      setConfirmClose(false);
      onClose();
      router.refresh();
    } catch (err) {
      setCloseError(actionErrorMessage(err, t("khongDongDuoc")));
      setConfirmClose(false);
      setClosing(false);
    }
  }

  if (load.status === "ready" && step === "renew") {
    return <RenewForm data={load.data} projectId={projectId} onBack={() => setStep("main")} onDone={onClose} />;
  }

  const data = load.status === "ready" ? load.data : null;
  const code = data?.project.projectCode ?? data?.project.name ?? "";
  return (
    <>
      <GoalModal open={!confirmClose} title={t("w21Title")} subtitle={t("w21Sub")} onClose={onClose} width="max-w-2xl">
        {load.status === "loading" && <p className="py-6 text-center text-[13px] text-os-muted">{t("dangTai")}</p>}
        {load.status === "error" && (
          <p role="alert" className="py-4 text-[13px] text-red-700">
            {load.message}
          </p>
        )}
        {data && !data.canIssue && (
          <p role="alert" data-lifecycle-no-role className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
            {t("noRole", { role: data.roleName || t("vaiTroHienTai") })}
          </p>
        )}
        {data && data.canIssue && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-lifecycle>
            <section className={cn(CARD, "flex min-w-0 flex-col gap-3")} aria-label={t("dongDuAn")} data-lifecycle-close>
              <h3 className="flex items-center gap-2 text-[14px] font-semibold text-os-ink">
                <Archive size={16} aria-hidden className="shrink-0 text-os-muted" />
                {t("dongDuAn")}
              </h3>
              <p className="text-[13px] text-os-ink">
                {t("statusHienTai")} <span className="font-medium">{statusLabel(data.contractStatus)}</span>
              </p>
              <p className={cn("text-[13px]", data.openTasks > 0 ? "font-medium text-amber-800" : "text-os-ink")} data-lifecycle-open-tasks>
                {t("viecConMo", { count: data.openTasks })}
              </p>
              {data.openTasks > 0 && <p className="text-[12px] text-os-muted">{t("viecConMoNote")}</p>}
              {data.closeProblem && <p className="text-[12px] font-medium text-os-muted">{data.closeProblem}</p>}
              {closeError && (
                <p role="alert" className="text-[12px] font-medium text-red-700">
                  {closeError}
                </p>
              )}
              <div className="mt-auto">
                <button
                  type="button"
                  data-lifecycle-close-confirm
                  className={BTN_PRIMARY}
                  disabled={!!data.closeProblem || closing}
                  onClick={() => {
                    setCloseError(null);
                    setConfirmClose(true);
                  }}
                >
                  {t("xacNhanDaKetThuc")}
                </button>
              </div>
            </section>
            <section className={cn(CARD, "flex min-w-0 flex-col gap-3")} aria-label={t("giaHan")} data-lifecycle-renew>
              <h3 className="flex items-center gap-2 text-[14px] font-semibold text-os-ink">
                <CalendarPlus size={16} aria-hidden className="shrink-0 text-os-muted" />
                {t("giaHan")}
              </h3>
              <div className="text-[13px]">
                <p className="text-[12px] text-os-muted">{t("prjTienNhiem")}</p>
                <p className="break-words font-medium text-os-ink">{data.project.projectCode ? `${data.project.projectCode} · ${data.project.name}` : data.project.name}</p>
              </div>
              <p className="text-[12px] text-os-muted">{t("giaHanNote")}</p>
              <div className="mt-auto">
                {data.successor ? (
                  <p className="text-[13px] text-os-ink">
                    {t("daGiaHanSang")}{" "}
                    <Link href={projectHref(data.successor.spaceId, data.successor.id)} className="font-medium text-blue-700 hover:underline" onClick={onClose}>
                      {data.successor.projectCode ?? data.successor.name}
                    </Link>
                  </p>
                ) : (
                  <button type="button" data-lifecycle-renew-open className={BTN_PRIMARY} onClick={() => setStep("renew")}>
                    {t("capPrjMoi")}
                  </button>
                )}
              </div>
            </section>
          </div>
        )}
      </GoalModal>
      <ConfirmDialog
        open={confirmClose}
        variant="danger"
        title={t("confirmDongTitle", { code })}
        description={t("confirmDongDesc", { count: data?.openTasks ?? 0 })}
        confirmLabel={t("xacNhanDaKetThuc")}
        cancelLabel={t("huy")}
        busy={closing}
        busyLabel={t("dangDong")}
        onConfirm={() => void close()}
        onCancel={() => setConfirmClose(false)}
      />
    </>
  );
}
