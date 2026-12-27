"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, ClipboardList, Pencil, X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { OS_ACTION_CLASS, StatusChip } from "@/components/os/os-ui";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import { ApplyTemplateDialog } from "@/components/projects/apply-template-dialog";
import { projectHref } from "@/components/projects/project-ui";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { OpsCalcBlock } from "@/components/commerce/commerce-ops-calc";
import { CommerceOpsFormDialog } from "@/components/commerce/commerce-ops-form";
import { setCommerceOpsArchived } from "@/actions/commerce-ops";
import { actionErrorMessage } from "@/lib/action-error";
import { COMMERCE_TEMPLATE_NAME, TYPE_TAB, type TriState } from "@/lib/commerce/commerce-catalog";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { formatNumber } from "@/lib/commerce/commerce-formulas";
import { OPS_FIELDS, type OpsFieldSpec } from "@/lib/commerce/commerce-ops-fields";
import type { OpsRecordRow } from "@/lib/commerce/commerce-ops-types";
import { formatYmd } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";

// Ngăn kéo chi tiết hồ sơ Commerce (OGS-80 mục 7): thông tin chung (khách CUS, dự án PRJ, PIC), ô tự tính / cờ đỏ, thông tin kênh,
// nút Sửa / Lưu trữ (commerce.manage) và "Áp checklist" — mở hộp thoại OGS-67 đã chọn sẵn mẫu của tab + khách + dự án. KHÔNG hiện tiến độ
// task (theo dõi ở Dự án & Công việc). Mobile: ngăn rộng hết màn, 1 cột.

const label = (code: string | null | undefined, name: string) => (code ? `${code} · ${name}` : name);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

