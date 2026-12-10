"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { createFinanceTaskForMilestone, getMilestone, updateMilestone, type MilestoneFields, type MilestoneInfo } from "@/actions/milestones";
import { actionErrorMessage } from "@/lib/action-error";
import { COMPLETION_NOTE_MAX, CUSTOMER_ACCEPTOR_MAX, MILESTONE_URL_MAX, OUTPUT_VERSION_MAX } from "@/lib/projects/milestone-model";
import { useTranslations } from "next-intl";

// Panel mốc (= Epic của dự án — OGS-66): nhóm "Bàn giao" (ngày chốt thay đổi, người duyệt, phiên bản đầu ra, link bàn giao, ghi chú
// hoàn thành) + "Khách nghiệm thu" (ngày, người xác nhận phía khách, link BBNT) + nút "Tạo việc cho Finance" (mờ kèm chú thích khi thiếu;
// đã tạo → "Mở việc Finance"). Tự tải; Epic không thuộc dự án → không hiện. Mỗi ô lưu khi rời ô / chọn xong (người sửa được dự án).

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; info: MilestoneInfo };
type TextKey = "outputVersion" | "handoverUrl" | "completionNote" | "customerAcceptor" | "acceptanceDocUrl";

const FIELD = "h-9 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-[13px] text-slate-800 outline-none hover:bg-slate-100 focus:border-blue-400 focus:bg-white disabled:hover:bg-transparent";

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-0.5">
      <label htmlFor={htmlFor} className="w-[110px] shrink-0 pt-2 text-[12px] font-medium text-slate-500">{label}</label>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const itemHref = (spaceId: string | null, id: string) => (spaceId ? `/spaces/${spaceId}/work-items/${id}` : "#");

