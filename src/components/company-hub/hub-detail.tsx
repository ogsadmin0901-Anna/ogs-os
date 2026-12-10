"use client";

import Link from "next/link";
import { SectionCard, StatusChip } from "@/components/os/os-ui";
import { googleCopyUrl } from "@/lib/company-hub/hub-model";
import { parseMarkdown, type MdInline } from "@/lib/company-hub/hub-markdown";
import type { TemplateRow, TrainingRow, VersionRow } from "@/lib/company-hub/hub-store";
import { ExternalButton, HubList, LinkWarning, SharingChip, TemplateOpenButton, useHubT, type HubColumn } from "@/components/company-hub/hub-ui";

// Trang chi tiết của Company Hub (OGS-34): danh sách phiên bản của mẫu, bài đào tạo đọc ngay trong OS. Máy chủ đã kiểm quyền +
// mức chia sẻ (không thấy → 404) trước khi gửi dữ liệu xuống đây.

function BackLink() {
  const { t } = useHubT();
  return (
    <Link href="/company-hub?tab=templates" className="mb-3 inline-flex text-[12px] font-medium text-[#377301] hover:underline">
      {t("common.back")}
    </Link>
  );
}

function Facts({ items }: { items: { label: string; value: React.ReactNode }[] }) {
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

export function TemplateDetail({ template, versions }: { template: TemplateRow; versions: VersionRow[] }) {
  const { t, date, dateTime } = useHubT();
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
      <BackLink />
      <SectionCard
        title={template.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={template.sharingLevel} />
            <StatusChip label={t(`templateStatus.${template.status}`)} tone={template.status === "ACTIVE" ? "green" : template.status === "RETIRED" ? "red" : "gray"} />
            <LinkWarning url={template.url} />
          </span>
        }
        action={<TemplateOpenButton url={template.url} />}
      >
        <Facts
          items={[
            { label: t("templates.kind"), value: t(`templateKind.${template.kind}`) },
            { label: t("templates.serviceGroup"), value: template.serviceGroup },
            { label: t("common.owner"), value: template.owner?.name ?? t("common.empty") },
            { label: t("templates.lastReviewedAt"), value: date(template.lastReviewedAt) },
            { label: t("common.version"), value: template.versionLabel ?? t("common.empty") },
            { label: t("common.updatedAt"), value: date(template.updatedAt) },
          ]}
        />
      </SectionCard>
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
    </div>
  );
}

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
              <a key={i} href={p.href} target="_blank" rel="noopener noreferrer" className="text-[#377301] underline underline-offset-2">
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

/** Nội dung ngắn (markdown tối giản) — dựng bằng React, không chèn HTML. */
export function HubMarkdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source);
  return (
    <div className="space-y-3 text-[14px] leading-relaxed text-slate-800">
      {blocks.map((b, i) => {
        if (b.type === "heading") {
          const cls = b.level === 1 ? "text-[18px] font-bold text-[#1A2B20]" : b.level === 2 ? "pt-1 text-[15px] font-bold text-[#1A2B20]" : "text-[14px] font-semibold";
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

export function TrainingDetail({ row }: { row: TrainingRow }) {
  const { t, date } = useHubT();
  return (
    <div className="min-w-0">
      <Link href="/company-hub?tab=training" className="mb-3 inline-flex text-[12px] font-medium text-[#377301] hover:underline">
        {t("common.back")}
      </Link>
      <SectionCard
        title={row.topic}
        subtitle={
          <span className="flex flex-wrap items-center gap-1.5">
            <SharingChip level={row.sharingLevel} />
            <StatusChip label={t(`trainingKind.${row.kind}`)} tone={row.kind === "TEST" ? "yellow" : "blue"} />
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
        action={row.url ? <ExternalButton url={row.url} label={t("common.openView")} /> : undefined}
      >
        {row.content ? <HubMarkdown source={row.content} /> : <p className="text-[13px] text-slate-500">{t("common.empty")}</p>}
      </SectionCard>
    </div>
  );
}
