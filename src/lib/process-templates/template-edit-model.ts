// OGS-429 — màn sửa mẫu E-commerce ở /ceo/process-templates (THUẦN — dùng chung server / client / test template-edit-model.test.ts).
// Sửa 2 mẫu "E-commerce · Vận hành" và "E-commerce · Khởi động, ra mắt, bàn giao": tên, hạn, giờ hạn, nhóm, sàn, mô tả; thêm / bỏ / đổi
// thứ tự việc cha và mục con; tick bật tắt. Lưu = THÊM phiên bản mới (số lớn nhất + 1 — template-version-server.ts), không sửa bản cũ.
// stepKey của bước đã có giữ nguyên qua mọi phiên bản (khoá chống trùng "Nhãn|Sàn|Mẫu.<bước>|Kỳ" không đổi → kỳ đang chạy không sinh trùng);
// bước thêm mới nhận stepKey mới chưa từng dùng trong mẫu. Chu kỳ của việc cha đã có bị khoá (đổi chu kỳ = đổi kỳ); việc cha mới chọn được.
// Bản code (seed.ts) nạp khi mẫu đã có bản sửa trên màn hình → "chờ áp" — CEO bấm "Dùng bản mới từ phát hành" mới thành bản đang dùng.

import { DEFAULT_DUE_TIME } from "@/lib/recurrence/work-calendar-model";
import {
  ECOM_LAUNCH_TEMPLATE_NAME,
  ECOM_OPS_TEMPLATE_NAME,
  GROUP_EXECUTION,
  GROUP_PLAN,
  OPS_GROUPS,
  PIC_ROLE_BRAND_OWNER,
  STEP_CYCLES,
  STEP_PLATFORMS,
  type OpsActor,
} from "@/lib/ecom-ops/ecom-ops-model";

/** Mẫu sửa được trên màn hình — khoá trên URL (?mau=) → tên mẫu. Mẫu khác (UGC, Social, Cross-border, Vận hành tuần & sale) không sửa. */
export const EDITABLE_TEMPLATES = [
  { key: "ops", name: ECOM_OPS_TEMPLATE_NAME },
  { key: "launch", name: ECOM_LAUNCH_TEMPLATE_NAME },
] as const;
export type EditableTemplateKey = (typeof EDITABLE_TEMPLATES)[number]["key"];

export function editableTemplateByKey(key: unknown): (typeof EDITABLE_TEMPLATES)[number] {
  return EDITABLE_TEMPLATES.find((t) => t.key === key) ?? EDITABLE_TEMPLATES[0];
}

export function isEditableTemplateName(name: unknown): name is string {
  return EDITABLE_TEMPLATES.some((t) => t.name === name);
}

/** OGS-433: tên mẫu → khoá trên URL (?mau=); mẫu không sửa được trên màn hình → null (màn Áp mẫu không hiện nút "Sửa mẫu"). */
export function editableTemplateKeyOf(name: unknown): EditableTemplateKey | null {
  return EDITABLE_TEMPLATES.find((t) => t.name === name)?.key ?? null;
}

export const VERSION_SOURCE_CODE = "code";
export const VERSION_SOURCE_SCREEN = "screen";

export const DUE_CODES = ["D", "FRI", "M5", "M25", "D-n", "D+n"] as const;
/** Mã hạn có số ngày (D-n / D+n). */
export const DUE_CODES_WITH_OFFSET: readonly string[] = ["D-n", "D+n"];
export const PARENT_GROUP_NAMES: readonly string[] = [GROUP_PLAN, GROUP_EXECUTION];

export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 5000;
export const NOTE_MAX = 1000;
export const DUE_OFFSET_MAX = 365;
export const STEPS_MAX = 300;
export const STEP_KEY_MAX = 60;
/** Bước thêm mới trên màn hình gửi stepKey tạm "new:<…>" — máy chủ đổi sang stepKey thật chưa từng dùng trong mẫu. */
export const NEW_STEP_PREFIX = "new:";

