// OGS-449 — sổ theo dõi Tiền gửi có kỳ hạn & Chứng chỉ tiền gửi (CCTG). THUẦN (không DB, không giờ hệ thống), dùng chung server + client.
// Đọc / ghi DB: deposit-queries.ts, src/actions/finance-deposit.ts. Test: deposit-model.test.ts.
//  - Giao dịch NH có "Phân loại dòng tiền" (sheet 05) = "Gửi tiền có kỳ hạn" → mở khoản; "Tất toán tiền gửi" → tất toán khoản. So không dấu.
//    Tiền chuyển vào / rút ra tiền gửi là chuyển nội bộ: KHÔNG vào Thu / Chi thực tế của Tổng quan, hiện 2 dòng riêng (depositFlowsOf).
//  - Nhập sheet 05 (planDepositSync): giao dịch mở chưa gắn khoản → tạo khoản Đang giữ (gốc / giá mua = số tiền, ngày mở = ngày giao dịch);
//    đã gắn → chỉ cập nhật gốc / ngày mở. Giao dịch tất toán → tìm khoản Đang giữ có số sổ nằm trong nội dung (closeMatchOf) → Đã tất toán,
//    lãi = tiền tất toán − gốc. Không có khoản nhưng thấy số sổ → khoản Đã tất toán (sổ mở trước, không có giao dịch mở; gốc = tiền tất
//    toán − lãi ghi ở sheet 03 nếu có). Không thấy số sổ → "Chưa ghép", người dùng tự chọn khoản. Mỗi giao dịch gắn tối đa 1 khoản → nhập
//    lại không tạo trùng.
//  - 4 ô (cashAssetsAt) tại ngày cuối kỳ: Tài khoản thanh toán (số dư cuối kỳ, không đổi) · Tiền gửi có kỳ hạn (Σ gốc sổ Tiết kiệm đang giữ)
//    · CCTG (Σ mệnh giá, chưa có mệnh giá → tạm giá mua + cảnh báo) · Tổng tiền. Khoản "đang giữ tại ngày" = đã mở tới ngày đó và chưa tất
//    toán tới ngày đó. Chỉ ghi gốc (không có lãi dồn).

import { headerKey } from "@/lib/finance/invoice-sheet03-model";

export const DEPOSIT_KINDS = ["SAVINGS", "CD"] as const;
export type DepositKind = (typeof DEPOSIT_KINDS)[number];
export const DEPOSIT_STATUSES = ["HOLDING", "CLOSED"] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

export function isDepositKind(v: unknown): v is DepositKind {
  return typeof v === "string" && (DEPOSIT_KINDS as readonly string[]).includes(v);
}
export function isDepositStatus(v: unknown): v is DepositStatus {
  return typeof v === "string" && (DEPOSIT_STATUSES as readonly string[]).includes(v);
}

// ---------- Nhận diện giao dịch ----------

export type DepositFlowKind = "OPEN" | "CLOSE";

/** "Phân loại dòng tiền" → mở ("Gửi tiền có kỳ hạn") / tất toán ("Tất toán tiền gửi") tiền gửi; khác → null. So không dấu, bỏ ký tự đặc biệt. */
export function depositFlowKindOf(category: string | null | undefined): DepositFlowKind | null {
  const k = headerKey(category ?? "");
  if (!k) return null;
  if (k.includes("tattoantiengui")) return "CLOSE";
  if (k.includes("guitiencokyhan")) return "OPEN";
  return null;
}

/** Chiều tiền đúng của mỗi loại: mở = tiền ra, tất toán = tiền vào. */
export const DEPOSIT_FLOW_DIRECTION: Record<DepositFlowKind, "IN" | "OUT"> = { OPEN: "OUT", CLOSE: "IN" };

/** Giao dịch là mở / tất toán tiền gửi (đúng phân loại VÀ đúng chiều) — dùng để tách khỏi Thu / Chi thực tế. */
export function depositFlowOfTxn(t: { cashflowCategory: string | null | undefined; direction: string }): DepositFlowKind | null {
  const k = depositFlowKindOf(t.cashflowCategory);
  return k && DEPOSIT_FLOW_DIRECTION[k] === t.direction ? k : null;
}

