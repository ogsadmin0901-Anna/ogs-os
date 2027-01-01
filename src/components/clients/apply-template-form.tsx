"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { ClientTag, ClientsCard } from "@/components/clients/clients-ui";
import { Field, ReadOnlyField } from "@/components/clients/clients-form-ui";
import { previewTemplateApplication } from "@/actions/process-templates";
import { applyTemplateFromClients } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { isYmd } from "@/lib/calendar-time";
import { applyTemplateHref, commerceTabHref } from "@/lib/crm/clients-screen-model";
import { GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import type { ApplySetup } from "@/lib/crm/clients-apply-server";
import type { TemplatePreview } from "@/lib/process-templates/types";
import { editableTemplateKeyOf } from "@/lib/process-templates/template-edit-model";
import { processTemplateEditHref } from "@/lib/process-templates/template-nav-model";
import { cn } from "@/lib/utils";

// Form màn "Áp mẫu việc" (W08 — OGS-247, Mockup Phần 5): Nguồn tăng trưởng (chỉ đọc) · Mẫu việc (chỉ đọc; nguồn có nhiều mẫu → ô chọn) · Nhãn
// hàng · Dự án · Ngày bắt đầu → hàng thẻ số (Việc chính · Việc con · Việc lặp lại) → bảng "Xem trước bộ việc" (ô tick · Việc · PIC · Hạn · Lặp
// lại; dòng tên nhóm nền xám; việc con thụt "↳", PIC "Theo việc chính") → "Xác nhận áp mẫu" / "Hủy". Xem trước + tạo dùng lại lõi Áp mẫu quy
// trình (OGS-67 / OGS-215). Áp lại cùng nguồn + nhãn + dự án → "Mẫu này đã áp cho dự án này, không tạo trùng.", không tạo.
// OGS-433: nút "Sửa mẫu" ở đầu thẻ "Xem trước bộ việc" (CEO / Admin, mẫu sửa được — hiện cả khi chưa chọn nhãn / dự án) → màn sửa mẫu đúng
// mẫu đang chọn, kèm đường quay lại màn này.

type Step = TemplatePreview["steps"][number];
type PreviewState = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: TemplatePreview };

const REPEATS = new Set(["daily", "weekly", "monthly"]);
const ddmm = (ymd: string | undefined) => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "");

