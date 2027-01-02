"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, History, Info } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { useFormat } from "@/components/i18n/use-format";
import { ScreenEmpty, ScreenLoading } from "@/components/screen-state";
import { BTN_GHOST } from "@/components/finance/finance-ui";
import {
  FIN_DELETE_KINDS,
  finDeleteLogHref,
  isFinDeleteKind,
  type FinDeleteLogFilters,
  type FinDeleteSnapshot,
  type SnapField,
} from "@/lib/finance/fin-delete-log-model";
import type { FinDeleteLogPage, FinDeleteLogRow } from "@/lib/finance/fin-delete-log-server";
import { cn } from "@/lib/utils";

// OGS-438 — màn "Nhật ký xoá" (/finance/deleted-log, chỉ CEO): ghi chú cố định, bộ lọc Từ ngày · Đến ngày · Loại · Người xoá (trên URL), danh
// sách mới nhất trước (Thời điểm · Người xoá · Loại · Mã chứng từ · Tóm tắt) có phân trang; bấm 1 dòng → mở nội dung cũ (nhãn : giá trị) kèm
// lịch sử duyệt, các đợt chi, phần bị xoá / đổi kéo theo. Chỉ đọc — không có nút sửa / xoá. Dưới lg: mỗi dòng là thẻ xếp dọc (khung 390px).

const GRID = "lg:grid lg:grid-cols-[150px_150px_160px_150px_minmax(0,1fr)_20px] lg:items-center lg:gap-3";

export function FinDeleteLogView({ page, filters }: { page: FinDeleteLogPage; filters: FinDeleteLogFilters }) {
  const t = useTranslations("components.finance.deleteLog");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (changes: Partial<FinDeleteLogFilters>) =>
    startTransition(() => router.push(finDeleteLogHref(filters, { page: 1, ...changes }), { scroll: false }));
  const dirty = !!(filters.from || filters.to || filters.kind || filters.actor);

  return (
    <div data-page="finance-deleted-log" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/finance" className="inline-flex items-center gap-1 text-[12px] font-medium text-os-accent hover:underline">
          <ArrowLeft size={13} aria-hidden /> {t("veTaiChinh")}
        </Link>
        <h1 className="flex items-center gap-1.5 text-[16px] font-semibold text-slate-900">
          <History size={16} aria-hidden className="text-slate-500" /> {t("tieuDe")}
        </h1>
      </div>
      <p className="text-[13px] text-os-muted">{t("moTa")}</p>
      <p role="note" data-fin-delete-note className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
        <Info size={15} aria-hidden className="mt-0.5 shrink-0" />
        <span>{t("ghiChuCoDinh")}</span>
      </p>

      <div role="group" aria-label={t("boLoc")} className="grid min-w-0 grid-cols-2 items-center gap-2 lg:flex lg:flex-wrap">
        <div className="flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-center lg:gap-1.5">
          <label htmlFor="fin-dl-from" className="text-[12px] font-medium text-slate-500">
            {t("tuNgay")}
          </label>
          <DmyDatePicker
            id="fin-dl-from"
            value={filters.from ?? ""}
            onChange={(v) => go({ from: v || null })}
            placeholder={t("chonNgay")}
            clearLabel={t("boNgay")}
            className="w-full lg:w-[150px] [&>button]:h-8 [&>button]:text-[12px]"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 lg:flex-row lg:items-center lg:gap-1.5">
          <label htmlFor="fin-dl-to" className="text-[12px] font-medium text-slate-500">
            {t("denNgay")}
          </label>
          <DmyDatePicker
            id="fin-dl-to"
            value={filters.to ?? ""}
            onChange={(v) => go({ to: v || null })}
            placeholder={t("chonNgay")}
            clearLabel={t("boNgay")}
            className="w-full lg:w-[150px] [&>button]:h-8 [&>button]:text-[12px]"
          />
        </div>
        <CustomSelect
          variant="filter"
          label={t("loai")}
          allValue=""
          value={filters.kind ?? ""}
          onChange={(v) => go({ kind: isFinDeleteKind(v) ? v : null })}
          fullWidth="belowLg"
          options={[{ value: "", label: t("tatCaLoai") }, ...FIN_DELETE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))]}
          aria-label={t("loai")}
        />
        <CustomSelect
          variant="filter"
          label={t("nguoiXoa")}
          allValue=""
          value={filters.actor ?? ""}
          onChange={(v) => go({ actor: v || null })}
          fullWidth="belowLg"
          options={[{ value: "", label: t("tatCaNguoi") }, ...page.actors]}
          aria-label={t("nguoiXoa")}
        />
        {dirty && (
          <button
            type="button"
            onClick={() => go({ from: null, to: null, kind: null, actor: null })}
            className="justify-self-start whitespace-nowrap text-[12px] font-medium text-os-accent hover:underline"
          >
            {t("xoaBoLoc")}
          </button>
        )}
      </div>

      {pending ? (
        <ScreenLoading variant="table" rows={6} label={t("dangTai")} />
      ) : page.rows.length === 0 ? (
        <ScreenEmpty title={dirty ? t("trongLoc") : t("trong")} icon={<History size={22} />} />
      ) : (
        <>
          <p className="text-[12px] text-slate-500">{t("tong", { total: page.total })}</p>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div aria-hidden className={cn("hidden border-b border-slate-200 bg-slate-50 px-3 py-2 text-[12px] font-semibold text-slate-600", GRID)}>
              <span>{t("cot.lucXoa")}</span>
              <span>{t("cot.nguoiXoa")}</span>
              <span>{t("cot.loai")}</span>
              <span>{t("cot.ma")}</span>
              <span>{t("cot.tomTat")}</span>
              <span />
            </div>
            <ul aria-label={t("danhSach")} className="divide-y divide-slate-100">
              {page.rows.map((row) => (
                <DeleteLogRow key={row.id} row={row} />
              ))}
            </ul>
          </div>
          {page.pageCount > 1 && <Pager page={page.page} pageCount={page.pageCount} filters={filters} />}
        </>
      )}
    </div>
  );
}