/** Cụm chữ nhận diện CCTG trong nội dung / tên đối ứng (so không dấu): "CCTG", "chứng chỉ (tiền gửi)", "chuyển nhượng". */
const CD_KEYS = ["cctg", "chungchi", "chuyennhuong"];

/** Loại khoản theo nội dung giao dịch: có "CCTG" / "chứng chỉ" / "chuyển nhượng" → CCTG, còn lại Tiết kiệm. */
export function depositKindOf(...texts: readonly (string | null | undefined)[]): DepositKind {
  return texts.some((t) => {
    const k = headerKey(t ?? "");
    return !!k && CD_KEYS.some((x) => k.includes(x));
  }) ? "CD" : "SAVINGS";
}

/** Số sổ tối thiểu / tối đa (chữ số) khi tự đọc từ nội dung. */
export const DEPOSIT_NUMBER_MIN_DIGITS = 10;
export const DEPOSIT_NUMBER_MAX_DIGITS = 20;

const digitsOf = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

/** Số sổ đọc từ nội dung: dãy 10–20 chữ số đầu tiên, khác số tài khoản / TK đối ứng của chính giao dịch. Không có → null. */
export function depositNumberOf(content: string | null | undefined, exclude: readonly (string | null | undefined)[] = []): string | null {
  const ex = new Set(exclude.map(digitsOf).filter(Boolean));
  const runs = (content ?? "").match(/\d+/g) ?? [];
  return runs.find((r) => r.length >= DEPOSIT_NUMBER_MIN_DIGITS && r.length <= DEPOSIT_NUMBER_MAX_DIGITS && !ex.has(r)) ?? null;
}

/** Số sổ dùng để ghép: chỉ chữ số, đủ dài (≥ 6) — ngắn hơn thì dễ trùng nhầm → không ghép tự động. */
export function depositMatchKey(number: string | null | undefined): string | null {
  const d = digitsOf(number);
  return d.length >= 6 ? d : null;
}

/** Ứng viên ghép tất toán. */
export interface CloseCandidate {
  id: string;
  number: string | null;
  openDate: string | null;
}

/**
 * Khoản Đang giữ được giao dịch tất toán trỏ tới: số sổ của khoản (chữ số) trùng 1 dãy chữ số trong nội dung hoặc TK đối ứng, ngày mở ≤
 * ngày tất toán. Đúng 1 khoản → id; 0 hoặc nhiều khoản (không chắc) → null ("Chưa ghép").
 */
export function closeMatchOf(txn: { content: string | null; counterAccount: string | null; date: string }, candidates: readonly CloseCandidate[]): string | null {
  const runs = new Set([...((txn.content ?? "").match(/\d+/g) ?? []), digitsOf(txn.counterAccount)].filter(Boolean));
  const hits = candidates.filter((c) => {
    const key = depositMatchKey(c.number);
    return !!key && runs.has(key) && (!c.openDate || c.openDate <= txn.date);
  });
  return hits.length === 1 ? hits[0].id : null;
}

// ---------- Đồng bộ khi nhập sheet 05 ----------

export interface SyncTxn {
  id: string;
  code: string;
  /** "YYYY-MM-DD". */
  date: string;
  direction: string;
  amount: number;
  account: string | null;
  counterAccount: string | null;
  counterparty: string | null;
  content: string | null;
  cashflowCategory: string | null;
  /** Lãi ghi ở sheet 03 (hóa đơn Thu nhập tài chính) gắn với giao dịch tất toán này; null = không tìm được. */
  interest?: number | null;
}

export interface SyncDeposit {
  id: string;
  kind: DepositKind;
  number: string | null;
  status: DepositStatus;
  openDate: string | null;
  principal: number | null;
  interestReceived: number;
  openTxnId: string | null;
  closeTxnId: string | null;
  closedDate: string | null;
}