export const TEMPLATE_EDIT_MSG = {
  denied: "Chỉ CEO hoặc Quản trị viên sửa được mẫu quy trình",
  templateNotEditable: "Mẫu này không sửa được trên màn hình",
  templateMissing: "Chưa nạp mẫu này — tải lại sau ít phút",
  baseMissing: "Phiên bản đang sửa không còn — tải lại trang rồi sửa lại",
  noteRequired: "Nhập ghi chú cho phiên bản mới (bắt buộc)",
  noteTooLong: "Ghi chú tối đa 1.000 ký tự",
  noSteps: "Mẫu cần ít nhất 1 việc cha",
  tooManySteps: "Mẫu tối đa 300 bước",
  titleRequired: "Tên việc không được để trống",
  titleTooLong: "Tên việc tối đa 200 ký tự",
  descriptionTooLong: "Mô tả tối đa 5.000 ký tự",
  dueCodeInvalid: "Mã hạn không hợp lệ",
  dueOffsetInvalid: "Số ngày của hạn phải là số nguyên từ 0 đến 365",
  dueTimeInvalid: "Giờ hạn chưa đúng (vd 17:00)",
  platformInvalid: "Sàn không hợp lệ",
  groupInvalid: "Nhóm không hợp lệ",
  sectionInvalid: "Phần ở màn Áp mẫu không hợp lệ",
  cycleInvalid: "Chọn chu kỳ cho việc cha mới",
  stepKeyInvalid: "Có bước không thuộc phiên bản đang sửa — tải lại trang rồi sửa lại",
  duplicateStep: "Có bước bị lặp — tải lại trang rồi sửa lại",
  unchanged: "Chưa có thay đổi nào để lưu",
  releaseMissing: "Không còn bản mẫu mới từ phát hành để dùng — tải lại trang",
} as const;

/** Sửa mẫu (Sửa, Lưu, Dùng bản mới từ phát hành): CEO, Admin — như quyền xem mẫu. Máy chủ kiểm lại (src/lib/authz.ts). */
export function canEditOpsTemplate(a: OpsActor): boolean {
  return a.isAdmin || a.isCeo;
}

// ---------- Bước ----------

/** 1 bước như lưu trong DB (process_template_step) — dùng để so, dựng bản nháp, ghi phiên bản mới. */
export interface TemplateStepData {
  stepKey: string;
  title: string;
  groupName: string;
  order: number;
  offsetDays: number;
  picRole: string | null;
  description: string | null;
  cycle: string | null;
  dueCode: string | null;
  dueOffset: number;
  dueTime: string;
  platform: string | null;
  opsGroup: string | null;
  parentStepKey: string | null;
  enabled: boolean;
}

/** Trường sửa được của 1 dòng (việc cha / mục con). */
export interface DraftFields {
  title: string;
  dueCode: string;
  dueOffset: number;
  dueTime: string;
  platform: string;
  opsGroup: string;
  description: string | null;
  enabled: boolean;
}

export interface DraftChild extends DraftFields {
  /** stepKey đã có, hoặc "new:<…>" với mục con thêm mới. */
  stepKey: string;
}

export interface DraftParent extends DraftFields {
  stepKey: string;
  /** Chỉ dùng với việc cha thêm mới — việc cha đã có giữ chu kỳ cũ. */
  cycle: string;
  /** Plan / Execution (nhóm ở màn Áp mẫu). Mục con theo việc cha. */
  groupName: string;
  children: DraftChild[];
}

export const isNewStepKey = (key: string) => key.startsWith(NEW_STEP_PREFIX);

const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Bản nháp từ các bước của phiên bản (màn sửa mở lên): việc cha theo thứ tự, mục con nằm dưới việc cha. Mục con mồ côi bị bỏ. */
export function draftFromSteps(steps: readonly TemplateStepData[]): DraftParent[] {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  const fields = (s: TemplateStepData): DraftFields => ({
    title: s.title,
    dueCode: s.dueCode ?? "D",
    dueOffset: s.dueOffset,
    dueTime: s.dueTime || DEFAULT_DUE_TIME,
    platform: s.platform ?? "none",
    opsGroup: s.opsGroup ?? "OPS",
    description: s.description,
    enabled: s.enabled !== false,
  });
  return sorted
    .filter((s) => !s.parentStepKey)
    .map((p) => ({
      ...fields(p),
      stepKey: p.stepKey,
      cycle: p.cycle ?? "once",
      groupName: p.groupName,
      children: sorted.filter((c) => c.parentStepKey === p.stepKey).map((c) => ({ ...fields(c), stepKey: c.stepKey })),
    }));
}

export type DraftResult = { ok: true; steps: TemplateStepData[] } | { ok: false; error: string };

function checkFields(f: DraftFields): string | null {
  const title = typeof f.title === "string" ? f.title.trim() : "";
  if (!title) return TEMPLATE_EDIT_MSG.titleRequired;
  if (title.length > TITLE_MAX) return TEMPLATE_EDIT_MSG.titleTooLong;
  if (f.description && f.description.trim().length > DESCRIPTION_MAX) return TEMPLATE_EDIT_MSG.descriptionTooLong;
  if (!(DUE_CODES as readonly string[]).includes(f.dueCode)) return TEMPLATE_EDIT_MSG.dueCodeInvalid;
  if (!Number.isInteger(f.dueOffset) || f.dueOffset < 0 || f.dueOffset > DUE_OFFSET_MAX) return TEMPLATE_EDIT_MSG.dueOffsetInvalid;
  if (!HHMM.test(f.dueTime)) return TEMPLATE_EDIT_MSG.dueTimeInvalid;
  if (!(STEP_PLATFORMS as readonly string[]).includes(f.platform)) return TEMPLATE_EDIT_MSG.platformInvalid;
  if (!(OPS_GROUPS as readonly string[]).includes(f.opsGroup)) return TEMPLATE_EDIT_MSG.groupInvalid;
  return null;
}