export function ApplyTemplateForm({
  spaceId,
  source,
  setup,
  today,
  initialVersionId,
  canEditTemplates,
}: {
  spaceId: string;
  source: GrowthSource;
  setup: ApplySetup;
  today: string;
  /** Mẫu chọn sẵn (quay về từ màn sửa mẫu); rỗng → mẫu đầu. */
  initialVersionId?: string;
  /** CEO / Admin — máy chủ kiểm bằng canEditProcessTemplates. */
  canEditTemplates?: boolean;
}) {
  const t = useTranslations("components.clients.apply");
  const tCycle = useTranslations("components.projects.applyTemplateDialog.cycle");
  const router = useRouter();
  const [versionId, setVersionId] = useState(initialVersionId || (setup.templates[0]?.versionId ?? ""));
  const [brandId, setBrandId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [startDate, setStartDate] = useState(today);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [assignees, setAssignees] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const brand = setup.brands.find((b) => b.id === brandId) ?? null;
  const projects = useMemo(
    () => (brand ? setup.projects.filter((p) => p.customerId === brand.customerId && (!p.brandId || p.brandId === brand.id)) : []),
    [brand, setup.projects],
  );
  const template = setup.templates.find((x) => x.versionId === versionId) ?? null;
  const ready = !!(template && brand && projectId && isYmd(startDate));
  const editKey = canEditTemplates ? editableTemplateKeyOf(template?.name) : null;

  // Đổi mẫu / nhãn / dự án / ngày → xem trước lại (bước đã có việc → không tick, khoá).
  useEffect(() => {
    if (!ready || !brand) return;
    let alive = true;
    setPreview({ status: "loading" });
    previewTemplateApplication(versionId, projectId, brand.customerId, { brandId: brand.id, startDate })
      .then((data) => {
        if (!alive) return;
        setPreview({ status: "ready", data });
        setPicked(new Set(data.steps.filter((s) => !s.existing).map((s) => s.id)));
        setAssignees(Object.fromEntries(data.steps.filter((s) => !s.parentId).map((s) => [s.id, s.assignee?.id ?? ""])));
      })
      .catch((err: unknown) => alive && setPreview({ status: "error", message: actionErrorMessage(err, t("khongXemTruocDuoc")) }));
    return () => {
      alive = false;
    };
  }, [ready, versionId, projectId, brand, startDate, t]);

  const data = preview.status === "ready" ? preview.data : null;
  const steps = useMemo(() => data?.steps ?? [], [data]);
  const mains = steps.filter((s) => !s.parentId);
  const subs = steps.filter((s) => s.parentId);
  const pendingCount = steps.filter((s) => !s.existing).length;
  const alreadyApplied = !!data && steps.length > 0 && pendingCount === 0;
  const groups = useMemo(() => {
    const out: { name: string; rows: Step[] }[] = [];
    for (const s of steps) {
      if (s.parentId) continue;
      let g = out.find((x) => x.name === s.groupName);
      if (!g) out.push((g = { name: s.groupName, rows: [] }));
      g.rows.push(s, ...steps.filter((c) => c.parentId === s.id));
    }
    return out;
  }, [steps]);

  const toggle = (step: Step, on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const ids = [step.id, ...(step.parentId ? [] : steps.filter((c) => c.parentId === step.id && !c.existing).map((c) => c.id))];
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      // Tick việc con → tick luôn việc chính của nó.
      if (on && step.parentId) next.add(step.parentId);
      return next;
    });

  function submit() {
    if (!data || !brand || !template) return;
    const stepIds = steps.filter((s) => picked.has(s.id) && !s.existing && (!s.parentId || picked.has(s.parentId))).map((s) => s.id);
    if (!stepIds.some((id) => !steps.find((s) => s.id === id)?.parentId)) {
      toast.error(t("chonItNhat"));
      return;
    }
    start(async () => {
      try {
        const res = await applyTemplateFromClients(spaceId, {
          source,
          versionId: template.versionId,
          customerId: brand.customerId,
          brandId: brand.id,
          projectId,
          startDate,
          stepIds,
          assignees: Object.fromEntries(Object.entries(assignees).filter(([id]) => stepIds.includes(id)).map(([id, v]) => [id, v || null])),
        });
        toast.success(t("daTao", { n: res.created }));
        router.push(commerceTabHref(spaceId, source));
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongTaoDuoc")));
      }
    });
  }

  const brandOptions = [
    { value: "", label: t("chonNhan") },
    ...setup.brands.map((b) => ({ value: b.id, label: `${b.name} · ${b.customerCode ? `${b.customerName} · ${b.customerCode}` : b.customerName}` })),
  ];
  const projectOptions = [{ value: "", label: brand ? (projects.length > 0 ? t("chonDuAn") : t("chuaCoDuAn")) : t("chonNhanTruoc") }, ...projects.map((p) => ({ value: p.id, label: p.code ? `${p.code} · ${p.name}` : p.name }))];
  const members = data?.members ?? [];
  const memberOptions = [{ value: "", label: t("chuaGiao") }, ...members.map((m) => ({ value: m.id, label: m.name }))];

  return (
    <div className="space-y-[var(--os-block-gap)]">
      <ClientsCard>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ReadOnlyField label={t("nguon")} value={GROWTH_SOURCE_LABEL[source]} />
          {setup.templates.length > 1 ? (
            <Field label={t("mauViec")}>
              {(id) => <CustomSelect id={id} value={versionId} onChange={setVersionId} options={setup.templates.map((x) => ({ value: x.versionId, label: `${x.name} v${x.version}` }))} />}
            </Field>
          ) : (
            <ReadOnlyField label={t("mauViec")} value={template ? `${template.name} v${template.version}` : "—"} />
          )}
          <Field label={t("nhanHang")}>
            {(id) => (
              <CustomSelect
                id={id}
                value={brandId}
                alwaysSearchable
                onChange={(v) => {
                  setBrandId(v);
                  setProjectId("");
                  setPreview({ status: "idle" });
                }}
                options={brandOptions}
              />
            )}
          </Field>
          <Field label={t("duAn")}>
            {(id) => <CustomSelect id={id} value={projectId} disabled={!brand} onChange={setProjectId} options={projectOptions} />}
          </Field>
          <Field label={t("ngayBatDau")}>{(id) => <DmyDatePicker id={id} value={startDate} onChange={(v) => setStartDate(v || today)} placeholder={t("dinhDangNgay")} clearLabel={t("boNgay")} />}</Field>
        </div>
      </ClientsCard>

      <div className="grid grid-cols-3 gap-3">
        <Kpi label={t("viecChinh")} value={data ? mains.length : null} />
        <Kpi label={t("viecCon")} value={data ? subs.length : null} />
        <Kpi label={t("viecLapLai")} value={data ? steps.filter((s) => s.cycle && REPEATS.has(s.cycle)).length : null} />
      </div>

      <ClientsCard
        title={t("xemTruoc")}
        action={
          editKey ? (
            <Link
              href={processTemplateEditHref(editKey, applyTemplateHref(spaceId, source))}
              data-apply-edit-template={editKey}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-4 text-[13px] font-medium text-os-ink hover:bg-os-page"
            >
              <Pencil aria-hidden className="size-4" />
              {t("suaMau")}
            </Link>
          ) : null
        }
      >
        {!ready ? (
          <p className="py-3 text-[13px] text-os-muted">{t("chonDuDeXem")}</p>
        ) : preview.status === "loading" || preview.status === "idle" ? (
          <div aria-busy className="space-y-2 py-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded bg-os-page motion-reduce:animate-none" />
            ))}
          </div>
        ) : preview.status === "error" ? (
          <p role="alert" className="py-3 text-[13px] text-os-danger">
            {preview.message}
          </p>
        ) : (
          <>
            {alreadyApplied && (
              <p role="status" className="mb-3 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-ink">
                {t("daApRoi")}
              </p>
            )}
            {data?.blocker && (
              <p role="alert" className="mb-3 rounded-lg bg-os-page px-3 py-2 text-[13px] text-os-danger">
                {data.blocker}
              </p>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-os-line text-left text-[12px] text-os-muted">
                    <th scope="col" className="w-10 px-2 py-2 font-medium">
                      <span className="sr-only">{t("chon")}</span>
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">{t("viec")}</th>
                    <th scope="col" className="px-2 py-2 font-medium">{t("pic")}</th>
                    <th scope="col" className="px-2 py-2 font-medium">{t("han")}</th>
                    <th scope="col" className="px-2 py-2 font-medium">{t("lapLai")}</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <GroupRows
                      key={g.name}
                      name={g.name}
                      rows={g.rows}
                      picked={picked}
                      onToggle={toggle}
                      assignees={assignees}
                      onAssign={(id, v) => setAssignees((a) => ({ ...a, [id]: v }))}
                      memberOptions={memberOptions}
                      repeatLabel={(c) => (c && REPEATS.has(c) && tCycle.has(c) ? tCycle(c) : null)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuXemTruoc")}</p>
          </>
        )}
      </ClientsCard>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={pending || !data || alreadyApplied || !!data?.blocker}
          className={cn(OS_ACTION_CLASS, "h-10 px-4 text-[13px] disabled:cursor-not-allowed disabled:opacity-60")}
        >
          {pending ? t("dangTao") : t("xacNhan")}
        </button>
        <button
          type="button"
          onClick={() => router.push(commerceTabHref(spaceId, source))}
          className="inline-flex h-10 items-center rounded-lg border border-os-line bg-os-surface px-4 text-[13px] font-medium text-os-ink hover:bg-os-page"
        >
          {t("huy")}
        </button>
      </div>
    </div>
  );
}