export interface DepositCreate {
  kind: DepositKind;
  number: string | null;
  status: DepositStatus;
  openDate: string | null;
  principal: number | null;
  interestReceived: number;
  closedDate: string | null;
  openTxnId: string | null;
  closeTxnId: string | null;
}

export interface DepositSyncPlan {
  creates: DepositCreate[];
  /** Cập nhật khoản đã có: giao dịch mở đổi số tiền / ngày; gắn giao dịch tất toán. Khoản vừa tạo trong cùng lần: đã gộp vào `creates`. */
  updates: { id: string; data: Partial<Pick<SyncDeposit, "status" | "openDate" | "principal" | "interestReceived" | "closeTxnId" | "closedDate">> }[];
  /** Giao dịch tất toán chưa ghép được (id). */
  unmatched: string[];
}

/** Lãi của khoản khi tất toán: tiền tất toán − gốc (> 0); không có gốc → lãi sheet 03 (nếu có); không có → 0. */
export function closeInterestOf(closeAmount: number, principal: number | null, sheetInterest: number | null | undefined): number {
  if (principal !== null) return Math.max(0, closeAmount - principal);
  return sheetInterest != null && sheetInterest > 0 ? sheetInterest : 0;
}

/**
 * Kế hoạch tạo / cập nhật khoản từ giao dịch NH (mọi giao dịch có phân loại tiền gửi — chạy lại bao nhiêu lần cũng không tạo trùng vì mỗi
 * giao dịch chỉ gắn 1 khoản). Giao dịch đi theo ngày tăng dần: mở trước, tất toán sau.
 */
export function planDepositSync(txns: readonly SyncTxn[], deposits: readonly SyncDeposit[]): DepositSyncPlan {
  const byOpen = new Map(deposits.filter((d) => d.openTxnId).map((d) => [d.openTxnId!, d]));
  const byClose = new Map(deposits.filter((d) => d.closeTxnId).map((d) => [d.closeTxnId!, d]));
  const creates: (DepositCreate & { key: string })[] = [];
  const updates = new Map<string, DepositSyncPlan["updates"][number]["data"]>();
  const unmatched: string[] = [];
  const patch = (id: string, data: DepositSyncPlan["updates"][number]["data"]) => updates.set(id, { ...updates.get(id), ...data });
  const sorted = [...txns].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));

  for (const t of sorted) {
    if (depositFlowOfTxn(t) !== "OPEN") continue;
    const linked = byOpen.get(t.id);
    if (linked) {
      const data: DepositSyncPlan["updates"][number]["data"] = {};
      if (linked.principal !== t.amount) data.principal = t.amount;
      if (linked.openDate !== t.date) data.openDate = t.date;
      if (Object.keys(data).length > 0) patch(linked.id, data);
      continue;
    }
    if (byClose.has(t.id)) continue;
    creates.push({
      key: `new:${t.id}`,
      kind: depositKindOf(t.content, t.counterparty),
      number: depositNumberOf(t.content, [t.account, t.counterAccount]),
      status: "HOLDING",
      openDate: t.date,
      principal: t.amount,
      interestReceived: 0,
      closedDate: null,
      openTxnId: t.id,
      closeTxnId: null,
    });
  }

  // Khoản còn nhận giao dịch tất toán: Đang giữ, chưa gắn giao dịch tất toán (gồm khoản vừa tạo).
  const live = () => [
    ...deposits.filter((d) => d.status === "HOLDING" && !d.closeTxnId && !updates.get(d.id)?.closeTxnId).map((d) => ({ ...d, key: d.id })),
    ...creates.filter((c) => c.status === "HOLDING" && !c.closeTxnId),
  ];
  const knownNumbers = () => new Set([...deposits.map((d) => depositMatchKey(d.number)), ...creates.map((c) => depositMatchKey(c.number))].filter(Boolean));

  for (const t of sorted) {
    if (depositFlowOfTxn(t) !== "CLOSE") continue;
    const linked = byClose.get(t.id);
    if (linked) {
      if (linked.closedDate !== t.date || linked.status !== "CLOSED") patch(linked.id, { closedDate: t.date, status: "CLOSED" });
      continue;
    }
    if (byOpen.has(t.id)) continue;
    const pool = live();
    const hit = closeMatchOf(t, pool.map((d) => ({ id: d.key, number: d.number, openDate: d.openDate })));
    if (hit) {
      const d = pool.find((x) => x.key === hit)!;
      const interest = d.interestReceived > 0 ? d.interestReceived : closeInterestOf(t.amount, d.principal, t.interest);
      const created = creates.find((c) => c.key === hit);
      if (created) Object.assign(created, { status: "CLOSED", closeTxnId: t.id, closedDate: t.date, interestReceived: interest });
      else patch(hit, { status: "CLOSED", closeTxnId: t.id, closedDate: t.date, interestReceived: interest });
      continue;
    }
    const number = depositNumberOf(t.content, [t.account, t.counterAccount]);
    if (number && !knownNumbers().has(depositMatchKey(number))) {
      const interest = t.interest != null && t.interest > 0 ? t.interest : 0;
      creates.push({
        key: `closed:${t.id}`,
        kind: depositKindOf(t.content, t.counterparty),
        number,
        status: "CLOSED",
        openDate: null,
        principal: t.interest != null ? t.amount - interest : null,
        interestReceived: interest,
        closedDate: t.date,
        openTxnId: null,
        closeTxnId: t.id,
      });
      continue;
    }
    unmatched.push(t.id);
  }

  return {
    creates: creates.map((c) => {
      const out: DepositCreate & { key?: string } = { ...c };
      delete out.key;
      return out;
    }),
    updates: [...updates].map(([id, data]) => ({ id, data })),
    unmatched,
  };
}

