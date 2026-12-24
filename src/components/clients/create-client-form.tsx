"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ClientsBackButton } from "@/components/clients/clients-nav";
import { ClientsCard, FillerTag } from "@/components/clients/clients-ui";
import { ChannelChips, Field, FORM_INPUT, ReadOnlyField } from "@/components/clients/clients-form-ui";
import { createClientFromScreen } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { clientsTabHref } from "@/lib/crm/clients-screen-model";
import {
  CONTACT_ROLE_CHOICES,
  MAX_CREATE_CONTACTS,
  PAYMENT_TERM_CHOICES,
  createClientProblem,
  emptyContact,
  emptyCreateClientDraft,
  type ContactDraft,
  type CreateClientDraft,
} from "@/lib/crm/clients-create-model";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";

// Form Tạo khách hàng (W24 — OGS-247, Mockup Phần 1): 3 thẻ (Khách hàng & Nhãn hàng · Thông tin pháp lý & thanh toán · Đầu mối liên hệ). Chỉ bắt
// buộc Tên khách; thiếu → "Cần nhập Tên khách.", không lưu. Lưu được → "OS đã cấp CUS006 ở trạng thái Đang chào dịch vụ." rồi về tab Danh sách.
// Máy chủ kiểm lại mọi luật (createClientFromScreen).