function GroupRows({
  name,
  rows,
  picked,
  onToggle,
  assignees,
  onAssign,
  memberOptions,
  repeatLabel,
}: {
  name: string;
  rows: Step[];
  picked: ReadonlySet<string>;
  onToggle: (step: Step, on: boolean) => void;
  assignees: Readonly<Record<string, string>>;
  onAssign: (id: string, value: string) => void;
  memberOptions: { value: string; label: string }[];
  repeatLabel: (cycle: string | null | undefined) => string | null;
}) {
  const t = useTranslations("components.clients.apply");
  return (
    <>
      <tr className="bg-os-page">
        <td colSpan={5} className="px-2 py-1.5 text-[12px] font-semibold text-os-ink">
          {name}
        </td>
      </tr>
      {rows.map((s) => {
        const child = !!s.parentId;
        const repeat = repeatLabel(s.cycle);
        return (
          <tr key={s.id} className={cn("border-b border-os-line-soft align-middle", child && "bg-os-page/40")}>
            <td className="px-2 py-1.5">
              <input
                type="checkbox"
                aria-label={t("chonViec", { name: s.title })}
                checked={!s.existing && picked.has(s.id)}
                disabled={!!s.existing}
                onChange={(e) => onToggle(s, e.target.checked)}
                className="size-4 accent-[var(--os-accent)]"
              />
            </td>
            <td className={cn("px-2 py-1.5", child ? "pl-6 text-os-ink" : "font-semibold text-os-ink")}>
              {child && (
                <span aria-hidden className="mr-1 text-os-muted">
                  ↳
                </span>
              )}
              {s.title}
              {s.existing && <ClientTag className="ml-2">{t("daCo", { code: s.existing.code })}</ClientTag>}
            </td>
            <td className="px-2 py-1.5">
              {child ? (
                <span className="text-os-muted">{t("theoViecChinh")}</span>
              ) : s.existing ? (
                <span className="text-os-muted">—</span>
              ) : (
                <div className="min-w-[160px] max-w-[220px]">
                  <CustomSelect size="sm" value={assignees[s.id] ?? ""} onChange={(v) => onAssign(s.id, v)} options={memberOptions} aria-label={t("picCua", { name: s.title })} />
                </div>
              )}
            </td>
            <td className="px-2 py-1.5 tabular-nums">{ddmm(s.dueDay)}</td>
            <td className="px-2 py-1.5">{repeat ? <ClientTag>{repeat}</ClientTag> : null}</td>
          </tr>
        );
      })}
    </>
  );
}

function Kpi({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="min-w-0 rounded-xl border border-os-line bg-os-surface p-3 md:p-4">
      <p className="truncate text-[12px] font-medium text-os-muted md:text-[13px]">{label}</p>
      <p className="mt-1 text-right text-[22px] font-semibold tabular-nums text-os-ink">{value ?? "—"}</p>
    </div>
  );
}