// ---------- 4 ô tiền ----------

export interface DepositValueLike {
  kind: DepositKind;
  status: DepositStatus;
  openDate: string | null;
  closedDate: string | null;
  principal: number | null;
  faceValue: number | null;
}

/** Khoản đang giữ tại ngày `date`: đã mở tới ngày đó (ngày mở trống = tính) và chưa tất toán tới ngày đó. Đã tất toán không có ngày → không tính. */
export function depositHeldAt(d: Pick<DepositValueLike, "status" | "openDate" | "closedDate">, date: string): boolean {
  if (d.openDate && d.openDate > date) return false;
  if (d.status === "CLOSED") return d.closedDate !== null && d.closedDate > date;
  return true;
}

/** CCTG chưa có mệnh giá (cảnh báo "Chưa có mệnh giá"). */
export function cdMissingFace(d: Pick<DepositValueLike, "kind" | "faceValue">): boolean {
  return d.kind === "CD" && d.faceValue === null;
}

/** Giá trị tính vào ô: Tiết kiệm = gốc; CCTG = mệnh giá, chưa có → giá mua. */
export function depositValueOf(d: Pick<DepositValueLike, "kind" | "principal" | "faceValue">): number {
  if (d.kind === "CD") return d.faceValue ?? d.principal ?? 0;
  return d.principal ?? 0;
}

/** Chênh lệch CCTG = giá mua − mệnh giá; thiếu 1 trong 2 → null. */
export function cdPremiumOf(d: Pick<DepositValueLike, "kind" | "principal" | "faceValue">): number | null {
  return d.kind === "CD" && d.principal !== null && d.faceValue !== null ? d.principal - d.faceValue : null;
}

export interface CashAssets {
  /** Ngày tính "YYYY-MM-DD" (ngày cuối kỳ). */
  asOf: string;
  /** Tài khoản thanh toán = số dư ngân hàng cuối kỳ; null = chưa có số dư đầu kỳ. */
  checking: number | null;
  /** Tiền gửi có kỳ hạn = Σ gốc sổ Tiết kiệm đang giữ. */
  savings: number;
  savingsCount: number;
  /** CCTG = Σ mệnh giá (chưa có → giá mua) CCTG đang giữ. */
  cd: number;
  cdCount: number;
  /** Số CCTG đang giữ chưa có mệnh giá (đang lấy tạm giá mua). */
  cdMissingFace: number;
  /** Tổng tiền = cả 3; null khi chưa có số dư tài khoản thanh toán. */
  total: number | null;
}