export function CreateClientForm({
  spaceId,
  nextCode,
  people,
  industries,
  canEditBilling,
}: {
  spaceId: string;
  nextCode: string;
  people: readonly { id: string; name: string }[];
  industries: readonly { id: string; name: string }[];
  /** Có quyền xem / ghi Mã số thuế, Địa chỉ xuất hóa đơn (customer.billing.view) — không có thì 2 ô khoá (máy chủ cũng bỏ qua). */
  canEditBilling: boolean;
}) {
  const t = useTranslations("components.clients.create");
  const tStatus = useTranslations("common.clientStatus");
  const router = useRouter();
  const [draft, setDraft] = useState<CreateClientDraft>(emptyCreateClientDraft);
  const [nameError, setNameError] = useState<string | null>(null);
  const [contactError, setContactError] = useState<{ index: number; message: string } | null>(null);
  const [pending, start] = useTransition();
  const nameRef = useRef<HTMLInputElement>(null);

  const set = <K extends keyof CreateClientDraft>(key: K, value: CreateClientDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const setContact = (index: number, patch: Partial<ContactDraft>) =>
    setDraft((d) => ({ ...d, contacts: d.contacts.map((c, i) => (i === index ? { ...c, ...patch } : c)) }));

  function submit() {
    const problem = createClientProblem(draft);
    setNameError(problem?.field === "name" ? t("canNhapTenKhach") : null);
    setContactError(problem?.field === "contacts" && problem.index !== undefined && problem.index >= 0 ? { index: problem.index, message: t("canNhapHoTen") } : null);
    if (problem) {
      if (problem.field === "name") nameRef.current?.focus();
      else toast.error(problem.field === "contacts" ? t("canNhapHoTenDauMoi", { n: (problem.index ?? 0) + 1 }) : t("kiemLai"));
      return;
    }
    start(async () => {
      try {
        const created = await createClientFromScreen(spaceId, draft);
        toast.success(t("daCapMa", { code: created.code ?? "" }));
        router.push(clientsTabHref(spaceId, "list"));
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  const industryOptions = [{ value: "", label: t("chonNganh") }, ...industries.map((i) => ({ value: i.id, label: i.name }))];
  const peopleOptions = [{ value: "", label: t("chuaChonPic") }, ...people.map((p) => ({ value: p.id, label: p.name }))];
  const termOptions = PAYMENT_TERM_CHOICES.map((v) => ({ value: v, label: t(`dieuKhoan.${v === "" ? "sau" : `d${v}`}`) }));
  const roleOptions = [{ value: "", label: t("chonVaiTro") }, ...CONTACT_ROLE_CHOICES.map((r) => ({ value: r, label: t(`vaiTro.${r}`) }))];
  const yesNo = [
    { value: "yes", label: t("co") },
    { value: "no", label: t("khong") },
  ];

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-[var(--os-block-gap)]"
    >
      <ClientsCard title={t("the1")} tag={<FillerTag>{t("the1Tag")}</FillerTag>} description={t("the1MoTa")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t("tenKhach")} required error={nameError}>
            {(id, desc) => (
              <input
                ref={nameRef}
                id={id}
                aria-describedby={desc}
                aria-invalid={!!nameError}
                value={draft.name}
                maxLength={200}
                onChange={(e) => {
                  set("name", e.target.value);
                  if (nameError && e.target.value.trim()) setNameError(null);
                }}
                className={cn(FORM_INPUT, nameError && "border-os-danger")}
              />
            )}
          </Field>
          <ReadOnlyField label={t("maCus")} value={nextCode} />
          <ReadOnlyField label={t("trangThai")} value={tStatus("PITCHING")} />
          <Field label={t("picPhiaOgs")}>
            {(id) => <CustomSelect id={id} value={draft.picId} onChange={(v) => set("picId", v)} options={peopleOptions} alwaysSearchable />}
          </Field>
          <Field label={t("tenNhanDauTien")}>
            {(id) => (
              <input id={id} value={draft.brandName} maxLength={120} placeholder={t("coTheThemSau")} onChange={(e) => set("brandName", e.target.value)} className={FORM_INPUT} />
            )}
          </Field>
          <Field label={t("nganh")}>
            {(id) => <CustomSelect id={id} value={draft.industryId} onChange={(v) => set("industryId", v)} options={industryOptions} />}
          </Field>
          <div className="sm:col-span-2 lg:col-span-3">
            <ChannelChips label={t("kenh")} value={draft.channels} onChange={(v) => set("channels", v)} />
          </div>
        </div>
      </ClientsCard>

      <ClientsCard title={t("the2")} tag={<FillerTag>{t("the2Tag")}</FillerTag>} description={t("the2MoTa")}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t("phapNhan")}>
            {(id) => <input id={id} value={draft.legalEntity} maxLength={300} placeholder={t("phapNhanGoiY")} onChange={(e) => set("legalEntity", e.target.value)} className={FORM_INPUT} />}
          </Field>
          <Field label={t("maSoThue")} hint={canEditBilling ? undefined : t("chiNguoiCoQuyenHoaDon")}>
            {(id, desc) => (
              <input
                id={id}
                aria-describedby={desc}
                inputMode="numeric"
                value={draft.taxCode}
                maxLength={20}
                disabled={!canEditBilling}
                placeholder={t("maSoThueGoiY")}
                onChange={(e) => set("taxCode", e.target.value)}
                className={FORM_INPUT}
              />
            )}
          </Field>
          <Field label={t("diaChi")} hint={canEditBilling ? undefined : t("chiNguoiCoQuyenHoaDon")}>
            {(id, desc) => (
              <input
                id={id}
                aria-describedby={desc}
                value={draft.address}
                maxLength={2000}
                disabled={!canEditBilling}
                placeholder={t("diaChiGoiY")}
                onChange={(e) => set("address", e.target.value)}
                className={FORM_INPUT}
              />
            )}
          </Field>
          <Field label={t("emailHoaDon")}>
            {(id) => (
              <input id={id} type="email" value={draft.billingEmail} maxLength={200} placeholder={t("emailHoaDonGoiY")} onChange={(e) => set("billingEmail", e.target.value)} className={FORM_INPUT} />
            )}
          </Field>
          <Field label={t("dieuKhoanThanhToan")}>
            {(id) => <CustomSelect id={id} value={draft.paymentTerm} onChange={(v) => set("paymentTerm", v)} options={termOptions} />}
          </Field>
        </div>
      </ClientsCard>

      <ClientsCard title={t("the3")} tag={<FillerTag>{t("the3Tag")}</FillerTag>} description={t("the3MoTa")}>
        <div className="space-y-4">
          {draft.contacts.map((c, i) => (
            <fieldset key={i} className={cn("min-w-0", i > 0 && "border-t border-dashed border-os-line pt-4")}>
              <legend className="sr-only">{t("dauMoiThu", { n: i + 1 })}</legend>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Field label={t("hoTen")} error={contactError?.index === i ? contactError.message : null}>
                  {(id, desc) => (
                    <input
                      id={id}
                      aria-describedby={desc}
                      value={c.fullName}
                      maxLength={200}
                      placeholder={t("hoTenGoiY")}
                      onChange={(e) => setContact(i, { fullName: e.target.value })}
                      className={FORM_INPUT}
                    />
                  )}
                </Field>
                <Field label={t("chucDanh")}>
                  {(id) => <input id={id} value={c.title} maxLength={200} placeholder={t("chucDanhGoiY")} onChange={(e) => setContact(i, { title: e.target.value })} className={FORM_INPUT} />}
                </Field>
                <Field label={t("dienThoai")}>
                  {(id) => (
                    <input id={id} type="tel" value={c.phone} maxLength={50} placeholder={t("dienThoaiGoiY")} onChange={(e) => setContact(i, { phone: e.target.value })} className={FORM_INPUT} />
                  )}
                </Field>
                <Field label={t("email")}>
                  {(id) => (
                    <input id={id} type="email" value={c.email} maxLength={200} placeholder={t("emailGoiY")} onChange={(e) => setContact(i, { email: e.target.value })} className={FORM_INPUT} />
                  )}
                </Field>
                <Field label={t("vaiTroNhan")}>
                  {(id) => <CustomSelect id={id} value={c.role} onChange={(v) => setContact(i, { role: v as ContactDraft["role"] })} options={roleOptions} />}
                </Field>
                <Field label={t("zalo")}>
                  {(id) => <CustomSelect id={id} value={c.zalo ? "yes" : "no"} onChange={(v) => setContact(i, { zalo: v === "yes" })} options={yesNo} />}
                </Field>
                <Field label={t("dauMoiChinh")}>
                  {(id) => (
                    <CustomSelect
                      id={id}
                      value={c.primary ? "yes" : "no"}
                      // Chỉ 1 đầu mối chính: chọn "Có" ở cụm này thì các cụm khác về "Không".
                      onChange={(v) =>
                        setDraft((d) => ({ ...d, contacts: d.contacts.map((x, j) => (j === i ? { ...x, primary: v === "yes" } : v === "yes" ? { ...x, primary: false } : x)) }))
                      }
                      options={yesNo}
                    />
                  )}
                </Field>
                {i > 0 && (
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, contacts: d.contacts.filter((_, j) => j !== i) }))}
                      className="inline-flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-os-muted hover:bg-os-page hover:text-os-danger"
                    >
                      <Trash2 size={14} aria-hidden />
                      {t("boDauMoi")}
                    </button>
                  </div>
                )}
              </div>
            </fieldset>
          ))}
          {draft.contacts.length < MAX_CREATE_CONTACTS && (
            <button
              type="button"
              onClick={() => setDraft((d) => ({ ...d, contacts: [...d.contacts, emptyContact(d.contacts.length)] }))}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-os-line bg-os-surface px-2.5 text-[12px] font-medium text-os-ink hover:bg-os-page"
            >
              <Plus size={13} aria-hidden />
              {t("themDauMoi")}
            </button>
          )}
        </div>
      </ClientsCard>

      <div className="flex flex-wrap items-center gap-2">
        <ClientsBackButton />
        <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-10 px-4 text-[13px]")}>
          {pending ? t("dangLuu") : t("luuKhachHang")}
        </button>
      </div>
    </form>
  );
}
