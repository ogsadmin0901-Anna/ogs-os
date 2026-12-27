import {
  DEFAULT_RADAR_INSURANCE,
  RADAR_ROLE_KEYS,
  stableJson,
  type RadarInsurance,
  type RadarRoleKey,
  type RadarRoleMapping,
  type RadarSettingsInput,
} from "@/lib/ceo/radar-model";

// Logic thuần của mục "Cài đặt Radar" (OGS-308): cờ "Có thay đổi chưa lưu" chỉ bật khi CEO thật sự đổi một thông số so với bản đã lưu.
// So 2 bên SAU KHI đưa về cùng một dạng (số / chuỗi, ngày YYYY-MM-DD, target 0 / trống = chưa đặt, "" = null ở ghép vai, trường thiếu =
// mặc định) và chỉ so thông số người dùng sửa được — không so version / updatedAt / người sửa. Các hàm đổi bản nháp trả lại ĐÚNG bản cũ
// khi giá trị không đổi (sự kiện lạ của trình duyệt — vd thanh kéo, ô ngày trên iPhone — không làm bản nháp "khác").

type Loose = Record<string, unknown>;

const isObj = (v: unknown): v is Loose => !!v && typeof v === "object" && !Array.isArray(v);

/** Số từ số / chuỗi số; không đọc được → fallback. Làm tròn 4 chữ số lẻ (bỏ sai số 20.500000001). */
function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n * 10_000) / 10_000 : fallback;
}

/** Ngày → "YYYY-MM-DD" (nhận cả chuỗi ISO có giờ / Date); không đọc được → fallback. */
function ymd(v: unknown, fallback: string): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(v.trim());
    if (m) return m[1];
  }
  return fallback;
}

const idOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

/** Đưa cài đặt (bản đã lưu hoặc bản nháp) về một dạng chuẩn chỉ gồm thông số CEO sửa được. */
export function normalizeRadarSettings(raw: unknown): RadarSettingsInput {
  const s: Loose = isObj(raw) ? raw : {};
  const targets: Record<string, number> = {};
  if (isObj(s.targets)) {
    for (const [year, v] of Object.entries(s.targets)) {
      const n = num(v, 0);
      if (n > 0) targets[year.trim()] = n; // 0 / trống = chưa đặt (setTarget cũng xoá khoá)
    }
  }
  const tier: Loose = isObj(s.tierThresholds) ? s.tierThresholds : {};
  const ins: Loose = isObj(s.insurance) ? s.insurance : {};
  const d = DEFAULT_RADAR_INSURANCE;
  const insurance: RadarInsurance = {
    bhxhBhytTnld: num(ins.bhxhBhytTnld, d.bhxhBhytTnld),
    capBhxhBhyt: num(ins.capBhxhBhyt, d.capBhxhBhyt),
    bhtn: num(ins.bhtn, d.bhtn),
    capBhtn: num(ins.capBhtn, d.capBhtn),
    unionOther: num(ins.unionOther, d.unionOther),
    month13: num(ins.month13, d.month13),
    source: typeof ins.source === "string" ? ins.source.trim() : d.source,
    effectiveFrom: ymd(ins.effectiveFrom, d.effectiveFrom),
  };
  const map: Loose = isObj(s.roleMapping) ? s.roleMapping : {};
  const roleMapping = Object.fromEntries(
    RADAR_ROLE_KEYS.map((k) => {
      const r: Loose = isObj(map[k]) ? (map[k] as Loose) : {};
      return [k, { levelId: idOrNull(r.levelId), jobTitleId: idOrNull(r.jobTitleId) }];
    }),
  ) as RadarRoleMapping;
  return {
    targets,
    profitMarginTarget: num(s.profitMarginTarget, 0),
    headcountBudgetPct: num(s.headcountBudgetPct, 0),
    tierThresholds: { A: num(tier.A, 0), B: num(tier.B, 0) },
    insurance,
    roleMapping,
  };
}

/** Bản nháp khác bản đã lưu không (sau chuẩn hoá) — quyết định chữ "Có thay đổi chưa lưu" và nút Lưu / Huỷ thay đổi. */
export function radarSettingsDirty(saved: unknown, draft: unknown): boolean {
  return stableJson(normalizeRadarSettings(saved)) !== stableJson(normalizeRadarSettings(draft));
}

// ---------- Đổi bản nháp: không đổi giá trị → trả lại đúng bản cũ ----------

export function withTarget(d: RadarSettingsInput, year: number, v: number | null): RadarSettingsInput {
  const key = String(year);
  const cur = typeof d.targets[key] === "number" && d.targets[key] > 0 ? d.targets[key] : null;
  const next = v === null || v <= 0 ? null : v;
  if (cur === next) return d;
  const targets = { ...d.targets };
  if (next === null) delete targets[key];
  else targets[key] = next;
  return { ...d, targets };
}

export function withPatch(d: RadarSettingsInput, p: Partial<RadarSettingsInput>): RadarSettingsInput {
  const changed = (Object.keys(p) as (keyof RadarSettingsInput)[]).some((k) => stableJson(p[k]) !== stableJson(d[k]));
  return changed ? { ...d, ...p } : d;
}

export function withInsurance(d: RadarSettingsInput, p: Partial<RadarInsurance>): RadarSettingsInput {
  const changed = (Object.keys(p) as (keyof RadarInsurance)[]).some((k) => p[k] !== d.insurance[k]);
  return changed ? { ...d, insurance: { ...d.insurance, ...p } } : d;
}

export function withMapping(d: RadarSettingsInput, role: RadarRoleKey, field: "levelId" | "jobTitleId", v: string): RadarSettingsInput {
  const next = v || null;
  if ((d.roleMapping[role][field] ?? null) === next) return d;
  return { ...d, roleMapping: { ...d.roleMapping, [role]: { ...d.roleMapping[role], [field]: next } } };
}

/** Ngày hiệu lực từ ô ngày: trống (bấm X) giữ ngày cũ; chỉ nhận "YYYY-MM-DD". */
export function nextEffectiveFrom(current: string, picked: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(picked) ? picked : current;
}

// ---------- Thanh kéo / ô nhập ----------

/**
 * Giá trị mới khi thanh kéo báo đổi; null = bỏ qua. Thanh kéo chỉ hiện giá trị đã kẹp vào [min, max] — sự kiện báo đúng số đang hiện (vd
 * trình duyệt tự bắn sự kiện, số lưu lớn hơn đầu thanh kéo) thì KHÔNG đổi giá trị thật.
 */
export function rangeChange(raw: string, value: number | null, min: number, max: number): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const shown = Math.min(Math.max(value ?? min, min), max);
  return Math.abs(n - shown) < 1e-9 ? null : n;
}

// ---------- Số tiền co theo bề rộng ô ----------

/** Bề rộng ước tính của chuỗi (đơn vị em, chữ đậm, số tabular) — để cỡ chữ = bề rộng ô / bề rộng chuỗi. Ước dư ~5% cho chắc. */
export function textWidthEm(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (/\d/.test(ch)) w += 0.62;
    else if (ch === "." || ch === "," || ch === " " || ch === "\u00a0" || ch === "\u202f") w += 0.3;
    else if (ch === "-" || ch === "%") w += ch === "%" ? 0.85 : 0.4;
    else w += 0.72; // ₫, chữ (N/A, VND)
  }
  return Math.max(w * 1.05, 1);
}