export function cashAssetsAt(checking: number | null, deposits: readonly DepositValueLike[], date: string): CashAssets {
  let savings = 0;
  let savingsCount = 0;
  let cd = 0;
  let cdCount = 0;
  let missing = 0;
  for (const d of deposits) {
    if (!depositHeldAt(d, date)) continue;
    if (d.kind === "CD") {
      cd += depositValueOf(d);
      cdCount++;
      if (cdMissingFace(d)) missing++;
    } else {
      savings += depositValueOf(d);
      savingsCount++;
    }
  }
  return { asOf: date, checking, savings, savingsCount, cd, cdCount, cdMissingFace: missing, total: checking === null ? null : checking + savings + cd };
}

// ---------- Dòng tiền: tách tiền gửi khỏi Thu / Chi thực tế ----------

export interface DepositFlowTxn {
  date: string;
  direction: string;
  amount: number;
  cashflowCategory: string | null;
}

export interface DepositFlows {
  /** Chuyển vào tiền gửi (giao dịch "Gửi tiền có kỳ hạn", tiền ra). */
  toDeposit: number;
  /** Tất toán tiền gửi (giao dịch "Tất toán tiền gửi", tiền vào — gồm cả lãi nhận cùng lệnh). */
  fromDeposit: number;
}

/** Tổng chuyển vào / tất toán tiền gửi của các giao dịch có ngày trong [from, to] (bỏ trống = không chặn). */
export function depositFlowsOf(txns: readonly DepositFlowTxn[], from?: string, to?: string): DepositFlows {
  const out: DepositFlows = { toDeposit: 0, fromDeposit: 0 };
  for (const t of txns) {
    if ((from && t.date < from) || (to && t.date > to)) continue;
    const k = depositFlowOfTxn(t);
    if (k === "OPEN") out.toDeposit += t.amount;
    else if (k === "CLOSE") out.fromDeposit += t.amount;
  }
  return out;
}

/** Tiền gửi theo tháng "YYYY-MM" (biểu đồ thu – chi). */
export function depositFlowsByMonth(txns: readonly DepositFlowTxn[]): Map<string, DepositFlows> {
  const out = new Map<string, DepositFlows>();
  for (const t of txns) {
    const k = depositFlowOfTxn(t);
    if (!k) continue;
    const m = t.date.slice(0, 7);
    const cur = out.get(m) ?? { toDeposit: 0, fromDeposit: 0 };
    if (k === "OPEN") cur.toDeposit += t.amount;
    else cur.fromDeposit += t.amount;
    out.set(m, cur);
  }
  return out;
}

// ---------- Danh sách (tab Ngân hàng → Tiền gửi & CCTG) ----------

/** Giao dịch NH gắn khoản (hiện mã BNK + ngày + số tiền). */
export interface DepositTxnRef {
  id: string;
  code: string;
  date: string;
  amount: number;
}

export interface DepositRow extends DepositValueLike {
  id: string;
  number: string | null;
  termMonths: number | null;
  maturityDate: string | null;
  interestReceived: number;
  note: string | null;
  openTxn: DepositTxnRef | null;
  closeTxn: DepositTxnRef | null;
}

/** Giao dịch "Tất toán tiền gửi" chưa gắn khoản nào ("Chưa ghép"). */
export interface UnmatchedCloseTxn extends DepositTxnRef {
  content: string | null;
}

export type DepositFilter = "ALL" | DepositStatus;
export const DEPOSIT_FILTERS: readonly DepositFilter[] = ["HOLDING", "CLOSED", "ALL"];

/** Lọc + sắp xếp: Đang giữ trước, rồi ngày mở mới trước (trống cuối), rồi số sổ. */
export function depositListOf<T extends Pick<DepositRow, "status" | "openDate" | "closedDate" | "number" | "id">>(rows: readonly T[], filter: DepositFilter): T[] {
  return rows
    .filter((r) => filter === "ALL" || r.status === filter)
    .sort(
      (a, b) =>
        (a.status === b.status ? 0 : a.status === "HOLDING" ? -1 : 1) ||
        (b.openDate ?? b.closedDate ?? "").localeCompare(a.openDate ?? a.closedDate ?? "") ||
        (a.number ?? "").localeCompare(b.number ?? "") ||
        a.id.localeCompare(b.id),
    );
}

