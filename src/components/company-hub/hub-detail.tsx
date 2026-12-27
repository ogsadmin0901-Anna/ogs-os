"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Download, Eye, Paperclip, Pencil } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RichTextEditor } from "@/components/rich-text-editor";
import { MD_SCALE, mdHeadingClass } from "@/components/rich-text/md-scale";
import { SectionCard, StatusChip } from "@/components/os/os-ui";
import { approveHubMarketUpdate, deleteHubCompanyInfo, deleteHubMarketUpdate, deleteHubTemplate, deleteHubTraining } from "@/actions/company-hub";
import { actionErrorMessage } from "@/lib/action-error";
import { isRichHtml } from "@/lib/feedback-description";
import { googleCopyUrl, hubLinkKind, hubLinkText, hubTabHref, isHubFileViewable, primaryLinkUrl, type HubTab } from "@/lib/company-hub/hub-model";
import { parseMarkdown, type MdInline } from "@/lib/company-hub/hub-markdown";
import type { HubBody, HubFileRow, HubFormOptions, HubLinkRow, InfoRow, MarketRow, TemplateRow, TrainingRow, VersionRow } from "@/lib/company-hub/hub-store";
import { formatFileSize } from "@/lib/rich-media";
import { CompanyInfoForm, MarketUpdateForm, TemplateForm, TrainingForm } from "@/components/company-hub/hub-forms";
import {
  BTN_GHOST,
  ExternalButton,
  HubList,
  HubRowMenu,
  LinkKindIcon,
  LinkWarning,
  OpenSourceButton,
  SharingChip,
  TemplateCopyButton,
  useHubAction,
  useHubT,
  type HubColumn,
} from "@/components/company-hub/hub-ui";

// Trang chi tiết của 4 tab Company Hub (OGS-34, OGS-99): tiêu đề, ô riêng của tab, nội dung (đọc ngay trong OS), link nguồn (icon theo
// loại), file đính kèm (xem / tải qua /api/company-hub/files/<id>); Templates thêm danh sách phiên bản. Máy chủ đã kiểm quyền + mức chia
// sẻ (không thấy → 404) trước khi gửi dữ liệu xuống đây. Nút Sửa / Duyệt chỉ khi có quyền quản lý; Xoá (menu "⋯", OGS-252) chỉ khi có
// quyền Xoá — CEO và People (action kiểm lại).

/** Quyền + lựa chọn form cho nút Sửa / Xoá trên trang chi tiết. */
export interface DetailManage {
  canManage: boolean;
  /** companyHub.delete (OGS-252): chỉ CEO (cũ, V6.3) và People. */
  canDelete: boolean;
  canViewCore: boolean;
  /** Lựa chọn của form — chỉ có khi canManage (Market Update không cần). */
  options: HubFormOptions | null;
}

/** Bộ phận + Nhóm (OGS-207); tài liệu cũ chưa gắn nhóm → "—". */
function classifyFacts(t: (key: string) => string, row: { department: string; groupKey: string | null }) {
  return [
    { label: t("fields.department"), value: t(`department.${row.department}`) },
    { label: t("fields.group"), value: row.groupKey ? t(`hubGroup.${row.groupKey}`) : t("common.empty") },
  ];
}

function Facts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-2 lg:grid-cols-3">
      {items.map((it) => (
        <div key={it.label} className="flex min-w-0 gap-2">
          <dt className="w-32 shrink-0 text-slate-500">{it.label}</dt>
          <dd className="min-w-0 break-words text-slate-800">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function EditButton({ onClick }: { onClick: () => void }) {
  const { t } = useHubT();
  return (
    <button type="button" onClick={onClick} className={BTN_GHOST}>
      <Pencil size={12} aria-hidden /> {t("common.edit")}
    </button>
  );
}

function HeaderActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-1.5">{children}</div>;
}

const DELETE_ACTION: Record<HubTab, (id: string) => Promise<void>> = {
  info: deleteHubCompanyInfo,
  templates: deleteHubTemplate,
  training: deleteHubTraining,
  market: deleteHubMarketUpdate,
};

/**
 * Menu "⋯" của trang chi tiết (OGS-252): chỉ có Xoá (đỏ, hỏi xác nhận) — không có quyền Xoá thì không hiện gì. Xoá xong về danh sách
 * của tab (trang chi tiết không còn).
 */
function DetailDeleteMenu({ tab, id, name, canDelete }: { tab: HubTab; id: string; name: string; canDelete: boolean }) {
  const { t } = useHubT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!canDelete) return null;
  return (
    <>
      <HubRowMenu name={name} onDelete={() => setOpen(true)} />
      <ConfirmDialog
        open={open}
        title={t("common.deleteTitle", { name })}
        description={t("common.deleteBody")}
        confirmLabel={t("common.delete")}
        cancelLabel={t("common.cancel")}
        busyLabel={t("common.deleting")}
        variant="danger"
        busy={busy}
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await DELETE_ACTION[tab](id);
            toast.success(t("common.deleted"));
            setOpen(false);
            router.replace(hubTabHref(tab));
          } catch (err) {
            toast.error(actionErrorMessage(err, t("common.saveFailed")));
          } finally {
            setBusy(false);
          }
        }}
      />
    </>
  );
}

