"use client";

import { useId, useRef, useState } from "react";
import { ArrowUp, Paperclip, Plus, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { RichTextEditor } from "@/components/rich-text-editor";
import { FormField, OS_INPUT_CLASS, StatusChip } from "@/components/os/os-ui";
import { saveHubCompanyInfo, saveHubMarketUpdate, saveHubTemplate, saveHubTraining } from "@/actions/company-hub";
import { actionErrorMessage } from "@/lib/action-error";
import { isRichHtml } from "@/lib/feedback-description";
import {
  HUB_DEPARTMENTS,
  HUB_FILE_EXTENSIONS,
  HUB_FILES_MAX,
  HUB_GROUPS,
  HUB_LINKS_MAX,
  INFO_KINDS,
  MARKET_CATEGORIES,
  TEMPLATE_KINDS,
  TEMPLATE_STATUSES,
  TRAINING_KINDS,
  checkHubFile,
  isHttpUrl,
  type HubTab,
} from "@/lib/company-hub/hub-model";
import { markdownToHtml } from "@/lib/company-hub/hub-markdown";
import type { HubBody, HubFormOptions, InfoRow, MarketRow, TemplateRow, TrainingRow } from "@/lib/company-hub/hub-store";
import { formatFileSize } from "@/lib/rich-media";
import { DEFAULT_SHARING_LEVEL, type SharingLevelCode } from "@/lib/sharing-level";
import { uploadEntityFileWithProgress } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import {
  BTN_GHOST,
  HubModal,
  LinkKindIcon,
  ModalFooter,
  Note,
  SelectField,
  SharingField,
  TextAreaField,
  TextField,
  savedMessage,
  useHubAction,
  useHubT,
} from "@/components/company-hub/hub-ui";

// Form Thêm / Sửa của 4 tab Company Hub (OGS-34, OGS-99). Chỉ người có companyHub.manage mở được (action kiểm lại). Mỗi form có phần
// chung: nội dung (trình soạn thảo có định dạng), nhiều link nguồn (http/https, link đầu = "Mở nguồn"), file đính kèm (tải lên R2 ngay
// khi chọn, lưu form mới gắn vào dòng). Lỗi nhập → câu của máy chủ (đã dịch).

interface BaseProps<T> {
  open: boolean;
  onClose: () => void;
  /** null = thêm mới. */
  row: T | null;
  options: HubFormOptions;
  canViewCore: boolean;
}

const userOptions = (options: HubFormOptions, current: { id: string; name: string } | null) => {
  const list = options.users.map((u) => ({ value: u.id, label: u.name }));
  if (current && !list.some((o) => o.value === current.id)) list.unshift({ value: current.id, label: current.name });
  return list;
};

// ---------- Bộ phận + Nhóm (OGS-207, chung 4 tab) ----------

/** Bộ phận (mặc định Tất cả bộ phận) + Nhóm (bắt buộc; tài liệu cũ chưa có nhóm → ô trống, phải chọn khi lưu). */
function useClassify(row: { department: string; groupKey: string | null } | null) {
  const [department, setDepartment] = useState(row?.department ?? "all");
  const [groupKey, setGroupKey] = useState(row?.groupKey ?? "");
  return { department, setDepartment, groupKey, setGroupKey, payload: () => ({ department, groupKey }) };
}

type ClassifyState = ReturnType<typeof useClassify>;

function ClassifyFields({ tab, state }: { tab: HubTab; state: ClassifyState }) {
  const { t } = useHubT();
  return (
    <>
      <SelectField
        label={t("fields.department")}
        value={state.department}
        onChange={state.setDepartment}
        options={HUB_DEPARTMENTS.map((d) => ({ value: d, label: t(`department.${d}`) }))}
        required
      />
      <SelectField
        label={t("fields.group")}
        value={state.groupKey}
        onChange={state.setGroupKey}
        options={HUB_GROUPS[tab].map((g) => ({ value: g, label: t(`hubGroup.${g}`) }))}
        required
      />
    </>
  );
}

// ---------- Phần chung: nội dung + link + file ----------

interface LinkDraft {
  key: string;
  url: string;
  label: string;
}

type FileDraft =
  | { kind: "saved"; id: string; fileName: string; fileSize: number }
  | { kind: "new"; key: string; fileName: string; fileSize: number };

interface Uploading {
  key: string;
  name: string;
  progress: number;
}

const FILE_ACCEPT = HUB_FILE_EXTENSIONS.map((e) => `.${e}`).join(",");

let draftSeq = 0;
const draftKey = () => `l${++draftSeq}`;

/** Nội dung đã lưu → HTML cho trình soạn thảo: bài cũ markdown chuyển sang HTML (lưu lại thì theo định dạng mới). */
function editorHtml(content: string | null | undefined): string {
  if (!content) return "";
  return isRichHtml(content) ? content : markdownToHtml(content);
}

function useHubBody(row: HubBody | null) {
  const [content, setContent] = useState(() => editorHtml(row?.content));
  const [links, setLinks] = useState<LinkDraft[]>(() => row?.links.map((l) => ({ key: draftKey(), url: l.url, label: l.label ?? "" })) ?? []);
  const [files, setFiles] = useState<FileDraft[]>(() => row?.files.map((f) => ({ kind: "saved" as const, id: f.id, fileName: f.fileName, fileSize: f.fileSize })) ?? []);
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const payload = () => ({
    content,
    links: links.filter((l) => l.url.trim() || l.label.trim()).map((l) => ({ url: l.url.trim(), label: l.label.trim() || null })),
    fileIds: files.flatMap((f) => (f.kind === "saved" ? [f.id] : [])),
    newFileKeys: files.flatMap((f) => (f.kind === "new" ? [f.key] : [])),
  });
  return { content, setContent, links, setLinks, files, setFiles, uploading, setUploading, payload, busy: uploading.length > 0 };
}

type BodyState = ReturnType<typeof useHubBody>;

function ContentField({ body }: { body: BodyState }) {
  const { t } = useHubT();
  return (
    <div className="min-w-0 sm:col-span-2">
      <p className="mb-1 text-[11px] font-medium text-slate-500">{t("common.content")}</p>
      <RichTextEditor value={body.content} onChange={body.setContent} placeholder={t("common.contentPlaceholder")} />
    </div>
  );
}

function LinksField({ body }: { body: BodyState }) {
  const { t } = useHubT();
  const { links, setLinks } = body;
  const update = (key: string, patch: Partial<LinkDraft>) => setLinks((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLinks((prev) => prev.filter((l) => l.key !== key));
  const toTop = (key: string) => setLinks((prev) => [...prev.filter((l) => l.key === key), ...prev.filter((l) => l.key !== key)]);
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="mb-1 text-[11px] font-medium text-slate-500">{t("common.links")}</legend>
      <ul className="space-y-2">
        {links.map((l, i) => {
          const invalid = !!l.url.trim() && !isHttpUrl(l.url.trim());
          return (
            <li key={l.key} className="rounded-md border border-os-line p-2">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <span className="hidden shrink-0 text-slate-500 sm:inline-flex">
                  <LinkKindIcon url={l.url} size={14} />
                </span>
                <input
                  type="url"
                  value={l.url}
                  onChange={(e) => update(l.key, { url: e.target.value })}
                  placeholder={t("common.linkUrl")}
                  aria-label={t("common.linkUrl")}
                  aria-invalid={invalid}
                  className={cn(OS_INPUT_CLASS, "min-w-0 flex-[2] text-[16px] md:text-[12px]", invalid && "border-red-400")}
                />
                <input
                  type="text"
                  value={l.label}
                  maxLength={200}
                  onChange={(e) => update(l.key, { label: e.target.value })}
                  placeholder={t("common.linkLabel")}
                  aria-label={t("common.linkLabel")}
                  className={cn(OS_INPUT_CLASS, "min-w-0 flex-1 text-[16px] md:text-[12px]")}
                />
                <div className="flex shrink-0 items-center gap-1.5">
                  {i === 0 ? (
                    <StatusChip label={t("common.primaryLink")} tone="green" />
                  ) : (
                    <button type="button" onClick={() => toTop(l.key)} className={BTN_GHOST} title={t("common.moveUp")} aria-label={t("common.moveUp")}>
                      <ArrowUp size={12} aria-hidden />
                    </button>
                  )}
                  <button type="button" onClick={() => remove(l.key)} className={BTN_GHOST} title={t("common.removeLink")} aria-label={t("common.removeLink")}>
                    <X size={12} aria-hidden />
                  </button>
                </div>
              </div>
              {invalid && <p className="mt-1 text-[11px] text-red-600">{t("errors.linkInvalid")}</p>}
            </li>
          );
        })}
      </ul>
      {links.length < HUB_LINKS_MAX && (
        <button type="button" onClick={() => setLinks((prev) => [...prev, { key: draftKey(), url: "", label: "" }])} className={cn(BTN_GHOST, "mt-2")}>
          <Plus size={12} aria-hidden /> {t("common.addLink")}
        </button>
      )}
    </fieldset>
  );
}

function FilesField({ body }: { body: BodyState }) {
  const { t } = useHubT();
  const inputRef = useRef<HTMLInputElement>(null);
  const { files, setFiles, uploading, setUploading } = body;
  const pick = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    let count = files.length + uploading.length;
    const accepted: File[] = [];
    for (const file of picked) {
      const problem = checkHubFile(file);
      if (problem) toast.error(t(`errors.${problem}`, { name: file.name }));
      else if (count >= HUB_FILES_MAX) {
        toast.error(t("errors.tooManyFiles"));
        break;
      } else {
        accepted.push(file);
        count++;
      }
    }
    // Tải lần lượt từng file (route giới hạn tần suất theo người dùng).
    for (const file of accepted) {
      const key = draftKey();
      setUploading((prev) => [...prev, { key, name: file.name, progress: 0 }]);
      try {
        const res = await uploadEntityFileWithProgress("companyHub", "draft", file, (progress) =>
          setUploading((prev) => prev.map((u) => (u.key === key ? { ...u, progress } : u))),
        );
        setFiles((prev) => [...prev, { kind: "new", key: res.key, fileName: res.fileName, fileSize: res.fileSize }]);
      } catch (err) {
        toast.error(actionErrorMessage(err, t("common.uploadFailed")));
      } finally {
        setUploading((prev) => prev.filter((u) => u.key !== key));
      }
    }
  };
  const fileKey = (f: FileDraft) => (f.kind === "saved" ? f.id : f.key);
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="mb-1 text-[11px] font-medium text-slate-500">{t("common.files")}</legend>
      {(files.length > 0 || uploading.length > 0) && (
        <ul className="mb-2 space-y-1.5">
          {files.map((f) => (
            <li key={fileKey(f)} className="flex items-center gap-2 rounded-md border border-os-line px-2 py-1.5 text-[12px]">
              <Paperclip size={12} aria-hidden className="shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate text-slate-800">{f.fileName}</span>
              <span className="shrink-0 text-slate-500">{formatFileSize(f.fileSize)}</span>
              {f.kind === "new" && <StatusChip label={t("common.fileNotSaved")} tone="yellow" />}
              <button
                type="button"
                onClick={() => setFiles((prev) => prev.filter((x) => fileKey(x) !== fileKey(f)))}
                className={BTN_GHOST}
                title={t("common.removeFile")}
                aria-label={t("common.removeFile")}
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
          {uploading.map((u) => (
            <li key={u.key} role="status" className="flex items-center gap-2 rounded-md border border-dashed border-os-line px-2 py-1.5 text-[12px] text-slate-600">
              <Upload size={12} aria-hidden className="shrink-0 animate-pulse text-slate-400 motion-reduce:animate-none" />
              <span className="min-w-0 flex-1 truncate">{t("common.uploading", { name: u.name })}</span>
              <span className="shrink-0 tabular-nums">{Math.round(u.progress * 100)}%</span>
            </li>
          ))}
        </ul>
      )}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={FILE_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          void pick(e.target.files);
          e.target.value = "";
        }}
      />
      <button type="button" onClick={() => inputRef.current?.click()} disabled={files.length + uploading.length >= HUB_FILES_MAX} className={BTN_GHOST}>
        <Upload size={12} aria-hidden /> {t("common.uploadFile")}
      </button>
      <p className="mt-1 text-[11px] text-slate-500">{t("common.fileHint")}</p>
    </fieldset>
  );
}

/** Nội dung + link + file, kèm câu nhắc "ít nhất 1 trong 3". */
function BodyFields({ body }: { body: BodyState }) {
  const { t } = useHubT();
  return (
    <>
      <ContentField body={body} />
      <LinksField body={body} />
      <FilesField body={body} />
      <p className="text-[11px] text-slate-500 sm:col-span-2">{t("common.bodyHint")}</p>
    </>
  );
}

// ---------- Company Info ----------

export function CompanyInfoForm({ open, onClose, row, options, canViewCore }: BaseProps<InfoRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const body = useHubBody(row);
  const [kind, setKind] = useState(row?.kind ?? "PROFILE");
  const classify = useClassify(row);
  const [name, setName] = useState(row?.name ?? "");
  const [ownerId, setOwnerId] = useState(row?.owner?.id ?? "");
  const [versionLabel, setVersionLabel] = useState(row?.versionLabel ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubCompanyInfo({ id: row?.id, kind, name, ownerId, versionLabel, sharingLevel, ...classify.payload(), ...body.payload() }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal
      open={open}
      title={t(row ? "info.editTitle" : "info.addTitle")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} uploading={body.busy} onClose={onClose} onSave={save} />}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label={t("info.kind")} value={kind} onChange={setKind} options={INFO_KINDS.map((k) => ({ value: k, label: t(`infoKind.${k}`) }))} required />
        <TextField label={t("info.name")} value={name} onChange={setName} required />
        <SelectField label={t("common.owner")} value={ownerId} onChange={setOwnerId} options={userOptions(options, row?.owner ?? null)} required />
        <TextField label={t("info.versionLabel")} value={versionLabel} onChange={setVersionLabel} />
        <ClassifyFields tab="info" state={classify} />
        <BodyFields body={body} />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Note>{t("info.note")}</Note>
        </div>
      </div>
    </HubModal>
  );
}

// ---------- Templates & SOP ----------

export function TemplateForm({ open, onClose, row, options, canViewCore }: BaseProps<TemplateRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const listId = useId();
  const body = useHubBody(row);
  const [name, setName] = useState(row?.name ?? "");
  const [kind, setKind] = useState(row?.kind ?? "QUOTE");
  const classify = useClassify(row);
  const [serviceGroup, setServiceGroup] = useState(row?.serviceGroup ?? "");
  const [ownerId, setOwnerId] = useState(row?.owner?.id ?? "");
  const [lastReviewedAt, setLastReviewedAt] = useState(row?.lastReviewedAt ?? "");
  const [status, setStatus] = useState(row?.status ?? "DRAFT");
  const [versionLabel, setVersionLabel] = useState(row?.versionLabel ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubTemplate({ id: row?.id, name, kind, serviceGroup, ownerId, lastReviewedAt, status, versionLabel, sharingLevel, ...classify.payload(), ...body.payload() }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal
      open={open}
      title={t(row ? "templates.editTitle" : "templates.addTitle")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} uploading={body.busy} onClose={onClose} onSave={save} />}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("templates.name")} value={name} onChange={setName} className="sm:col-span-2" required />
        <SelectField label={t("templates.kind")} value={kind} onChange={setKind} options={TEMPLATE_KINDS.map((k) => ({ value: k, label: t(`templateKind.${k}`) }))} required />
        <TextField label={t("templates.serviceGroup")} value={serviceGroup} onChange={setServiceGroup} list={listId} required />
        <datalist id={listId}>
          {options.serviceGroups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
        <SelectField label={t("common.owner")} value={ownerId} onChange={setOwnerId} options={userOptions(options, row?.owner ?? null)} required />
        <SelectField label={t("templates.status")} value={status} onChange={setStatus} options={TEMPLATE_STATUSES.map((s) => ({ value: s, label: t(`templateStatus.${s}`) }))} required />
        <TextField label={t("templates.lastReviewedAt")} value={lastReviewedAt} onChange={setLastReviewedAt} type="date" />
        <TextField label={t("templates.versionLabel")} value={versionLabel} onChange={setVersionLabel} />
        <ClassifyFields tab="templates" state={classify} />
        <BodyFields body={body} />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="space-y-2 sm:col-span-2">
          <Note>{t("templates.driveNote")}</Note>
          <p className="text-[11px] text-slate-500">{t("templates.versionNote")}</p>
        </div>
      </div>
    </HubModal>
  );
}

// ---------- Training & Reference ----------

export function TrainingForm({ open, onClose, row, options, canViewCore }: BaseProps<TrainingRow>) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const orderId = useId();
  const body = useHubBody(row);
  const [topic, setTopic] = useState(row?.topic ?? "");
  const [kind, setKind] = useState(row?.kind ?? "DOC");
  const classify = useClassify(row);
  const [roleIds, setRoleIds] = useState<string[]>(row?.roles.map((r) => r.id) ?? []);
  const [inOnboarding, setInOnboarding] = useState(row?.inOnboarding ?? false);
  const [order, setOrder] = useState(row?.onboardingOrder?.toString() ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const toggleRole = (id: string) => setRoleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const save = async () => {
    const onboardingOrder = order.trim() === "" ? null : Number(order);
    const res = await run(
      () => saveHubTraining({ id: row?.id, topic, kind, roleIds, inOnboarding, onboardingOrder, sharingLevel, ...classify.payload(), ...body.payload() }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  const roles = [...options.roles];
  for (const r of row?.roles ?? []) if (!roles.some((x) => x.id === r.id)) roles.push(r);
  return (
    <HubModal
      open={open}
      title={t(row ? "training.editTitle" : "training.addTitle")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} uploading={body.busy} onClose={onClose} onSave={save} />}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("training.topic")} value={topic} onChange={setTopic} className="sm:col-span-2" required />
        <SelectField label={t("training.kind")} value={kind} onChange={setKind} options={TRAINING_KINDS.map((k) => ({ value: k, label: t(`trainingKind.${k}`) }))} required />
        <ClassifyFields tab="training" state={classify} />
        <fieldset className="min-w-0 sm:col-span-2">
          <legend className="mb-1 text-[11px] font-medium text-slate-500">{t("training.roles")}</legend>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((r) => {
              const on = roleIds.includes(r.id);
              return (
                <label
                  key={r.id}
                  className={cn(
                    "inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[12px]",
                    on ? "border-os-accent bg-os-accent-soft text-os-accent-ink" : "border-os-line bg-white text-slate-600",
                  )}
                >
                  <input type="checkbox" checked={on} onChange={() => toggleRole(r.id)} className="size-3.5 accent-os-primary" />
                  {r.name}
                </label>
              );
            })}
          </div>
          {roleIds.length === 0 && <p className="mt-1 text-[11px] text-slate-500">{t("training.rolesNone")}</p>}
        </fieldset>
        <BodyFields body={body} />
        <label className="flex min-h-8 items-center gap-2 text-[12px] text-slate-700">
          <input type="checkbox" checked={inOnboarding} onChange={(e) => setInOnboarding(e.target.checked)} className="size-4 accent-os-primary" />
          {t("training.inOnboarding")}
        </label>
        {inOnboarding && (
          <FormField label={t("training.onboardingOrder")} htmlFor={orderId}>
            <input id={orderId} type="number" min={0} max={9999} value={order} onChange={(e) => setOrder(e.target.value)} className={cn(OS_INPUT_CLASS, "text-[16px] md:text-[12px]")} />
          </FormField>
        )}
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
      </div>
    </HubModal>
  );
}

// ---------- Market Update ----------

export function MarketUpdateForm({ open, onClose, row, canViewCore }: Omit<BaseProps<MarketRow>, "options">) {
  const { t } = useHubT();
  const { run, busy } = useHubAction();
  const body = useHubBody(row);
  const [issueDate, setIssueDate] = useState(row?.issueDate ?? "");
  const [topic, setTopic] = useState(row?.topic ?? "");
  const [category, setCategory] = useState(row?.category ?? "");
  const classify = useClassify(row);
  /** Chưa chọn Nhóm → gợi ý theo Chuyên mục (Shopee / TikTok / Chỉ số / AI → cùng tên, còn lại Others); người nhập đổi được. */
  const pickCategory = (c: string) => {
    setCategory(c);
    if (!classify.groupKey) classify.setGroupKey(({ SHOPEE: "shopee", TIKTOK: "tiktok", METRIC: "metric", AI: "ai" } as Record<string, string>)[c] ?? "others");
  };
  const [source, setSource] = useState(row?.source ?? "");
  const [effectiveDate, setEffectiveDate] = useState(row?.effectiveDate ?? "");
  const [impact, setImpact] = useState(row?.impact ?? "");
  const [followUp, setFollowUp] = useState(row?.followUp ?? "");
  const [sharingLevel, setSharingLevel] = useState<SharingLevelCode>(row?.sharingLevel ?? DEFAULT_SHARING_LEVEL);
  const save = async () => {
    const res = await run(
      () => saveHubMarketUpdate({ id: row?.id, issueDate, topic, category, source, effectiveDate, impact, followUp, sharingLevel, ...classify.payload(), ...body.payload() }),
      (r) => savedMessage(t, r),
    );
    if (res) onClose();
  };
  return (
    <HubModal
      open={open}
      title={t(row ? "market.editTitle" : "market.addTitle")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} uploading={body.busy} onClose={onClose} onSave={save} />}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField label={t("market.topic")} value={topic} onChange={setTopic} className="sm:col-span-2" required />
        <TextField label={t("market.issueDate")} value={issueDate} onChange={setIssueDate} type="date" required />
        <SelectField label={t("market.category")} value={category} onChange={pickCategory} options={MARKET_CATEGORIES.map((c) => ({ value: c, label: t(`marketCategory.${c}`) }))} required />
        <TextField label={t("market.source")} value={source} onChange={setSource} />
        <TextField label={t("market.effectiveDate")} value={effectiveDate} onChange={setEffectiveDate} type="date" />
        <ClassifyFields tab="market" state={classify} />
        <TextAreaField label={t("market.impact")} value={impact} onChange={setImpact} className="sm:col-span-2" />
        <TextAreaField label={t("market.followUp")} value={followUp} onChange={setFollowUp} className="sm:col-span-2" />
        <BodyFields body={body} />
        <SharingField value={sharingLevel} onChange={setSharingLevel} canViewCore={canViewCore} className="sm:col-span-2" />
        <div className="sm:col-span-2">
          <Note>{t("market.pendingNote")}</Note>
        </div>
      </div>
    </HubModal>
  );
}