/** Ngày cuối kỳ của tab Ngân hàng: "YYYY" → 31/12; "YYYY-MM" → ngày cuối tháng. */
export function periodEndOf(period: string): string {
  if (/^\d{4}$/.test(period)) return `${period}-12-31`;
  const [y, m] = period.split("-").map(Number);
  return `${period}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
}

/** Ngày trước ngày "YYYY-MM-DD" (ngày của Số dư đầu kỳ — OGS-449). */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** Ngày đầu kỳ của tab Ngân hàng: "YYYY" → 01/01; "YYYY-MM" → ngày 01 của tháng. */
export function periodStartOf(period: string): string {
  return /^\d{4}$/.test(period) ? `${period}-01-01` : `${period}-01`;
}

/** Ngày đáo hạn gợi ý = ngày mở + kỳ hạn (tháng); ngày không có trong tháng đích → ngày cuối tháng. */
export function maturityOf(openDate: string | null, termMonths: number | null): string | null {
  if (!openDate || !termMonths || termMonths <= 0) return null;
  const [y, m, d] = openDate.split("-").map(Number);
  const idx = y * 12 + (m - 1) + termMonths;
  const ty = Math.floor(idx / 12);
  const tm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `${ty}-${String(tm).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * Trạng thái sau khi sửa tay: có giao dịch tất toán → luôn Đã tất toán (ngày = ngày giao dịch). Không có: theo lựa chọn; Đã tất toán phải có
 * ngày tất toán. Trả lỗi dạng mã khi không hợp lệ.
 */
export function resolveDepositStatus(input: {
  status: DepositStatus;
  closedDate: string | null;
  closeTxnDate: string | null;
}): { status: DepositStatus; closedDate: string | null } | { error: "closedDateRequired" } {
  if (input.closeTxnDate) return { status: "CLOSED", closedDate: input.closeTxnDate };
  if (input.status === "CLOSED") return input.closedDate ? { status: "CLOSED", closedDate: input.closedDate } : { error: "closedDateRequired" };
  return { status: "HOLDING", closedDate: null };
}

// ---------- Form Thêm / Sửa ----------

/** Lỗi nghiệp vụ của sổ tiền gửi (ActionError — màn hình hiện qua actionErrorMessage). */
export const DEPOSIT_MSG = {
  notFound: "Không tìm thấy khoản tiền gửi",
  closedDateRequired: "Khoản Đã tất toán cần ngày tất toán (hoặc chọn giao dịch tất toán)",
  openTxnDirection: "Giao dịch mở phải là giao dịch chiều Ra",
  closeTxnDirection: "Giao dịch tất toán phải là giao dịch chiều Vào",
  txnUsed: "Giao dịch ngân hàng này đã gắn cho một khoản tiền gửi khác",
  sameTxn: "Giao dịch mở và giao dịch tất toán phải khác nhau",
  alreadyClosed: "Khoản này đã có giao dịch tất toán — gỡ giao dịch cũ trước khi ghép giao dịch khác",
} as const;

/** Kỳ hạn tối đa (tháng). */
export const DEPOSIT_MAX_TERM_MONTHS = 600;

/** Giao dịch chọn được ở form (giao dịch có phân loại mở / tất toán tiền gửi). `depositId` = khoản đang gắn (null = chưa gắn). */
export interface DepositTxnOption extends DepositTxnRef {
  content: string | null;
  depositId: string | null;
}

/** Giao dịch chọn được cho 1 khoản: chưa gắn khoản nào hoặc đang gắn chính khoản này. */
export function txnOptionsFor(options: readonly DepositTxnOption[], depositId: string | null): DepositTxnOption[] {
  return options.filter((o) => o.depositId === null || (depositId !== null && o.depositId === depositId));
}