export function MilestoneSections({ epicId }: { epicId: string }) {
  const t = useTranslations("components.projects.milestoneSections");
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [draft, setDraft] = useState<MilestoneFields | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    getMilestone(epicId)
      .then((info) => {
        if (!alive) return;
        setLoad({ status: "ready", info });
        setDraft(info.fields);
      })
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocThongTin")) }));
    return () => {
      alive = false;
    };
  }, [epicId, t]);

  if (load.status === "loading") {
    return <div className="border-t border-slate-200/70 py-3 text-[12px] text-slate-400" aria-busy="true">{t("dangTaiThongTinMoc")}</div>;
  }
  if (load.status === "error") {
    return <div className="border-t border-slate-200/70 py-3 text-[12px] text-rose-700">{load.message}</div>;
  }
  const { info } = load;
  if (!info.project || !draft) return null;
  const readOnly = !info.canEdit;

  async function save(patch: Partial<MilestoneFields>) {
    if (!draft) return;
    const prev = info.fields;
    try {
      const next = await updateMilestone(epicId, patch);
      setLoad({ status: "ready", info: next });
      setDraft(next.fields);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      setDraft({ ...draft, ...Object.fromEntries(Object.keys(patch).map((k) => [k, prev[k as keyof MilestoneFields]])) });
    }
  }

  const setField = <K extends keyof MilestoneFields>(key: K, value: MilestoneFields[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const saveText = (key: TextKey) => {
    const value = (draft[key] ?? "").trim();
    if (value === (info.fields[key] ?? "")) return;
    void save({ [key]: value || null });
  };
  const saveNow = <K extends keyof MilestoneFields>(key: K, value: MilestoneFields[K]) => {
    setField(key, value);
    void save({ [key]: value });
  };

  async function onFinance() {
    setCreating(true);
    try {
      const result = await createFinanceTaskForMilestone(epicId);
      toast.success(result.created ? t("daTaoViecChoFinance") : t("mocDaCoViecFinance"));
      setLoad({ status: "ready", info: await getMilestone(epicId) });
      router.push(itemHref(result.spaceId, result.workItemId));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocViecCho")));
      getMilestone(epicId).then((next) => setLoad({ status: "ready", info: next })).catch(() => {});
    } finally {
      setCreating(false);
    }
  }

  const id = (key: string) => `milestone-${key}-${epicId}`;
  const financeTask = info.finance.task;
  const blocker = info.finance.blocker;

  return (
    <>
      <Section title={t("banGiao")}>
        <fieldset disabled={readOnly} className="min-w-0 space-y-0.5">
          <Row label={t("ngayChotThayDoi")} htmlFor={id("freeze")}>
            <input id={id("freeze")} type="date" value={draft.changeFreezeDate ?? ""} className={FIELD}
              onChange={(e) => saveNow("changeFreezeDate", e.target.value || null)} />
          </Row>
          <Row label={t("nguoiDuyet")}>
            <CustomSelect aria-label={t("nguoiDuyet")} size="sm" value={draft.approverId ?? ""} placeholder={t("chuaChon")}
              onChange={(v) => saveNow("approverId", v || null)}
              options={[{ value: "", label: t("chuaChon") }, ...info.approverOptions.map((u) => ({ value: u.id, label: u.name }))]} />
          </Row>
          <Row label={t("phienBanDauRa")} htmlFor={id("version")}>
            <input id={id("version")} value={draft.outputVersion ?? ""} maxLength={OUTPUT_VERSION_MAX} placeholder={t("vdV12")} className={FIELD}
              onChange={(e) => setField("outputVersion", e.target.value)} onBlur={() => saveText("outputVersion")} />
          </Row>
          <Row label={t("linkBanGiao")} htmlFor={id("handover")}>
            <input id={id("handover")} type="url" value={draft.handoverUrl ?? ""} maxLength={MILESTONE_URL_MAX} placeholder={t("https")} className={FIELD}
              onChange={(e) => setField("handoverUrl", e.target.value)} onBlur={() => saveText("handoverUrl")} />
          </Row>
          <Row label={t("ghiChuHoanThanh")} htmlFor={id("note")}>
            <textarea id={id("note")} rows={2} value={draft.completionNote ?? ""} maxLength={COMPLETION_NOTE_MAX}
              placeholder={t("ketQuaViecConLai")}
              className="block w-full min-w-0 resize-y rounded-md border border-transparent bg-transparent px-2 py-1.5 text-[13px] text-slate-800 outline-none hover:bg-slate-100 focus:border-blue-400 focus:bg-white"
              onChange={(e) => setField("completionNote", e.target.value)} onBlur={() => saveText("completionNote")} />
          </Row>
        </fieldset>
      </Section>

      <Section title={t("khachNghiemThu")}>
        <fieldset disabled={readOnly} className="min-w-0 space-y-0.5">
          <Row label={t("ngayNghiemThu")} htmlFor={id("accept-date")}>
            <input id={id("accept-date")} type="date" value={draft.acceptanceDate ?? ""} className={FIELD}
              onChange={(e) => saveNow("acceptanceDate", e.target.value || null)} />
          </Row>
          <Row label={t("nguoiXacNhanPhiaKhach")} htmlFor={id("acceptor")}>
            <input id={id("acceptor")} value={draft.customerAcceptor ?? ""} maxLength={CUSTOMER_ACCEPTOR_MAX} placeholder={t("hoTenChucVu")} className={FIELD}
              onChange={(e) => setField("customerAcceptor", e.target.value)} onBlur={() => saveText("customerAcceptor")} />
          </Row>
          <Row label={t("linkBBNT")} htmlFor={id("doc")}>
            <input id={id("doc")} type="url" value={draft.acceptanceDocUrl ?? ""} maxLength={MILESTONE_URL_MAX} placeholder={t("https")} className={FIELD}
              onChange={(e) => setField("acceptanceDocUrl", e.target.value)} onBlur={() => saveText("acceptanceDocUrl")} />
          </Row>
        </fieldset>
        <div className="mt-2 pl-[122px]">
          {financeTask ? (
            <Link href={itemHref(financeTask.spaceId, financeTask.id)} data-finance-task={financeTask.id}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 text-[12px] font-semibold text-emerald-800 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400">
              <ExternalLink size={13} aria-hidden />
              {t("moViecFinance", { value: financeTask.code ? ` · ${financeTask.code}` : "" })}
            </Link>
          ) : (
            <>
              <button type="button" onClick={onFinance} disabled={creating || !!blocker || readOnly}
                aria-describedby={blocker ? id("finance-note") : undefined}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60">
                {creating && <LoaderCircle size={13} className="animate-spin" aria-hidden />}
                {t("taoViecChoFinance")}
              </button>
              {blocker && <p id={id("finance-note")} className="mt-1 text-[11px] text-amber-700">{blocker}</p>}
              {!blocker && readOnly && <p className="mt-1 text-[11px] text-slate-500">{t("chiNguoiSuaDuocDu")}</p>}
            </>
          )}
        </div>
      </Section>
    </>
  );
}