function DeleteLogRow({ row }: { row: FinDeleteLogRow }) {
  const t = useTranslations("components.finance.deleteLog");
  const fmt = useFormat();
  const [open, setOpen] = useState(false);
  const kind = row.kind ? t(`kind.${row.kind}`) : "—";
  const panelId = `fin-dl-${row.id}`;
  return (
    <li data-fin-delete-row={row.id}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        title={t("xemNoiDung")}
        onClick={() => setOpen((v) => !v)}
        className={cn("block w-full px-3 py-2.5 text-left text-[13px] hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none", GRID, open && "bg-slate-50")}
      >
        {/* Dưới lg: hàng 1 = Loại + Mã · Thời điểm; hàng 2 = Tóm tắt; hàng 3 = Người xoá. */}
        <span className="flex items-center justify-between gap-2 lg:contents">
          <span className="whitespace-nowrap text-[12px] text-slate-500 lg:order-1 lg:text-[13px] lg:text-slate-700">{fmt.dateTime(row.at)}</span>
          <span className="flex min-w-0 items-center gap-1.5 lg:contents">
            <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 lg:order-3 lg:justify-self-start">{kind}</span>
            <span className="truncate font-mono text-[12px] text-slate-600 lg:order-4">{row.code ?? t("khongCoMa")}</span>
          </span>
        </span>
        <span className="mt-1 block break-words font-medium text-slate-900 lg:order-5 lg:mt-0">{row.summary || "—"}</span>
        <span className="mt-0.5 flex items-center justify-between gap-2 text-[12px] text-slate-500 lg:contents">
          <span className="truncate lg:order-2 lg:text-[13px] lg:text-slate-700">{row.actorName ?? t("khongRo")}</span>
          <ChevronDown size={16} aria-hidden className={cn("shrink-0 text-slate-400 transition-transform lg:order-6", open && "rotate-180")} />
        </span>
      </button>
      {open && (
        <div id={panelId} className="border-t border-slate-100 bg-slate-50/60 px-3 py-3">
          {row.snapshot ? <SnapshotView snapshot={row.snapshot} /> : <p className="text-[13px] text-slate-500">{t("khongDocDuoc")}</p>}
        </div>
      )}
    </li>
  );
}

function SnapshotView({ snapshot }: { snapshot: FinDeleteSnapshot }) {
  const t = useTranslations("components.finance.deleteLog");
  return (
    <div className="space-y-3" data-fin-delete-snapshot>
      <Section title={t("noiDungCu")}>
        <Fields fields={snapshot.fields} />
      </Section>
      {snapshot.lists.map((list) => (
        <Section key={list.key} title={t(`list.${list.key}`)}>
          <ol className="space-y-2">
            {list.rows.map((fields, i) => (
              <li key={i} className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                <p className="mb-1 text-[11px] font-semibold text-slate-500">{t("dongSo", { n: i + 1 })}</p>
                <Fields fields={fields} />
              </li>
            ))}
          </ol>
        </Section>
      ))}
      {snapshot.cascade.length > 0 && (
        <Section title={t("keoTheo")}>
          <ul className="space-y-2">
            {snapshot.cascade.map((c, i) => (
              <li key={i} className="rounded-md border border-slate-200 bg-white px-2.5 py-2">
                <p className="mb-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{t(`kind.${c.kind}`)}</span>
                  {c.code && <span className="font-mono text-slate-600">{c.code}</span>}
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-rose-700">{t(`effect.${c.effect}`)}</span>
                </p>
                <Fields fields={c.fields} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

const isUrl = (v: string) => /^https?:\/\/\S+$/i.test(v);

function Fields({ fields }: { fields: readonly SnapField[] }) {
  const t = useTranslations("components.finance.deleteLog");
  const label = (k: string) => (t.has(`field.${k}`) ? t(`field.${k}`) : k);
  if (fields.length === 0) return <p className="text-[13px] text-slate-500">—</p>;
  return (
    <dl className="grid grid-cols-[minmax(0,38%)_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px] sm:grid-cols-[180px_minmax(0,1fr)]">
      {fields.map((f, i) => (
        <div key={`${f.k}-${i}`} className="contents">
          <dt className="break-words text-slate-500">{label(f.k)}</dt>
          <dd className="min-w-0 whitespace-pre-wrap break-words text-slate-900">
            {isUrl(f.v) ? (
              <a href={f.v} target="_blank" rel="noopener noreferrer" className="break-all text-os-accent hover:underline" title={t("moLink")}>
                {f.v}
              </a>
            ) : (
              f.v
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Pager({ page, pageCount, filters }: { page: number; pageCount: number; filters: FinDeleteLogFilters }) {
  const t = useTranslations("components.finance.deleteLog");
  const link = (p: number) => finDeleteLogHref(filters, { page: p });
  const cls = cn(BTN_GHOST, "h-8 px-3 text-[12px]");
  return (
    <nav aria-label={t("phanTrang")} className="flex items-center justify-between gap-2">
      {page > 1 ? (
        <Link href={link(page - 1)} scroll={false} className={cls}>
          <ChevronLeft size={13} aria-hidden /> {t("trangTruoc")}
        </Link>
      ) : (
        <span />
      )}
      <span className="text-[12px] text-slate-500">{t("trang", { page, pageCount })}</span>
      {page < pageCount ? (
        <Link href={link(page + 1)} scroll={false} className={cls}>
          {t("trangSau")} <ChevronRight size={13} aria-hidden />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