// ---------- Nội dung / link / file ----------

function Inline({ parts }: { parts: MdInline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        switch (p.type) {
          case "strong":
            return <strong key={i}>{p.text}</strong>;
          case "em":
            return <em key={i}>{p.text}</em>;
          case "code":
            return (
              <code key={i} className="rounded bg-slate-100 px-1 py-0.5 text-[12px]">
                {p.text}
              </code>
            );
          case "link":
            return (
              <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="text-os-accent underline underline-offset-2">
                {p.text}
              </a>
            );
          default:
            return <span key={i}>{p.text}</span>;
        }
      })}
    </>
  );
}

/** Nội dung markdown cũ (bài Training cũ, bài mẫu) — dựng bằng React, không chèn HTML. */
export function HubMarkdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className={`min-w-0 space-y-3 break-words ${MD_SCALE.body} text-slate-800`}>
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          // OGS-279: cỡ tiêu đề theo thang chung (md-scale.ts).
          const cls = `${b.level === 2 ? "pt-1 " : ""}${mdHeadingClass(b.level)} text-os-ink`;
          const Tag = b.level === 1 ? "h2" : b.level === 2 ? "h3" : "h4";
          return (
            <Tag key={i} className={cls}>
              <Inline parts={b.inline} />
            </Tag>
          );
        }
        if (b.type === "list") {
          const Tag = b.ordered ? "ol" : "ul";
          return (
            <Tag key={i} className={b.ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
              {b.items.map((item, j) => (
                <li key={j}>
                  <Inline parts={item} />
                </li>
              ))}
            </Tag>
          );
        }
        return (
          <p key={i}>
            <Inline parts={b.inline} />
          </p>
        );
      })}
    </div>
  );
}

/** Nội dung: HTML của trình soạn thảo (RichTextEditor chỉ đọc = bộ lọc thẻ / ảnh như mô tả task); chữ cũ markdown → HubMarkdown. */
function HubContent({ content }: { content: string | null }) {
  const { t } = useHubT();
  if (!content?.trim()) return <p className="py-2 text-[13px] text-slate-500">{t("common.contentEmpty")}</p>;
  return isRichHtml(content) ? <RichTextEditor value={content} readOnly /> : <HubMarkdown source={content} />;
}

function HubLinks({ links }: { links: HubLinkRow[] }) {
  const { t } = useHubT();
  if (links.length === 0) return <p className="py-2 text-[13px] text-slate-500">{t("common.linksEmpty")}</p>;
  return (
    <ul className="divide-y divide-os-line">
      {links.map((l, i) => (
        <li key={l.id} className="flex flex-wrap items-center gap-2 py-2 text-[13px]">
          <span className="text-slate-500" title={t(`linkKind.${hubLinkKind(l.url)}`)}>
            <LinkKindIcon url={l.url} size={16} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-slate-800">{hubLinkText(l)}</span>
            <span className="block truncate text-[11px] text-slate-500">{l.url}</span>
          </span>
          {i === 0 && <StatusChip label={t("common.primaryLink")} tone="green" />}
          <LinkWarning url={l.url} />
          <ExternalButton url={l.url} label={t("common.openSource")} />
        </li>
      ))}
    </ul>
  );
}

