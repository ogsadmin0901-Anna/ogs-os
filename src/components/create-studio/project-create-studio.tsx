"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  STUDIO_INPUT,
  StudioDetails,
  StudioDrawer,
  StudioField,
  StudioSection,
  STUDIO_FULL,
  STUDIO_GRID,
  type StudioMode,
} from "@/components/create-studio/studio-drawer";
import { createProjectFromStudio, getProjectStudioForm, getProjectStudioQuote, type ProjectStudioFormData } from "@/actions/project-studio";
import { actionErrorMessage, localizeActionText } from "@/lib/action-error";
import {
  PROJECT_STUDIO_MAX,
  PROJECT_STUDIO_SECTION,
  clientProjectBodyOf,
  emptyProjectStudioDraft,
  firstProjectStudioError,
  isProjectStudioDirty,
  projectStudioEmailLinkError,
  projectStudioErrors,
  projectStudioGateReason,
  studioFieldOfApi,
  type ProjectStudioConsent,
  type ProjectStudioDraft,
  type ProjectStudioField,
  type ProjectStudioQuote,
} from "@/lib/projects/project-studio-model";
import { cn } from "@/lib/utils";

// OGS-368 — form Tạo dự án (Create Studio V3, mockup #project) trên drawer dùng chung của OGS-367 (studio-drawer.tsx).
//  - Khối «Liên kết & thông tin dự án»: Khách hàng → Nhãn hàng (khoá tới khi chọn khách, lọc theo khách) → Tên, Dịch vụ, PIC (mặc định người
//    tạo), Ngày bắt đầu / kết thúc (bắt buộc). CEO / Finance có thêm ô «Dự án nội bộ» (người chỉ tạo được dự án nội bộ: luôn nội bộ).
//  - Khối «Điều kiện cấp PRJ» (ẩn với dự án nội bộ — AC8): báo giá CEO đã duyệt đang dùng của Nhãn («vN (đã duyệt)»), Email xác nhận của
//    khách (Chưa có · xác nhận đã ghi · Dán link → ô Link email). Chưa đủ → khung cam #gate + nút Tạo khoá.
//  - Chế độ Đầy đủ: khối gập «KPI, ngân sách & tài liệu» (Target NMV / Ngân sách đã duyệt chỉ đọc; Working link, Ghi chú triển khai).
//  - Lỗi máy chủ của 1 ô hiện ngay dưới ô đó. Tạo xong mở Project mới; xác nhận đã cấp PRJ → báo «Xác nhận này đã cấp PRJ…» rồi mở PRJ cũ.

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: ProjectStudioFormData };
type QuoteState = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; quote: ProjectStudioQuote | null };

export function ProjectCreateStudio({
  spaceId,
  open,
  onClose,
  crumb,
  customerId,
}: {
  spaceId: string;
  open: boolean;
  onClose: () => void;
  /** Crumb theo trang mở (vd «Client Studio / Tạo dự án») — thiếu thì dùng crumb mặc định. */
  crumb?: string;
  /** Khách mở sẵn (ngữ cảnh Client Studio). */
  customerId?: string | null;
}) {
  const t = useTranslations("components.createStudio.project");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const header = { crumb: crumb ?? t("crumb"), title: t("tieuDe"), subtitle: t("dongPhu") };

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoad({ status: "loading" });
    getProjectStudioForm(spaceId, customerId ?? null)
      .then((data) => alive && setLoad({ status: "ready", data }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongMoDuocForm")) }));
    return () => {
      alive = false;
    };
  }, [open, spaceId, customerId, attempt, t]);

  if (!open) return null;
  if (load.status !== "ready") {
    return (
      <StudioDrawer
        open
        header={header}
        mode="quick"
        onModeChange={() => {}}
        dirty={false}
        saving={false}
        canSubmit={false}
        error={load.status === "error" ? load.message : null}
        onSubmit={() => {}}
        onClose={onClose}
      >
        {load.status === "loading" ? (
          <p role="status" className="flex items-center gap-2 py-6 text-[14px] text-os-muted">
            <LoaderCircle size={15} className="animate-spin" aria-hidden />
            {t("dangTai")}
          </p>
        ) : (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-[14px] font-semibold text-os-accent hover:underline">
            {t("thuLai")}
          </button>
        )}
      </StudioDrawer>
    );
  }
  return <ProjectStudioForm key={load.data.spaceId} data={load.data} header={header} onClose={onClose} />;
}