const cleanDescription = (d: string | null | undefined): string | null => {
  const v = (d ?? "").replace(/\r\n?/g, "\n").trim();
  return v ? v : null;
};

/**
 * Bản nháp → các bước của phiên bản mới (đã kiểm). `base` = các bước của phiên bản đang sửa; `usedKeys` = mọi stepKey từng có trong mẫu
 * (mọi phiên bản) — bước mới không lấy lại khoá cũ; `newKey` sinh khoá ngẫu nhiên cho bước mới (lặp tới khi chưa dùng).
 * Luật: bước đã có giữ stepKey, vai trò (cha / con), PIC, offsetDays; việc cha đã có giữ chu kỳ; mục con theo chu kỳ + phần của việc cha;
 * thứ tự = thứ tự trên màn hình (việc cha rồi tới mục con của nó).
 */
export function buildVersionSteps(input: {
  parents: readonly DraftParent[];
  base: readonly TemplateStepData[];
  usedKeys: ReadonlySet<string>;
  newKey: () => string;
}): DraftResult {
  const { parents } = input;
  if (!Array.isArray(parents) || parents.length === 0) return { ok: false, error: TEMPLATE_EDIT_MSG.noSteps };
  const total = parents.reduce((n, p) => n + 1 + (Array.isArray(p.children) ? p.children.length : 0), 0);
  if (total > STEPS_MAX) return { ok: false, error: TEMPLATE_EDIT_MSG.tooManySteps };
  const baseByKey = new Map(input.base.map((s) => [s.stepKey, s]));
  const used = new Set([...input.usedKeys, ...input.base.map((s) => s.stepKey)]);
  const seen = new Set<string>();
  const fresh = (): string => {
    for (let i = 0; i < 50; i++) {
      const k = input.newKey().slice(0, STEP_KEY_MAX);
      if (k && !used.has(k) && !isNewStepKey(k)) {
        used.add(k);
        return k;
      }
    }
    throw new Error("Không sinh được khoá bước mới");
  };
  /** stepKey thật của 1 dòng; null = khoá không hợp lệ / lặp. */
  const resolveKey = (key: unknown, role: "parent" | "child"): string | null => {
    if (typeof key !== "string" || !key) return null;
    if (seen.has(key)) return null;
    seen.add(key);
    if (isNewStepKey(key)) return fresh();
    const prev = baseByKey.get(key);
    if (!prev || (role === "parent") !== !prev.parentStepKey) return null;
    return key;
  };

  const out: TemplateStepData[] = [];
  for (const p of parents) {
    const err = checkFields(p);
    if (err) return { ok: false, error: err };
    const wasDup = typeof p.stepKey === "string" && seen.has(p.stepKey);
    const key = resolveKey(p.stepKey, "parent");
    if (!key) return { ok: false, error: wasDup ? TEMPLATE_EDIT_MSG.duplicateStep : TEMPLATE_EDIT_MSG.stepKeyInvalid };
    const prev = isNewStepKey(p.stepKey) ? null : baseByKey.get(p.stepKey) ?? null;
    let cycle: string;
    if (prev) cycle = prev.cycle ?? p.cycle;
    else if ((STEP_CYCLES as readonly string[]).includes(p.cycle)) cycle = p.cycle;
    else return { ok: false, error: TEMPLATE_EDIT_MSG.cycleInvalid };
    const groupName = typeof p.groupName === "string" ? p.groupName : "";
    if (!(PARENT_GROUP_NAMES.includes(groupName) || (prev && prev.groupName === groupName))) return { ok: false, error: TEMPLATE_EDIT_MSG.sectionInvalid };
    out.push({
      stepKey: key,
      title: p.title.trim(),
      groupName,
      order: 0,
      offsetDays: prev?.offsetDays ?? 0,
      picRole: prev ? prev.picRole : PIC_ROLE_BRAND_OWNER,
      description: cleanDescription(p.description),
      cycle,
      dueCode: p.dueCode,
      dueOffset: p.dueOffset,
      dueTime: p.dueTime,
      platform: p.platform,
      opsGroup: p.opsGroup,
      parentStepKey: null,
      enabled: p.enabled !== false,
    });
    for (const c of Array.isArray(p.children) ? p.children : []) {
      const cErr = checkFields(c);
      if (cErr) return { ok: false, error: cErr };
      const cDup = typeof c.stepKey === "string" && seen.has(c.stepKey);
      const cKey = resolveKey(c.stepKey, "child");
      if (!cKey) return { ok: false, error: cDup ? TEMPLATE_EDIT_MSG.duplicateStep : TEMPLATE_EDIT_MSG.stepKeyInvalid };
      const cPrev = isNewStepKey(c.stepKey) ? null : baseByKey.get(c.stepKey) ?? null;
      out.push({
        stepKey: cKey,
        title: c.title.trim(),
        groupName,
        order: 0,
        offsetDays: cPrev?.offsetDays ?? 0,
        picRole: cPrev ? cPrev.picRole : PIC_ROLE_BRAND_OWNER,
        description: cleanDescription(c.description),
        cycle,
        dueCode: c.dueCode,
        dueOffset: c.dueOffset,
        dueTime: c.dueTime,
        platform: c.platform,
        opsGroup: c.opsGroup,
        parentStepKey: key,
        enabled: c.enabled !== false,
      });
    }
  }
  out.forEach((s, i) => (s.order = i + 1));
  if (sameSteps(out, input.base)) return { ok: false, error: TEMPLATE_EDIT_MSG.unchanged };
  return { ok: true, steps: out };
}