function Info({ items }: { items: readonly { label: string; value: ReactNode; wide?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-[12px] sm:grid-cols-2">
      {items.map((it) => (
        <div key={it.label} className={cn("min-w-0", it.wide && "sm:col-span-2")}>
          <dt className="text-[11px] text-slate-500">{it.label}</dt>
          <dd className="min-w-0 whitespace-pre-line break-words text-slate-800">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FieldValue({ spec, value }: { spec: OpsFieldSpec; value: unknown }) {
  const { t, locale } = useCommerceT();
  if (value === null || value === undefined || value === "") return <span className="text-slate-400">—</span>;
  if (spec.kind === "tri") {
    const v = value as TriState;
    return <StatusChip label={t(`tri.${v}` as CommerceMsgKey)} tone={v === "YES" ? "green" : "red"} />;
  }
  if (spec.kind === "money" || spec.kind === "decimal") return <span className="tabular-nums">{formatNumber(Number(value), locale)}</span>;
  if (spec.kind === "url") {
    return (
      <a href={String(value)} target="_blank" rel="noopener noreferrer" className="break-all text-os-accent underline underline-offset-2">
        {String(value)}
      </a>
    );
  }
  return <>{String(value)}</>;
}

export function CommerceOpsDrawer({ row, canManage, onClose }: { row: OpsRecordRow; canManage: boolean; onClose: () => void }) {
  const { t, locale } = useCommerceT();
  const router = useRouter();
  const titleId = useId();
  const [child, setChild] = useState<"edit" | "apply" | null>(null);
  const [busy, setBusy] = useState(false);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: child === null });
  const tab = TYPE_TAB[row.type];
  const templateName = COMMERCE_TEMPLATE_NAME[row.type];

  useEffect(() => {
    if (child) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [child, busy, onClose]);

  async function toggleArchive() {
    setBusy(true);
    try {
      await setCommerceOpsArchived(row.id, !row.archived);
      toast.success(t(row.archived ? "detail.unarchivedDone" : "detail.archivedDone"));
      router.refresh();
      if (!row.archived) onClose();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const details = row.details as unknown as Record<string, unknown>;
  // OGS-131: chỉ cần khách — dự án chọn trong hộp (chỉ dự án của khách trong Clients; dự án của hồ sơ ở space khác không dùng được).
  const canApply = !!row.customer;

  return (
    <>
      {createPortal(
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/30" onClick={busy ? undefined : onClose} />
          <div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            data-commerce-drawer={row.id}
            className="relative flex h-full w-full max-w-[640px] flex-col bg-white shadow-2xl"
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{t(`tab.${tab}` as CommerceMsgKey)}</p>
                <h2 id={titleId} className="break-words text-[16px] font-bold text-os-ink">
                  {row.name}
                </h2>
                {row.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
              </div>
              <button type="button" onClick={onClose} disabled={busy} aria-label={t("detail.close")} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <X className="size-4" />
              </button>
            </header>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {row.archived && <p className="rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{t("detail.archivedNote")}</p>}
              <Section title={t("detail.info")}>
                <Info
                  items={[
                    { label: t("field.customerId"), value: row.customer ? label(row.customer.code, row.customer.name) : "—" },
                    {
                      label: t("field.projectId"),
                      value: row.project ? (
                        <>
                          <Link href={projectHref(row.project.spaceId, row.project.id)} className="text-os-accent underline underline-offset-2">
                            {label(row.project.code, row.project.name)}
                          </Link>
                          {/* OGS-292: hồ sơ cũ có dự án không gắn với khách — chỉ cảnh báo, dữ liệu giữ nguyên tới khi người sửa. */}
                          {row.projectMismatch && (
                            <span role="status" data-commerce-project-mismatch className="mt-0.5 block text-[11px] font-medium text-amber-700">
                              {t("flag.projectMismatch")}
                            </span>
                          )}
                        </>
                      ) : (
                        "—"
                      ),
                    },
                    { label: t("field.picUserId"), value: row.pic?.name ?? "—" },
                  ]}
                />
              </Section>
              <Section title={t("calc.title")}>
                <OpsCalcBlock row={row} />
              </Section>
              <Section title={t("detail.channel")}>
                <Info items={OPS_FIELDS[row.type].map((spec) => ({ label: t(spec.label), value: <FieldValue spec={spec} value={details[spec.key]} />, wide: spec.wide }))} />
                {row.type === "ECOMMERCE" && (
                  <div className="mt-3">
                    <p className="text-[11px] text-slate-500">{t("field.saleCalendar")}</p>
                    {row.details.saleCalendar.length === 0 ? (
                      <p className="text-[12px] text-slate-400">—</p>
                    ) : (
                      <ul className="mt-1 space-y-0.5 text-[12px] text-slate-800">
                        {row.details.saleCalendar.map((s, i) => (
                          <li key={i}>
                            <span className="tabular-nums">{formatYmd(s.date, locale)}</span> · {s.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {row.type === "CROSS_BORDER" && (
                  <div className="mt-3">
                    <p className="text-[11px] text-slate-500">{t("field.evidenceLinks")}</p>
                    {row.details.evidenceLinks.length === 0 ? (
                      <p className="text-[12px] text-slate-400">—</p>
                    ) : (
                      <ul className="mt-1 space-y-0.5 text-[12px]">
                        {row.details.evidenceLinks.map((l, i) => (
                          <li key={i} className="break-all">
                            <span className="text-slate-800">{l.label}: </span>
                            <a href={l.url} target="_blank" rel="noopener noreferrer" className="text-os-accent underline underline-offset-2">
                              {l.url}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Section>
            </div>
            <footer className="space-y-2 border-t border-slate-100 px-5 py-3">
              <p className="text-[11px] text-slate-500">{canApply ? t("detail.applyHint", { template: templateName }) : t("detail.applyMissing")}</p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {canManage && (
                  <>
                    <button type="button" data-commerce-archive onClick={() => void toggleArchive()} disabled={busy} className={BTN_GHOST}>
                      {row.archived ? <ArchiveRestore size={12} aria-hidden /> : <Archive size={12} aria-hidden />}
                      {t(row.archived ? "detail.unarchive" : "detail.archive")}
                    </button>
                    <button type="button" data-commerce-edit onClick={() => setChild("edit")} disabled={busy} className={BTN_GHOST}>
                      <Pencil size={12} aria-hidden /> {t("detail.edit")}
                    </button>
                  </>
                )}
                <button type="button" data-commerce-apply onClick={() => setChild("apply")} disabled={busy || !canApply} className={OS_ACTION_CLASS}>
                  <ClipboardList size={12} aria-hidden /> {t("detail.apply")}
                </button>
              </div>
            </footer>
          </div>
        </div>,
        document.body,
      )}
      {child === "edit" && <CommerceOpsFormDialog tab={tab} initial={row} onClose={() => setChild(null)} />}
      {child === "apply" && row.customer && (
        <ApplyTemplateDialog
          onClose={() => setChild(null)}
          preset={{
            templateName,
            customer: { id: row.customer.id, label: label(row.customer.code, row.customer.name) },
            projectId: row.project?.id ?? null,
            commerceRecordId: row.id,
          }}
        />
      )}
    </>
  );
}
