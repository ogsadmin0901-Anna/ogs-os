"use client";

import { useEffect, useRef, useState } from "react";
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
import { createClientFromStudio, getClientStudioForm } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import {
  CLIENT_STUDIO_MAX,
  CLIENT_STUDIO_SECTION,
  clientStudioErrors,
  emptyClientStudioDraft,
  firstErrorField,
  isClientStudioDirty,
  newClientStudioKey,
  type ClientStudioDraft,
  type ClientStudioDuplicate,
  type ClientStudioErrorCode,
  type ClientStudioField,
  type ClientStudioFormData,
} from "@/lib/crm/client-studio-model";
import { cn } from "@/lib/utils";

// OGS-367 — form Tạo khách hàng (Create Studio V3) trên drawer dùng chung. MỌI lối vào Tạo Client (tab Danh sách + /customers/new, nút
// "Thêm khách hàng" trên thanh trên) chỉ gọi component này khi cờ createStudio.client bật (src/lib/create-studio/create-studio-flag.ts).
//  - Mở drawer → nạp dữ liệu form (Ngành, Nguồn khách, PIC, quyền) từ máy chủ + sinh 1 khoá chống trùng cho lần mở này.
//  - Tạo: toast (chỉ sau khi máy chủ báo đã lưu) rồi mở Client 360. Tạo & tạo tiếp: toast kèm mã CUS, xoá trắng form, drawer vẫn mở, khoá mới.
//  - Trùng tên: lỗi dưới ô Tên + link khách cũ. Trùng MST: khối cảnh báo (Mở khách cũ / Vẫn tạo — gửi lại cùng khoá + confirmDuplicateTaxCode).
//  - Lỗi mạng / máy chủ: giữ nguyên dữ liệu, báo ở vùng lỗi chung.

/** "CUS001 – Công ty ABC" (khách cũ chưa có mã → chỉ tên). */
const dupLabel = (c: ClientStudioDuplicate) => (c.code ? `${c.code} – ${c.name}` : c.name); // i18n-ignore — mã + tên khách (dữ liệu)

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: ClientStudioFormData };

