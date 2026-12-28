"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { Field, FORM_INPUT, ReadOnlyField } from "@/components/clients/clients-form-ui";
import { addClientContactFromScreen, updateClientInfoFromScreen } from "@/actions/clients-screen";
import { actionErrorMessage } from "@/lib/action-error";
import { CONTACT_ROLE_CHOICES, PAYMENT_TERM_CHOICES, emptyContact, paymentTermChoice, type ContactDraft } from "@/lib/crm/clients-create-model";
import type { ClientInfo, ClientInfoDraft } from "@/lib/crm/clients-info-model";
import { cn } from "@/lib/utils";

// Tab "Thông tin & Đầu mối" (OGS-247, Mockup Phần 3 + Anna chốt 24/12): ô chọn Khách hàng (không có "Tất cả"), thẻ Thông tin pháp lý & thanh
// toán (7 dòng), thẻ Nhãn hàng của khách, thẻ Đầu mối liên hệ. Nút "+ Thêm đầu mối" và "Sửa thông tin" chỉ CEO và Commercial Manager (máy chủ
// kiểm lại). Form chỉ gồm các ô đang hiện ở tab; Mã CUS chỉ đọc. Không có tiền ở tab này.
// OGS-356: nay là khối "Thông tin & pháp lý" + Đầu mối của Client 360 (1 khách đã chọn ở ô Phạm vi khách hàng của khung). Nút "+ Thêm đầu mối"
// chuyển lên nút chính đầu màn ("＋ Đầu mối" — mở hộp qua useClientsMainAction); ?section=info (link cũ ?tab=info) cuộn tới khối này.
// OGS-358: dựng lại theo mockup Tab 2 — file này còn 2 khối cột phải của Client 360 (Đầu mối, Thông tin & pháp lý thu gọn bằng <details>) và
// 2 form giữ nguyên (Thêm đầu mối, Sửa thông tin khách — máy chủ kiểm quyền ở src/actions/clients-screen.ts). Bảng Nhãn hàng chuyển sang
// khối "Nhãn hàng & dự án" (clients-overview-tab.tsx).

const BUTTON_GHOST =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink hover:bg-os-page";