function ProjectStudioForm({
  data,
  header,
  onClose,
}: {
  data: ProjectStudioFormData;
  header: { crumb: string; title: string; subtitle: string };
  onClose: () => void;
}) {
  const t = useTranslations("components.createStudio.project");
  const router = useRouter();
  const makeInitial = () =>
    emptyProjectStudioDraft({ ownerId: data.defaultPicId, customerId: data.canClient ? data.defaultCustomerId : "", internal: !data.canClient });
  const initial = useRef<ProjectStudioDraft>(makeInitial());
  const [draft, setDraft] = useState<ProjectStudioDraft>(initial.current);
  const [mode, setMode] = useState<StudioMode>("quick");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<ProjectStudioField, string>>>({});
  const [quote, setQuote] = useState<QuoteState>({ status: "idle" });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const fieldRefs = useRef<Partial<Record<ProjectStudioField, HTMLElement | null>>>({});
  const consentRef = useRef<HTMLDivElement | null>(null);
  // Ô Link email đã rời lần đầu → kiểm ngay khi gõ (trước đó chỉ kiểm lúc rời ô, tránh báo lỗi khi đang gõ dở).
  const [emailTouched, setEmailTouched] = useState(false);

  const dirty = isProjectStudioDirty(draft, initial.current);
  const readyQuote = quote.status === "ready" ? quote.quote : null;
  const gateReason = projectStudioGateReason(draft, readyQuote, quote.status === "ready");
  const gateOk = gateReason === null;
  const brands = data.brands.filter((b) => b.customerId === draft.customerId);

  // Nhãn đổi → nạp báo giá CEO đã duyệt đang dùng của Nhãn; có thì chọn sẵn (và «xác nhận đã ghi» nếu xác nhận đã có link email).
  const brandId = draft.internal ? "" : draft.brandId;
  useEffect(() => {
    if (!brandId) {
      setQuote({ status: "idle" });
      return;
    }
    let alive = true;
    setQuote({ status: "loading" });
    getProjectStudioQuote(brandId)
      .then((q) => {
        if (!alive) return;
        setQuote({ status: "ready", quote: q });
        setDraft((d) => ({ ...d, quoteId: q?.id ?? "", consent: q?.recordedEmail ? "recorded" : d.consent === "recorded" ? "none" : d.consent }));
      })
      .catch((err: unknown) => alive && setQuote({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocBaoGia")) }));
    return () => {
      alive = false;
    };
  }, [brandId, t]);

  const clearError = (field: ProjectStudioField) => {
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const set = <K extends keyof ProjectStudioDraft>(field: K, value: ProjectStudioDraft[K]) => {
    setDraft((d) => {
      const next = { ...d, [field]: value };
      // Đổi khách → bỏ Nhãn + báo giá (Nhãn lọc theo khách).
      if (field === "customerId" && value !== d.customerId) Object.assign(next, { brandId: "", quoteId: "" });
      if (field === "brandId" && value !== d.brandId) next.quoteId = "";
      return next;
    });
    if (field !== "internal" && field !== "consent") clearError(field as ProjectStudioField);
    if (field === "customerId") clearError("brandId");
    if (field === "consent") {
      clearError("emailLink");
      setEmailTouched(false);
    }
    setFormError(null);
  };

  const focusField = (field: ProjectStudioField) => {
    if (PROJECT_STUDIO_SECTION[field] === "details") {
      setMode("full");
      setDetailsOpen(true);
    }
    // Lỗi link email khi không ở chế độ «Dán link» (vd «xác nhận đã ghi») hiện dưới ô Email xác nhận → focus ô đó.
    const target = () => (field === "emailLink" && draft.consent !== "paste" ? consentRef.current : fieldRefs.current[field]);
    requestAnimationFrame(() => target()?.focus());
  };

  const emailLinkMessage = (value: string) => {
    const code = projectStudioEmailLinkError({ ...draft, emailLink: value });
    return code ? t(`loi.${code}`) : undefined;
  };
  const changeEmailLink = (value: string) => {
    set("emailLink", value);
    if (emailTouched) setErrors((e) => ({ ...e, emailLink: emailLinkMessage(value) }));
  };
  const blurEmailLink = () => {
    setEmailTouched(true);
    setErrors((e) => ({ ...e, emailLink: emailLinkMessage(draft.emailLink) ?? e.emailLink }));
  };

  function reset() {
    initial.current = makeInitial();
    setDraft(initial.current);
    setErrors({});
    setFormError(null);
    setQuote({ status: "idle" });
    setEmailTouched(false);
  }

  async function submit(next: boolean) {
    if (savingRef.current) return;
    const found = projectStudioErrors(draft);
    const local = Object.fromEntries(Object.entries(found).map(([f, code]) => [f, t(`loi.${code}`)])) as Partial<Record<ProjectStudioField, string>>;
    setErrors(local);
    setFormError(null);
    const bad = firstProjectStudioError(found);
    if (bad) {
      focusField(bad);
      return;
    }
    if (!gateOk) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const body = draft.internal
        ? { name: draft.name, service_category_id: draft.serviceId, owner_id: draft.ownerId || null, start_date: draft.startDate, end_date: draft.endDate, working_link: draft.workingLink, note: draft.note }
        : clientProjectBodyOf(draft, readyQuote);
      const result = await createProjectFromStudio(data.spaceId, { internal: draft.internal, body });
      if (!result.ok) {
        const field = studioFieldOfApi(result.field);
        const message = localizeActionText(result.message);
        if (field) {
          setErrors((e) => ({ ...e, [field]: message }));
          focusField(field);
        } else {
          setFormError(message);
        }
        return;
      }
      const code = result.code ?? result.name;
      if (result.alreadyIssued) {
        toast.info(t("daCapTruoc", { code }));
        onClose();
        router.push(result.href);
        return;
      }
      if (next) {
        toast.success(t("daTaoMa", { code }));
        reset();
        router.refresh();
      } else {
        toast.success(t("daTao", { code }));
        onClose();
        router.push(result.href);
      }
    } catch (err) {
      setFormError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const ref = (field: ProjectStudioField) => (el: HTMLElement | null) => {
    fieldRefs.current[field] = el;
  };
  const invalid = (field: ProjectStudioField) => !!errors[field] || undefined;

  const customerOptions = [{ value: "", label: t("chonKhach") }, ...data.customers.map((c) => ({ value: c.id, label: c.code ? `${c.code} · ${c.name}` : c.name }))]; // i18n-ignore — mã + tên khách (dữ liệu)
  const brandOptions = [{ value: "", label: draft.customerId ? t("chonNhan") : t("chonKhachTruoc") }, ...brands.map((b) => ({ value: b.id, label: b.name }))];
  const serviceOptions = [{ value: "", label: t("chonDichVu") }, ...data.services.map((s) => ({ value: s.id, label: s.name }))];
  const picOptions = [{ value: "", label: t("chonPic") }, ...data.people.map((p) => ({ value: p.id, label: p.name }))];
  const quoteOptions = [
    { value: "", label: quote.status === "loading" ? t("dangTaiBaoGia") : t("chonBaoGia") },
    ...(readyQuote ? [{ value: readyQuote.id, label: t("baoGiaNhan", { version: readyQuote.version }) }] : []),
  ];
  const consentOptions: { value: ProjectStudioConsent; label: string }[] = [
    { value: "none", label: t("emailChuaCo") },
    ...(readyQuote?.recordedEmail ? [{ value: "recorded" as const, label: t("emailDaGhi") }] : []),
    { value: "paste", label: t("emailDanLink") },
  ];

  const quoteHint = !draft.brandId
    ? t("chonNhanDeThayBaoGia")
    : quote.status === "error"
      ? quote.message
      : quote.status === "ready" && !readyQuote
        ? t("nhanChuaCoBaoGia")
        : undefined;

  const dateInput = (field: "startDate" | "endDate") =>
    function renderDateInput(id: string, describedBy: string | undefined) {
      return (
        <input
          ref={ref(field)}
          id={id}
          type="date"
          required
          aria-describedby={describedBy}
          aria-invalid={invalid(field)}
          value={draft[field]}
          min={field === "endDate" ? draft.startDate || undefined : undefined}
          disabled={saving}
          onChange={(e) => set(field, e.target.value)}
          className={cn(STUDIO_INPUT, errors[field] && "border-os-danger")}
        />
      );
    };

  const statusRow = (left: ReactNode, right: string, full = true) => (
    <div className={cn(full && STUDIO_FULL, "flex flex-wrap items-center justify-between gap-1.5 rounded-[9px] border border-os-line bg-os-page px-[13px] py-2.5 text-[13px]")}>
      <span>{left}</span>
      <span className="text-os-muted">{right}</span>
    </div>
  );
  const bold = { b: (chunks: ReactNode) => <b className="text-os-accent">{chunks}</b> };

  return (
    <StudioDrawer
      open
      header={draft.internal ? { ...header, subtitle: t("dongPhuNoiBo") } : header}
      mode={mode}
      onModeChange={setMode}
      dirty={dirty}
      saving={saving}
      canSubmit={gateOk && quote.status !== "loading"}
      error={formError}
      onSubmit={(next) => void submit(next)}
      onClose={onClose}
    >
      <StudioSection title={t("khoiLienKet")}>
        <div className={STUDIO_GRID}>
          {data.canClient && data.canInternal && (
            <label className={cn(STUDIO_FULL, "flex cursor-pointer items-center gap-2 text-[14px] text-os-ink")}>
              <input
                type="checkbox"
                checked={draft.internal}
                disabled={saving}
                onChange={(e) => set("internal", e.target.checked)}
                className="h-4 w-4 accent-[var(--os-accent)]"
              />
              {t("duAnNoiBo")}
              <span className="text-[12px] text-os-muted">{t("duAnNoiBoGoiY")}</span>
            </label>
          )}
          {!draft.internal && (
            <>
              <StudioField label={t("khachHang")} required error={errors.customerId}>
                {(id, describedBy) => (
                  <div ref={ref("customerId")} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                    <CustomSelect id={id} value={draft.customerId} onChange={(v) => set("customerId", v)} options={customerOptions} disabled={saving} alwaysSearchable />
                  </div>
                )}
              </StudioField>
              <StudioField label={t("nhanHang")} required error={errors.brandId}>
                {(id, describedBy) => (
                  <div ref={ref("brandId")} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                    <CustomSelect id={id} value={draft.brandId} onChange={(v) => set("brandId", v)} options={brandOptions} disabled={saving || !draft.customerId} />
                  </div>
                )}
              </StudioField>
            </>
          )}
          <StudioField full label={t("tenDuAn")} required error={errors.name}>
            {(id, describedBy) => (
              <input
                ref={ref("name")}
                id={id}
                autoFocus
                required
                aria-describedby={describedBy}
                aria-invalid={invalid("name")}
                value={draft.name}
                maxLength={PROJECT_STUDIO_MAX.name}
                placeholder={t("tenDuAnGoiY")}
                disabled={saving}
                onChange={(e) => set("name", e.target.value)}
                className={cn(STUDIO_INPUT, errors.name && "border-os-danger")}
              />
            )}
          </StudioField>
          <StudioField
            label={t("dichVu")}
            required
            error={errors.serviceId}
            hint={
              data.services.length === 0 ? (
                <>
                  {t("chuaCoDichVu")}{" "}
                  <Link href={`/spaces/${data.spaceId}/settings/service-categories`} onClick={onClose} className="font-semibold text-os-accent underline">
                    {t("themDichVu")}
                  </Link>
                </>
              ) : undefined
            }
          >
            {(id, describedBy) => (
              <div ref={ref("serviceId")} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                <CustomSelect id={id} value={draft.serviceId} onChange={(v) => set("serviceId", v)} options={serviceOptions} disabled={saving} />
              </div>
            )}
          </StudioField>
          <StudioField label={t("pic")} required error={errors.ownerId}>
            {(id, describedBy) => (
              <div ref={ref("ownerId")} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                <CustomSelect id={id} value={draft.ownerId} onChange={(v) => set("ownerId", v)} options={picOptions} disabled={saving} alwaysSearchable />
              </div>
            )}
          </StudioField>
          <StudioField label={t("ngayBatDau")} required error={errors.startDate}>
            {dateInput("startDate")}
          </StudioField>
          <StudioField label={t("ngayKetThuc")} required error={errors.endDate}>
            {dateInput("endDate")}
          </StudioField>
        </div>
      </StudioSection>

      {!draft.internal && (
        <StudioSection title={t("khoiDieuKien")}>
          <div className={STUDIO_GRID}>
            <StudioField
              full
              label={t("baoGiaDaDuyet")}
              required
              error={errors.quoteId}
              hint={
                readyQuote?.issuedProject ? (
                  <>
                    {t("baoGiaDaCapPrj", { code: readyQuote.issuedProject.code ?? "" })}{" "}
                    <Link href={readyQuote.issuedProject.href} onClick={onClose} className="font-semibold text-os-accent underline">
                      {t("moDuAn")}
                    </Link>
                  </>
                ) : (
                  quoteHint
                )
              }
            >
              {(id, describedBy) => (
                <div ref={ref("quoteId")} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                  <CustomSelect
                    id={id}
                    value={draft.quoteId}
                    onChange={(v) => set("quoteId", v)}
                    options={quoteOptions}
                    disabled={saving || !draft.brandId || quote.status !== "ready" || !readyQuote}
                  />
                </div>
              )}
            </StudioField>
            <StudioField full label={t("emailXacNhan")} required error={draft.consent !== "paste" ? errors.emailLink : undefined}>
              {(id, describedBy) => (
                <div ref={consentRef} tabIndex={-1} aria-describedby={describedBy} className="outline-none">
                  <CustomSelect id={id} value={draft.consent} onChange={(v) => set("consent", v as ProjectStudioConsent)} options={consentOptions} disabled={saving} />
                </div>
              )}
            </StudioField>
            {draft.consent === "paste" && (
              <StudioField full label={t("linkEmail")} required error={errors.emailLink}>
                {(id, describedBy) => (
                  <input
                    ref={ref("emailLink")}
                    id={id}
                    type="url"
                    inputMode="url"
                    required
                    aria-describedby={describedBy}
                    aria-invalid={invalid("emailLink")}
                    value={draft.emailLink}
                    maxLength={PROJECT_STUDIO_MAX.link}
                    placeholder={t("linkEmailGoiY")}
                    disabled={saving}
                    onChange={(e) => changeEmailLink(e.target.value)}
                    onBlur={blurEmailLink}
                    className={cn(STUDIO_INPUT, errors.emailLink && "border-os-danger")}
                  />
                )}
              </StudioField>
            )}
            {!gateOk && (
              <div id="gate" role="status" className={cn(STUDIO_FULL, "rounded-[9px] border border-[#efdcbf] bg-[#fff5e7] px-3.5 py-[11px] text-[13px] leading-normal text-[#89612a]")}>
                <p className="font-semibold">{t("chuaDuDieuKien")}</p>
                {gateReason && <p className="mt-0.5">{t(`gate.${gateReason}`)}</p>}
              </div>
            )}
            {statusRow(t.rich("phuLucBanDau", bold), t("themLinkSauKhiTao"))}
          </div>
        </StudioSection>
      )}

      {mode === "full" && (
        <StudioDetails title={t("khoiKpi")} open={detailsOpen} onToggle={setDetailsOpen}>
          <StudioField label={t("targetNmv")} hint={t("keThuaTuBaoGia")}>
            {(id, describedBy) => (
              <input id={id} readOnly aria-readonly aria-describedby={describedBy} value="—" className={cn(STUDIO_INPUT, "bg-os-page text-right tabular-nums text-os-muted")} />
            )}
          </StudioField>
          <StudioField label={t("nganSachDaDuyet")} hint={t("keThuaTuDuyet")}>
            {(id, describedBy) => (
              <input id={id} readOnly aria-readonly aria-describedby={describedBy} value="—" className={cn(STUDIO_INPUT, "bg-os-page text-right tabular-nums text-os-muted")} />
            )}
          </StudioField>
          <StudioField full label={t("workingLink")} error={errors.workingLink}>
            {(id, describedBy) => (
              <input
                ref={ref("workingLink")}
                id={id}
                type="url"
                inputMode="url"
                aria-describedby={describedBy}
                aria-invalid={invalid("workingLink")}
                value={draft.workingLink}
                maxLength={PROJECT_STUDIO_MAX.link}
                placeholder={t("workingLinkGoiY")}
                disabled={saving}
                onChange={(e) => set("workingLink", e.target.value)}
                className={cn(STUDIO_INPUT, errors.workingLink && "border-os-danger")}
              />
            )}
          </StudioField>
          <StudioField full label={t("ghiChuTrienKhai")} error={errors.note}>
            {(id, describedBy) => (
              <textarea
                ref={ref("note")}
                id={id}
                aria-describedby={describedBy}
                aria-invalid={invalid("note")}
                value={draft.note}
                maxLength={PROJECT_STUDIO_MAX.note}
                disabled={saving}
                onChange={(e) => set("note", e.target.value)}
                className={cn(STUDIO_INPUT, "min-h-[70px] resize-y", errors.note && "border-os-danger")}
              />
            )}
          </StudioField>
        </StudioDetails>
      )}

      <div className="mt-2.5">
        {draft.internal ? statusRow(t("duAnNoiBoTrangThai"), t("maPrjTuCap"), false) : statusRow(t.rich("trangThaiBanDau", bold), t("maPrjCapSau"), false)}
      </div>
    </StudioDrawer>
  );
}