const COMPARE_FIELDS = [
  "stepKey",
  "title",
  "groupName",
  "offsetDays",
  "picRole",
  "description",
  "cycle",
  "dueCode",
  "dueOffset",
  "dueTime",
  "platform",
  "opsGroup",
  "parentStepKey",
] as const satisfies readonly (keyof TemplateStepData)[];

/** 2 danh sách bước giống hệt nhau (theo thứ tự, mọi trường + bật tắt). */
export function sameSteps(a: readonly TemplateStepData[], b: readonly TemplateStepData[]): boolean {
  if (a.length !== b.length) return false;
  const sa = [...a].sort((x, y) => x.order - y.order);
  const sb = [...b].sort((x, y) => x.order - y.order);
  return sa.every((x, i) => {
    const y = sb[i];
    return COMPARE_FIELDS.every((f) => (x[f] ?? null) === (y[f] ?? null)) && (x.enabled !== false) === (y.enabled !== false);
  });
}

/** Ghi chú bắt buộc khi lưu trên màn hình — trả câu lỗi hoặc ghi chú đã cắt khoảng trắng. */
export function checkNote(note: unknown): { ok: true; note: string } | { ok: false; error: string } {
  const v = typeof note === "string" ? note.trim() : "";
  if (!v) return { ok: false, error: TEMPLATE_EDIT_MSG.noteRequired };
  if (v.length > NOTE_MAX) return { ok: false, error: TEMPLATE_EDIT_MSG.noteTooLong };
  return { ok: true, note: v };
}

// ---------- Phiên bản ----------

/** Số phiên bản mới = lớn nhất đang có + 1 (bản code lẫn bản sửa trên màn hình, gọi trong khoá theo mẫu). */
export function nextVersionNumber(max: number | null | undefined): number {
  return (typeof max === "number" && Number.isFinite(max) ? Math.max(0, Math.trunc(max)) : 0) + 1;
}

/** Bản code mới: mẫu đã có bản sửa trên màn hình → "chờ áp" (không thành bản đang dùng); chưa có → tự thành bản đang dùng. */
export function codeVersionPending(hasScreenVersion: boolean): boolean {
  return hasScreenVersion;
}

export interface VersionHead {
  id: string;
  version: number;
  pending: boolean;
  appliedFromId?: string | null;
}

/** Bản đang dùng = phiên bản số lớn nhất KHÔNG "chờ áp". */
export function currentVersionOf<V extends VersionHead>(versions: readonly V[]): V | null {
  return [...versions].sort((a, b) => b.version - a.version).find((v) => !v.pending) ?? null;
}

/**
 * Bản mẫu mới từ phát hành chưa dùng: bản "chờ áp" mới nhất, chưa phiên bản nào lấy làm nội dung (appliedFromId). Bản chờ áp cũ hơn bị bản
 * mới hơn thay (chỉ báo bản mới nhất). null = không có gì để báo.
 */
export function releaseNoticeOf<V extends VersionHead>(versions: readonly V[]): V | null {
  const latest = [...versions].filter((v) => v.pending).sort((a, b) => b.version - a.version)[0];
  if (!latest) return null;
  return versions.some((v) => v.appliedFromId === latest.id) ? null : latest;
}

/** Ghi chú tự động của phiên bản tạo khi bấm "Dùng bản mới từ phát hành". */
export function releaseApplyNote(release: { version: number; note: string | null }): string {
  const base = `Dùng bản mẫu mới từ phát hành (v${release.version})`;
  return (release.note ? `${base}: ${release.note}` : base).slice(0, NOTE_MAX);
}