/** Khối "Đầu mối" (cột phải Client 360): mỗi đầu mối — tên (+ Chính), Vai trò · Email, Điện thoại. Nút "＋ Thêm" chỉ khi có quyền. */
export function ClientContactsPanel({ info, onAdd }: { info: ClientInfo; onAdd: (() => void) | null }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const t360 = useTranslations("components.clients.c360");
  return (
    <section className="panel" aria-labelledby="c360-contacts">
      <div className="panelhead">
        <h2 id="c360-contacts">{t360("dauMoi")}</h2>
        {onAdd && (
          <button type="button" className="mini" onClick={onAdd}>
            {t360("themDauMoi")}
          </button>
        )}
      </div>
      {info.contacts.length === 0 ? (
        <p data-screen-state="empty" className="empty">
          {t("chuaCoDauMoi")}
        </p>
      ) : (
        <ul className="sectionbody c360contacts">
          {info.contacts.map((c) => {
            const role = c.role ? tCreate(`vaiTro.${c.role}`) : c.title;
            const line = [role, c.email].filter(Boolean).join(" · ");
            return (
              <li key={c.id}>
                <b>{c.fullName}</b>
                {c.isPrimary && <span className="chip">{t("chinh")}</span>}
                {line && <p className="sub">{line}</p>}
                {c.phone && (
                  <p className="sub">
                    <a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}>{c.phone}</a>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * Khối "Thông tin & pháp lý" (thu gọn bằng <details>): Pháp nhân, Mã số thuế, Địa chỉ, Email nhận hóa đơn, Điều khoản thanh toán, PIC phía
 * OGS. Mã số thuế / Địa chỉ chỉ người có quyền xem thông tin hoá đơn (máy chủ không gửi giá trị khi không có quyền). `focus` (?section=info) →
 * mở sẵn và cuộn tới.
 */
export function ClientLegalPanel({ info, focus = false }: { info: ClientInfo; focus?: boolean }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const t360 = useTranslations("components.clients.c360");
  const [open, setOpen] = useState(focus);
  const rootRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (focus) rootRef.current?.scrollIntoView({ block: "start" });
  }, [focus]);
  const dash = <span className="meta">—</span>;
  const billingHidden = (
    <span className="meta" title={t("anTheoQuyenGiaiThich")}>
      {t("anTheoQuyen")}
      <span className="sr-only">{` (${t("anTheoQuyenGiaiThich")})`}</span>
    </span>
  );
  const termLabel = (days: number | null) => {
    const choice = paymentTermChoice(days);
    if (days !== null && choice === "") return t("soNgay", { n: days });
    return days === null ? dash : tCreate(`dieuKhoan.${choice === "" ? "sau" : `d${choice}`}`);
  };
  const fields: { key: string; label: string; value: ReactNode }[] = [
    { key: "legal", label: t("phapNhan"), value: info.legalEntity || dash },
    { key: "tax", label: t("maSoThue"), value: info.billingVisible ? info.taxCode || dash : billingHidden },
    { key: "address", label: t("diaChi"), value: info.billingVisible ? info.address || dash : billingHidden },
    { key: "email", label: t("emailHoaDon"), value: info.billingEmail || dash },
    { key: "term", label: t("dieuKhoanThanhToan"), value: termLabel(info.paymentTerm) },
    { key: "pic", label: t("picPhiaOgs"), value: info.pic?.name ?? dash },
  ];
  return (
    <section ref={rootRef} id="client-info" className="panel scroll-mt-4" data-c360-legal>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>
          {t360("thongTinPhapLy")} <span className="meta">{open ? t360("thuGon") : t360("moDeXem")}</span>
        </summary>
        <dl className="sectionbody detailsgrid">
          {fields.map((f) => (
            <div key={f.key} className="field">
              <dt>
                <small>{f.label}</small>
              </dt>
              <dd>
                <b>{f.value}</b>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

export function AddContactDialog({ spaceId, customerId, hasPrimary, onClose }: { spaceId: string; customerId: string; hasPrimary: boolean; onClose: () => void }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const router = useRouter();
  const [draft, setDraft] = useState<ContactDraft>(() => ({ ...emptyContact(0), primary: !hasPrimary }));
  const [nameError, setNameError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<ContactDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const yesNo = [
    { value: "yes", label: tCreate("co") },
    { value: "no", label: tCreate("khong") },
  ];
  const roleOptions = [{ value: "", label: tCreate("chonVaiTro") }, ...CONTACT_ROLE_CHOICES.map((r) => ({ value: r, label: tCreate(`vaiTro.${r}`) }))];

  function submit() {
    if (!draft.fullName.trim()) {
      setNameError(tCreate("canNhapHoTen"));
      return;
    }
    start(async () => {
      try {
        await addClientContactFromScreen(spaceId, customerId, draft);
        toast.success(t("daThemDauMoi", { name: draft.fullName.trim() }));
        onClose();
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <FormDialog title={t("themDauMoi")} pending={pending} onClose={onClose} onSubmit={submit} submitLabel={t("luuDauMoi")}>
      <Field label={tCreate("hoTen")} required error={nameError}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.fullName}
            maxLength={200}
            autoFocus
            aria-invalid={!!nameError}
            aria-describedby={describedBy}
            placeholder={tCreate("hoTenGoiY")}
            onChange={(e) => {
              set({ fullName: e.target.value });
              setNameError(null);
            }}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={tCreate("chucDanh")}>
        {(id) => <input id={id} value={draft.title} maxLength={200} placeholder={tCreate("chucDanhGoiY")} onChange={(e) => set({ title: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("dienThoai")}>
        {(id) => <input id={id} type="tel" value={draft.phone} maxLength={50} placeholder={tCreate("dienThoaiGoiY")} onChange={(e) => set({ phone: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("email")}>
        {(id) => <input id={id} type="email" value={draft.email} maxLength={200} placeholder={tCreate("emailGoiY")} onChange={(e) => set({ email: e.target.value })} className={FORM_INPUT} />}
      </Field>
      <Field label={tCreate("vaiTroNhan")}>
        {(id) => <CustomSelect id={id} value={draft.role} onChange={(v) => set({ role: v as ContactDraft["role"] })} options={roleOptions} />}
      </Field>
      <Field label={tCreate("zalo")}>
        {(id) => <CustomSelect id={id} value={draft.zalo ? "yes" : "no"} onChange={(v) => set({ zalo: v === "yes" })} options={yesNo} />}
      </Field>
      <Field label={tCreate("dauMoiChinh")} hint={hasPrimary ? t("chinhMoiThayCu") : undefined}>
        {(id) => <CustomSelect id={id} value={draft.primary ? "yes" : "no"} onChange={(v) => set({ primary: v === "yes" })} options={yesNo} />}
      </Field>
    </FormDialog>
  );
}

export function EditInfoDialog({ spaceId, info, people, onClose }: { spaceId: string; info: ClientInfo; people: readonly { id: string; name: string }[]; onClose: () => void }) {
  const t = useTranslations("components.clients.info");
  const tCreate = useTranslations("components.clients.create");
  const router = useRouter();
  const [draft, setDraft] = useState<ClientInfoDraft>(() => ({
    name: info.name,
    legalEntity: info.legalEntity ?? "",
    taxCode: info.taxCode ?? "",
    address: info.address ?? "",
    billingEmail: info.billingEmail ?? "",
    paymentTerm: paymentTermChoice(info.paymentTerm),
    picId: info.pic?.id ?? "",
  }));
  const [nameError, setNameError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof ClientInfoDraft>(key: K, value: ClientInfoDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const termOptions = PAYMENT_TERM_CHOICES.map((v) => ({ value: v, label: tCreate(`dieuKhoan.${v === "" ? "sau" : `d${v}`}`) }));
  // PIC hiện tại có thể không còn trong danh sách (đã rời space) — vẫn giữ để không vô tình đổi người phụ trách.
  const peopleOptions = [
    ...(info.pic && !people.some((p) => p.id === info.pic!.id) ? [{ value: info.pic.id, label: info.pic.name }] : []),
    ...(info.pic ? [] : [{ value: "", label: tCreate("chuaChonPic") }]),
    ...people.map((p) => ({ value: p.id, label: p.name })),
  ];

  function submit() {
    if (!draft.name.trim()) {
      setNameError(tCreate("canNhapTenKhach"));
      return;
    }
    start(async () => {
      try {
        await updateClientInfoFromScreen(spaceId, info.id, draft);
        toast.success(t("daLuuThongTin"));
        onClose();
        router.refresh();
      } catch (err) {
        toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
      }
    });
  }

  return (
    <FormDialog title={t("suaThongTin")} pending={pending} onClose={onClose} onSubmit={submit} submitLabel={t("luuThongTin")} wide>
      <Field label={tCreate("tenKhach")} required error={nameError} className="sm:col-span-2">
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.name}
            maxLength={200}
            autoFocus
            aria-invalid={!!nameError}
            aria-describedby={describedBy}
            onChange={(e) => {
              set("name", e.target.value);
              setNameError(null);
            }}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <ReadOnlyField label={t("maCusChiDoc")} value={info.code ?? "—"} />
      <Field label={t("picPhiaOgs")}>{(id) => <CustomSelect id={id} value={draft.picId} onChange={(v) => set("picId", v)} options={peopleOptions} />}</Field>
      <Field label={t("phapNhan")} className="sm:col-span-2">
        {(id) => <input id={id} value={draft.legalEntity} maxLength={300} placeholder={tCreate("phapNhanGoiY")} onChange={(e) => set("legalEntity", e.target.value)} className={FORM_INPUT} />}
      </Field>
      <Field label={t("maSoThue")} hint={info.billingVisible ? undefined : tCreate("chiNguoiCoQuyenHoaDon")}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.taxCode}
            maxLength={50}
            inputMode="numeric"
            disabled={!info.billingVisible}
            aria-describedby={describedBy}
            placeholder={tCreate("maSoThueGoiY")}
            onChange={(e) => set("taxCode", e.target.value)}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={t("emailHoaDon")}>
        {(id) => (
          <input id={id} type="email" value={draft.billingEmail} maxLength={200} placeholder={tCreate("emailHoaDonGoiY")} onChange={(e) => set("billingEmail", e.target.value)} className={FORM_INPUT} />
        )}
      </Field>
      <Field label={t("diaChi")} className="sm:col-span-2" hint={info.billingVisible ? undefined : tCreate("chiNguoiCoQuyenHoaDon")}>
        {(id, describedBy) => (
          <input
            id={id}
            value={draft.address}
            maxLength={2000}
            disabled={!info.billingVisible}
            aria-describedby={describedBy}
            placeholder={tCreate("diaChiGoiY")}
            onChange={(e) => set("address", e.target.value)}
            className={FORM_INPUT}
          />
        )}
      </Field>
      <Field label={t("dieuKhoanThanhToan")} className="sm:col-span-2">
        {(id) => <CustomSelect id={id} value={draft.paymentTerm} onChange={(v) => set("paymentTerm", v)} options={termOptions} />}
      </Field>
    </FormDialog>
  );
}

function FormDialog({
  title,
  pending,
  onClose,
  onSubmit,
  submitLabel,
  wide = false,
  children,
}: {
  title: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("components.clients.info");
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className={cn("max-h-[90dvh] overflow-y-auto", wide ? "sm:max-w-[640px]" : "sm:max-w-[480px]")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="space-y-4"
        >
          <div className={cn("grid gap-3", wide && "sm:grid-cols-2")}>{children}</div>
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={pending} className={BUTTON_GHOST}>
              {t("huy")}
            </button>
            <button type="submit" disabled={pending} className={cn(OS_ACTION_CLASS, "h-9 px-4 text-[13px]")}>
              {pending ? t("dangLuu") : submitLabel}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