export function ClientCreateStudio({ spaceId, open, onClose }: { spaceId: string; open: boolean; onClose: () => void }) {
  const t = useTranslations("components.createStudio.client");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoad({ status: "loading" });
    getClientStudioForm(spaceId)
      .then((data) => alive && setLoad({ status: "ready", data }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongMoDuocForm")) }));
    return () => {
      alive = false;
    };
  }, [open, spaceId, attempt, t]);

  if (!open) return null;
  if (load.status !== "ready") {
    return (
      <StudioDrawer
        open
        header={{ crumb: t("crumb"), title: t("tieuDe"), subtitle: t("dongPhu") }}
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
  return <ClientStudioForm key={load.data.spaceId} data={load.data} onClose={onClose} />;
}

function ClientStudioForm({ data, onClose }: { data: ClientStudioFormData; onClose: () => void }) {
  const t = useTranslations("components.createStudio.client");
  const router = useRouter();
  const initial = useRef(emptyClientStudioDraft(data.defaultPicId));
  const [draft, setDraft] = useState<ClientStudioDraft>(initial.current);
  const [mode, setMode] = useState<StudioMode>("quick");
  const [openSections, setOpenSections] = useState({ legal: false, tags: false });
  const [errors, setErrors] = useState<Partial<Record<ClientStudioField, ClientStudioErrorCode>>>({});
  const [dupName, setDupName] = useState<ClientStudioDuplicate | null>(null);
  const [dupTax, setDupTax] = useState<ClientStudioDuplicate | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const keyRef = useRef(newClientStudioKey());
  const savingRef = useRef(false);
  /** Nút đã bấm khi gặp cảnh báo trùng MST — "Vẫn tạo" làm tiếp đúng nút đó (Tạo / Tạo & tạo tiếp). */
  const nextRef = useRef(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const fieldRefs = useRef<Partial<Record<ClientStudioField, HTMLElement | null>>>({});

  // Client 360 của khách (OGS-356: tab ?tab=client — không qua link hồ sơ cũ /customers/<id>).
  const hrefOf = (id: string) => clientsTabHref(data.spaceId, "client", id);
  const dirty = isClientStudioDirty(draft, initial.current);

  const set = (field: ClientStudioField, value: string) => {
    setDraft((d) => ({ ...d, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
    if (field === "name") setDupName(null);
    if (field === "taxCode") setDupTax(null);
  };

  const focusField = (field: ClientStudioField) => {
    const section = CLIENT_STUDIO_SECTION[field];
    if (section !== "main") {
      setMode("full");
      setOpenSections((s) => ({ ...s, [section]: true }));
    }
    requestAnimationFrame(() => (field === "name" ? nameRef.current : fieldRefs.current[field])?.focus());
  };

  function reset() {
    initial.current = emptyClientStudioDraft(data.defaultPicId);
    setDraft(initial.current);
    setErrors({});
    setDupName(null);
    setDupTax(null);
    setFormError(null);
    keyRef.current = newClientStudioKey();
    requestAnimationFrame(() => nameRef.current?.focus());
  }

  async function submit(next: boolean, confirmDuplicateTaxCode = false) {
    if (savingRef.current) return;
    const found = clientStudioErrors(draft, { canBrand: data.canBrand });
    const bad = firstErrorField(found);
    setErrors(found);
    setFormError(null);
    if (bad) {
      focusField(bad);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await createClientFromStudio(data.spaceId, {
        ...draft,
        brandName: data.canBrand ? draft.brandName : "",
        taxCode: data.canBilling ? draft.taxCode : "",
        address: data.canBilling ? draft.address : "",
        idempotencyKey: keyRef.current,
        confirmDuplicateTaxCode,
      });
      if (!result.ok) {
        if ("duplicateName" in result) {
          setDupName(result.duplicateName);
          setDupTax(null);
          focusField("name");
        } else {
          setDupTax(result.duplicateTaxCode);
          nextRef.current = next;
        }
        return;
      }
      if (next) {
        toast.success(t("daTaoMa", { code: result.code ?? "" }));
        reset();
        router.refresh();
      } else {
        toast.success(t("daTao", { code: result.code ?? "" }));
        onClose();
        router.push(hrefOf(result.id));
      }
    } catch (err) {
      setFormError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const ref = (field: ClientStudioField) => (el: HTMLElement | null) => {
    fieldRefs.current[field] = el;
  };
  const err = (field: ClientStudioField) => (errors[field] ? t(`loi.${errors[field]}`) : null);
  type TextOpts = { type?: string; placeholder?: string; disabled?: boolean; inputMode?: "numeric" | "email" | "tel" | "url" };
  /** Ô chữ 1 dòng của 1 trường (truyền vào StudioField). */
  function text(field: ClientStudioField, opts: TextOpts = {}) {
    return function renderTextInput(id: string, describedBy: string | undefined) {
      return (
        <input
          ref={ref(field)}
          id={id}
          type={opts.type ?? "text"}
          inputMode={opts.inputMode}
          aria-describedby={describedBy}
          aria-invalid={!!errors[field] || undefined}
          value={draft[field]}
          maxLength={CLIENT_STUDIO_MAX[field]}
          placeholder={opts.placeholder}
          disabled={opts.disabled || saving}
          onChange={(e) => set(field, e.target.value)}
          className={cn(STUDIO_INPUT, errors[field] && "border-os-danger")}
        />
      );
    };
  }

  const choose = (label: string) => [{ value: "", label }];
  const industryOptions = [...choose(t("chuaChon")), ...data.industries.map((i) => ({ value: i.id, label: i.name }))];
  const sourceOptions = [...choose(t("chuaChon")), ...data.leadSources.map((s) => ({ value: s.id, label: s.name }))];
  const picOptions = [...choose(t("chuaGan")), ...data.people.map((p) => ({ value: p.id, label: p.name }))];
  const billingHint = data.canBilling ? undefined : t("chiNguoiCoQuyenHoaDon");

  return (
    <StudioDrawer
      open
      header={{ crumb: t("crumb"), title: t("tieuDe"), subtitle: t("dongPhu") }}
      mode={mode}
      onModeChange={setMode}
      dirty={dirty}
      saving={saving}
      error={formError}
      onSubmit={(next) => void submit(next)}
      onClose={onClose}
    >
      <StudioSection title={t("khoiThongTin")}>
        <div className={STUDIO_GRID}>
          <StudioField
            full
            label={t("tenKhach")}
            required
            error={
              dupName ? (
                <>
                  {t("trungTen", { label: dupLabel(dupName) })}{" "}
                  <Link href={hrefOf(dupName.id)} className="font-semibold underline" onClick={onClose}>
                    {t("moKhachCu")}
                  </Link>
                </>
              ) : (
                err("name")
              )
            }
          >
            {(id, describedBy) => (
              <input
                ref={nameRef}
                id={id}
                autoFocus
                required
                aria-describedby={describedBy}
                aria-invalid={!!errors.name || !!dupName || undefined}
                value={draft.name}
                maxLength={CLIENT_STUDIO_MAX.name}
                placeholder={t("tenKhachGoiY")}
                disabled={saving}
                onChange={(e) => set("name", e.target.value)}
                className={cn(STUDIO_INPUT, (errors.name || dupName) && "border-os-danger")}
              />
            )}
          </StudioField>
          <StudioField label={t("nganh")}>
            {(id) => <CustomSelect id={id} value={draft.industryId} onChange={(v) => set("industryId", v)} options={industryOptions} disabled={saving} />}
          </StudioField>
          <StudioField label={t("nguon")}>
            {(id) => <CustomSelect id={id} value={draft.leadSourceId} onChange={(v) => set("leadSourceId", v)} options={sourceOptions} disabled={saving} />}
          </StudioField>
          <StudioField label={t("pic")}>
            {(id) => <CustomSelect id={id} value={draft.picId} onChange={(v) => set("picId", v)} options={picOptions} disabled={saving} alwaysSearchable />}
          </StudioField>
          {data.canBrand && (
            <StudioField label={t("nhanDauTien")} error={err("brandName")}>
              {text("brandName", { placeholder: t("nhanDauTienGoiY") })}
            </StudioField>
          )}
          <div className={cn(STUDIO_FULL, "flex items-center justify-between gap-1.5 rounded-[9px] border border-os-line bg-os-page px-[13px] py-2.5 text-[13px]")}>
            <span>
              {t.rich("trangThaiBanDau", { b: (chunks) => <b className="text-os-accent">{chunks}</b> })}
            </span>
            <span className="text-os-muted">{t("maCusTuCap")}</span>
          </div>
        </div>
      </StudioSection>

      {mode === "full" && (
        <>
          <StudioDetails title={t("khoiPhapNhan")} open={openSections.legal} onToggle={(o) => setOpenSections((s) => ({ ...s, legal: o }))}>
            <StudioField full label={t("phapNhan")}>
              {text("legalEntity", { placeholder: t("phapNhanGoiY") })}
            </StudioField>
            <StudioField label={t("mst")} hint={billingHint}>
              {text("taxCode", { inputMode: "numeric", disabled: !data.canBilling })}
            </StudioField>
            <StudioField label={t("dauMoi")} error={err("contactName")}>
              {text("contactName", { placeholder: t("dauMoiGoiY") })}
            </StudioField>
            <StudioField label={t("email")} error={err("contactEmail")}>
              {text("contactEmail", { type: "email", inputMode: "email", placeholder: t("emailGoiY") })}
            </StudioField>
            <StudioField label={t("dienThoai")} error={err("contactPhone")}>
              {text("contactPhone", { type: "tel", inputMode: "tel" })}
            </StudioField>
            <StudioField full label={t("diaChi")} hint={billingHint}>
              {text("address", { disabled: !data.canBilling })}
            </StudioField>
            <StudioField full label={t("website")} error={err("website")}>
              {text("website", { type: "url", inputMode: "url", placeholder: t("websiteGoiY") })}
            </StudioField>
          </StudioDetails>
          <StudioDetails title={t("khoiTags")} open={openSections.tags} onToggle={(o) => setOpenSections((s) => ({ ...s, tags: o }))}>
            <StudioField full label={t("tags")}>
              {text("tags", { placeholder: t("tagsGoiY") })}
            </StudioField>
            <StudioField full label={t("ghiChu")}>
              {(id) => (
                <textarea
                  ref={ref("notes")}
                  id={id}
                  value={draft.notes}
                  maxLength={CLIENT_STUDIO_MAX.notes}
                  placeholder={t("ghiChuGoiY")}
                  disabled={saving}
                  onChange={(e) => set("notes", e.target.value)}
                  className={cn(STUDIO_INPUT, "min-h-[70px] resize-y")}
                />
              )}
            </StudioField>
          </StudioDetails>
        </>
      )}

      {dupTax && (
        <div role="alert" className="my-3 rounded-[9px] border border-[#efdcbf] bg-[#fff5e7] px-3.5 py-[11px] text-[13px] leading-normal text-[#89612a]">
          <p>
            {t("trungMst")}{" "}
            <Link href={hrefOf(dupTax.id)} className="font-semibold underline" onClick={onClose}>
              {dupLabel(dupTax)}
            </Link>
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Link
              href={hrefOf(dupTax.id)}
              onClick={onClose}
              className="inline-flex min-h-[38px] items-center rounded-[9px] border border-[#efdcbf] bg-os-surface px-3.5 text-[13px] font-semibold text-os-ink hover:bg-os-page"
            >
              {t("moKhachCu")}
            </Link>
            <button
              type="button"
              disabled={saving}
              onClick={() => void submit(nextRef.current, true)}
              className="inline-flex min-h-[38px] items-center rounded-[9px] border border-os-accent bg-os-accent px-3.5 text-[13px] font-semibold text-white hover:bg-os-primary-hover disabled:opacity-45"
            >
              {t("vanTao")}
            </button>
          </div>
        </div>
      )}

      <p className="mt-2.5 rounded-[9px] border border-os-line bg-os-accent-soft px-3.5 py-[11px] text-[13px] leading-normal text-os-accent-ink">{t("ghiChuForm")}</p>
    </StudioDrawer>
  );
}