const fileHref = (id: string, download: boolean) => `/api/company-hub/files/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;

function HubFiles({ files }: { files: HubFileRow[] }) {
  const { t, date } = useHubT();
  if (files.length === 0) return <p className="py-2 text-[13px] text-slate-500">{t("common.filesEmpty")}</p>;
  return (
    <ul className="divide-y divide-os-line">
      {files.map((f) => (
        <li key={f.id} className="flex flex-wrap items-center gap-2 py-2 text-[13px]">
          <Paperclip size={14} aria-hidden className="text-slate-400" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-slate-800">{f.fileName}</span>
            <span className="block text-[11px] text-slate-500">
              {t("common.fileMeta", { size: formatFileSize(f.fileSize), by: f.uploadedBy ?? t("common.empty"), date: date(f.createdAt) })}
            </span>
          </span>
          {isHubFileViewable(f.mimeType) && (
            <a href={fileHref(f.id, false)} target="_blank" rel="noopener noreferrer" className={BTN_GHOST}>
              <Eye size={12} aria-hidden /> {t("common.viewFile")}
            </a>
          )}
          <a href={fileHref(f.id, true)} className={BTN_GHOST}>
            <Download size={12} aria-hidden /> {t("common.downloadFile")}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** 3 khối chung của mọi tab: nội dung, link nguồn, file đính kèm. */
function BodySections({ body }: { body: HubBody }) {
  const { t } = useHubT();
  return (
    <>
      <SectionCard title={t("common.content")}>
        <HubContent content={body.content} />
      </SectionCard>
      <SectionCard title={t("common.links")} subtitle={body.links.length ? String(body.links.length) : undefined}>
        <HubLinks links={body.links} />
      </SectionCard>
      <SectionCard title={t("common.files")} subtitle={body.files.length ? String(body.files.length) : undefined}>
        <HubFiles files={body.files} />
      </SectionCard>
    </>
  );
}

// ---------- Company Info ----------

export function InfoDetail({ row, manage }: { row: InfoRow; manage: DetailManage }) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState(false);
  return (
    <div className="min-w-0">
      <SectionCard
        title={row.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={row.sharingLevel} />
            <StatusChip label={t(`infoKind.${row.kind}`)} tone="gray" />
          </span>
        }
        action={
          <HeaderActions>
            <OpenSourceButton links={row.links} primary />
            {manage.canManage && manage.options && <EditButton onClick={() => setEditing(true)} />}
            <DetailDeleteMenu tab="info" id={row.id} name={row.name} canDelete={manage.canDelete} />
          </HeaderActions>
        }
      >
        <Facts
          items={[
            { label: t("info.kind"), value: t(`infoKind.${row.kind}`) },
            { label: t("common.owner"), value: row.owner?.name ?? t("common.empty") },
            { label: t("common.version"), value: row.versionLabel ?? t("common.empty") },
            { label: t("common.updatedAt"), value: date(row.updatedAt) },
            ...classifyFacts(t, row),
          ]}
        />
      </SectionCard>
      <BodySections body={row} />
      {editing && manage.options && (
        <CompanyInfoForm open onClose={() => setEditing(false)} row={row} options={manage.options} canViewCore={manage.canViewCore} />
      )}
    </div>
  );
}

// ---------- Templates & SOP ----------

export function TemplateDetail({ template, versions, manage }: { template: TemplateRow; versions: VersionRow[]; manage: DetailManage }) {
  const { t, date, dateTime } = useHubT();
  const [editing, setEditing] = useState(false);
  const columns: HubColumn<VersionRow>[] = [
    {
      key: "label",
      header: t("common.version"),
      mobile: "title",
      cell: (v) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">{v.versionLabel ?? t("templates.noVersionLabel")}</span>
          {v.id === versions[0]?.id && <StatusChip label={t("templates.versionCurrent")} tone="green" />}
          <LinkWarning url={v.url} />
        </span>
      ),
    },
    { key: "by", header: t("templates.versionBy"), cell: (v) => v.createdBy ?? t("common.empty") },
    { key: "at", header: t("templates.versionAt"), cell: (v) => dateTime(v.createdAt), className: "whitespace-nowrap" },
    { key: "url", header: t("common.link"), mobile: "hide", cell: (v) => <span className="line-clamp-1 max-w-[320px] break-all text-slate-500">{v.url}</span> },
  ];
  return (
    <div className="min-w-0">
      <SectionCard
        title={template.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={template.sharingLevel} />
            <StatusChip label={t(`templateStatus.${template.status}`)} tone={template.status === "ACTIVE" ? "green" : template.status === "RETIRED" ? "red" : "gray"} />
          </span>
        }
        action={
          <HeaderActions>
            <TemplateCopyButton url={primaryLinkUrl(template.links)} />
            <OpenSourceButton links={template.links} primary />
            {manage.canManage && manage.options && <EditButton onClick={() => setEditing(true)} />}
            <DetailDeleteMenu tab="templates" id={template.id} name={template.name} canDelete={manage.canDelete} />
          </HeaderActions>
        }
      >
        <Facts
          items={[
            { label: t("templates.kind"), value: t(`templateKind.${template.kind}`) },
            { label: t("templates.serviceGroup"), value: template.serviceGroup },
            { label: t("common.owner"), value: template.owner?.name ?? t("common.empty") },
            { label: t("templates.lastReviewedAt"), value: date(template.lastReviewedAt) },
            { label: t("common.version"), value: template.versionLabel ?? t("common.empty") },
            { label: t("common.updatedAt"), value: date(template.updatedAt) },
            ...classifyFacts(t, template),
          ]}
        />
      </SectionCard>
      <BodySections body={template} />
      <SectionCard title={t("templates.versionsTitle")} subtitle={t("templates.versionNote")}>
        {versions.length === 0 ? (
          <p className="py-6 text-center text-[12px] text-slate-500">{t("templates.versionsEmpty")}</p>
        ) : (
          <HubList
            columns={columns}
            rows={versions}
            rowKey={(v) => v.id}
            actions={(v) =>
              googleCopyUrl(v.url) ? <ExternalButton url={googleCopyUrl(v.url)} label={t("common.makeCopy")} icon="copy" /> : <ExternalButton url={v.url} label={t("common.openView")} />
            }
          />
        )}
      </SectionCard>
      {editing && manage.options && (
        <TemplateForm open onClose={() => setEditing(false)} row={template} options={manage.options} canViewCore={manage.canViewCore} />
      )}
    </div>
  );
}

// ---------- Training & Reference ----------

export function TrainingDetail({ row, manage }: { row: TrainingRow; manage: DetailManage }) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState(false);
  return (
    <div className="min-w-0">
      <SectionCard
        title={row.topic}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={row.sharingLevel} />
            <StatusChip label={t(`trainingKind.${row.kind}`)} tone={row.kind === "TEST" ? "yellow" : "blue"} />
            {row.groupKey && <StatusChip label={t(`hubGroup.${row.groupKey}`)} tone="blue" />}
            <StatusChip label={`${t("fields.department")}: ${t(`department.${row.department}`)}`} tone="gray" />
            {row.roles.length === 0 ? (
              <StatusChip label={t("training.generalGroup")} tone="gray" />
            ) : (
              row.roles.map((r) => <StatusChip key={r.id} label={r.name} tone="gray" />)
            )}
            <span className="text-slate-500">
              · {t("common.updatedBy")}: {row.updatedBy ?? t("common.empty")} · {date(row.updatedAt)}
            </span>
          </span>
        }
        action={
          <HeaderActions>
            <OpenSourceButton links={row.links} primary />
            {manage.canManage && manage.options && <EditButton onClick={() => setEditing(true)} />}
            <DetailDeleteMenu tab="training" id={row.id} name={row.topic} canDelete={manage.canDelete} />
          </HeaderActions>
        }
      >
        <HubContent content={row.content} />
      </SectionCard>
      <SectionCard title={t("common.links")} subtitle={row.links.length ? String(row.links.length) : undefined}>
        <HubLinks links={row.links} />
      </SectionCard>
      <SectionCard title={t("common.files")} subtitle={row.files.length ? String(row.files.length) : undefined}>
        <HubFiles files={row.files} />
      </SectionCard>
      {editing && manage.options && <TrainingForm open onClose={() => setEditing(false)} row={row} options={manage.options} canViewCore={manage.canViewCore} />}
    </div>
  );
}

// ---------- Market Update ----------

export function ApproveButton({ id }: { id: string }) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => run(() => approveHubMarketUpdate(id), () => ({ text: t("market.approvedToast") }))}
      className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md bg-amber-500 px-2.5 text-[11px] font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
    >
      <Check size={12} aria-hidden /> {busy ? t("market.approving") : t("market.approve")}
    </button>
  );
}

export function MarketDetail({ row, manage }: { row: MarketRow; manage: DetailManage }) {
  const { t, date } = useHubT();
  const [editing, setEditing] = useState(false);
  const multiline = (v: string | null) => (v ? <span className="whitespace-pre-line">{v}</span> : t("common.empty"));
  return (
    <div className="min-w-0">
      <SectionCard
        title={row.topic}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={row.sharingLevel} />
            <StatusChip label={t(`marketStatus.${row.status}`)} tone={row.status === "APPROVED" ? "green" : "yellow"} />
            <StatusChip label={t(`marketCategory.${row.category}`)} tone="gray" />
          </span>
        }
        action={
          <HeaderActions>
            {manage.canManage && row.status === "PENDING" && <ApproveButton id={row.id} />}
            <OpenSourceButton links={row.links} primary />
            {manage.canManage && <EditButton onClick={() => setEditing(true)} />}
            <DetailDeleteMenu tab="market" id={row.id} name={row.topic} canDelete={manage.canDelete} />
          </HeaderActions>
        }
      >
        <Facts
          items={[
            { label: t("market.status"), value: t(`marketStatus.${row.status}`) },
            { label: t("market.issueDate"), value: date(row.issueDate) },
            { label: t("market.category"), value: t(`marketCategory.${row.category}`) },
            { label: t("market.source"), value: row.source ?? t("common.empty") },
            { label: t("market.effectiveDate"), value: date(row.effectiveDate) },
            { label: t("market.approvedByLabel"), value: row.approvedBy ? `${row.approvedBy} · ${date(row.approvedAt)}` : t("common.empty") },
            { label: t("market.impact"), value: multiline(row.impact) },
            { label: t("market.followUp"), value: multiline(row.followUp) },
            ...classifyFacts(t, row),
          ]}
        />
      </SectionCard>
      <BodySections body={row} />
      {editing && <MarketUpdateForm open onClose={() => setEditing(false)} row={row} canViewCore={manage.canViewCore} />}
    </div>
  );
}
