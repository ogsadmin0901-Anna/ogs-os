import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Eye, Lock, Pencil } from "lucide-react";
import { RichTextEditor } from "@/components/rich-text-editor";
import { useFormat } from "@/components/i18n/use-format";
import { ALL_WORK_PATH, workKey } from "@/lib/all-work/all-work-model";
import type { AllWorkDetailData } from "@/lib/all-work/all-work-queries";
import { displayAreaOf, isWorkArea } from "@/lib/tasks/task-area-model";
import { StatusChip } from "./all-work-list";

// Chi tiết việc CHỈ XEM của "Tất cả việc" (OGS-141): mở được mọi việc (kể cả không gian chưa là thành viên, việc có Mức bảo mật) với
// người có quyền "Xem tất cả việc". Không có ô sửa / nút xoá / ô bình luận. Người xem có quyền sửa theo lối thường → nút "Mở để sửa"
// (trang việc trong không gian); xem được nhưng không sửa được → "Mở trong không gian".

const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 truncate text-[14px] text-slate-800">{children}</dd>
    </div>
  );
}

function Card({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-slate-900">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function AllWorkDetail({ item, access }: { item: AllWorkDetailData; access: { canOpen: boolean; canEdit: boolean } }) {
  const t = useTranslations("components.allWork.allWorkDetail");
  const tPriority = useTranslations("common.priority");
  const tlArea = useTranslations("common.workArea");
  const fmt = useFormat();
  const key = workKey(item);
  const project = item.projectGroup?.project ?? item.parent?.projectGroup?.project ?? null;
  const spaceHref = item.space ? `/spaces/${item.space.id}/work-items/${item.id}` : null;
  const area = displayAreaOf(isWorkArea(item.area) ? item.area : null, item.space?.key);
  const none = <span className="text-slate-400">—</span>;
  const deadline = dateOnly(item.deadline);
  const startDate = dateOnly(item.startDate);

  return (
    <div className="mx-auto max-w-5xl space-y-4 animate-fade-in">
      <Link href={ALL_WORK_PATH} className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-medium text-slate-600 hover:text-blue-600 md:min-h-0 md:text-[13px]">
        <ArrowLeft size={14} aria-hidden />
        {t("tatCaViec")}
      </Link>

      <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 sm:flex-row sm:items-center sm:justify-between" role="note" data-read-only-notice>
        <p className="flex items-start gap-2">
          <Eye size={16} aria-hidden className="mt-0.5 shrink-0" />
          <span>{access.canOpen ? (access.canEdit ? t("cheDoChiXemCoQuyenSua") : t("cheDoChiXemKhongSua")) : t("cheDoChiXemNgoaiKhongGian")}</span>
        </p>
        {access.canOpen && spaceHref && (
          <Link
            href={spaceHref}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white px-3.5 text-[13px] font-semibold text-slate-800 ring-1 ring-amber-200 hover:bg-amber-100 md:h-9"
            data-open-in-space
          >
            {access.canEdit && <Pencil size={14} aria-hidden />}
            {access.canEdit ? t("moDeSua") : t("moTrongKhongGian")}
          </Link>
        )}
      </div>

      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {key && <span className="font-mono font-semibold text-slate-500">{key}</span>}
          {item.workItemType && (
            <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
              <span aria-hidden>{item.workItemType.icon}</span>
              {item.workItemType.name}
            </span>
          )}
          <StatusChip status={item.status} />
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
            {t("uuTien")}: {tPriority(item.priority)}
          </span>
          {item.securityLevel && (
            <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700" data-security-level>
              <Lock size={11} aria-hidden />
              {t("mucBaoMat", { name: item.securityLevel.name })}
            </span>
          )}
        </div>
        <h1 className="text-[20px] font-bold leading-snug text-slate-900 md:text-[22px]">{item.title}</h1>
      </header>

      <Card title={t("thongTin")}>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* OGS-243: việc cũ ghi OS mà nằm ở space People hiện là Nhân sự (chỉ đổi chữ). */}
          <Field label={t("khongGianViec")}>{area ? tlArea(area) : none}</Field>
          <Field label={t("khongGian")}>{item.space?.name ?? none}</Field>
          <Field label={t("duAn")}>{project?.name ?? none}</Field>
          <Field label={t("khachHang")}>{item.customer?.name ?? item.crmCustomerLinks[0]?.customer.name ?? none}</Field>
          <Field label={t("nhan")}>{item.brand?.name ?? none}</Field>
          <Field label={t("dichVu")}>{item.service?.name ?? none}</Field>
          <Field label={t("nguoiLam")}>{item.assignee?.name ?? <span className="font-medium italic text-amber-700">{t("chuaGan")}</span>}</Field>
          <Field label={t("nguoiTao")}>{item.reporter?.name ?? none}</Field>
          <Field label={t("nguoiPhuTrach")}>{item.manager?.name ?? none}</Field>
          <Field label={t("viecCha")}>{item.parent ? `${workKey(item.parent) ?? ""} ${item.parent.title}`.trim() : none}</Field>
          <Field label={t("sprint")}>{item.sprint?.name ?? none}</Field>
          <Field label={t("ngayBatDau")}>{startDate ? fmt.date(startDate) : none}</Field>
          <Field label={t("han")}>{deadline ? fmt.date(deadline) : none}</Field>
          <Field label={t("taoLuc")}>{fmt.dateTime(item.createdAt)}</Field>
          <Field label={t("capNhatLuc")}>{fmt.dateTime(item.updatedAt)}</Field>
        </dl>
      </Card>

      <Card title={t("moTa")}>
        {item.description?.trim() ? (
          <div className="text-[14px] text-slate-800">
            <RichTextEditor value={item.description} readOnly />
          </div>
        ) : (
          <p className="text-[13px] text-slate-500">{t("chuaCoMoTa")}</p>
        )}
      </Card>

      <Card title={t("viecCon")} aside={<span className="text-[12px] tabular-nums text-slate-500">{item.subtasks.length}</span>}>
        {item.subtasks.length === 0 ? (
          <p className="text-[13px] text-slate-500">{t("khongCoViecCon")}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {item.subtasks.map((s) => {
              const due = dateOnly(s.deadline);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[13px]">
                  <StatusChip status={s.status} />
                  <span className="min-w-0 flex-1 text-slate-800">{s.title}</span>
                  <span className="text-slate-500">{s.assignee?.name ?? t("chuaGan")}</span>
                  {due && <span className="tabular-nums text-slate-500">{fmt.date(due)}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title={t("binhLuanGanDay")} aside={<span className="text-[12px] tabular-nums text-slate-500">{item.comments.length}</span>}>
        {item.comments.length === 0 ? (
          <p className="text-[13px] text-slate-500">{t("chuaCoBinhLuan")}</p>
        ) : (
          <ul className="space-y-3">
            {item.comments.map((c) => (
              <li key={c.id} className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-slate-800">{c.author.name}</span>
                  <span className="tabular-nums text-slate-500">{fmt.dateTime(c.createdAt)}</span>
                </div>
                <div className="mt-1 text-[13px] text-slate-700">
                  <RichTextEditor value={c.content} readOnly />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
