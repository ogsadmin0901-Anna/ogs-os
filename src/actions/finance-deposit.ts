"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { parseDateOnly } from "@/lib/date-only";
import { requireFinanceManage } from "@/lib/finance/finance-access";
import { isUniqueViolationError } from "@/lib/finance/finance-idempotency";
import { parseFinanceInput } from "@/lib/finance/finance-model";
import { ymd } from "@/lib/finance/finance-model";
import {
  closeInterestOf,
  DEPOSIT_KINDS,
  DEPOSIT_MAX_TERM_MONTHS,
  DEPOSIT_MSG,
  DEPOSIT_STATUSES,
  resolveDepositStatus,
  type DepositKind,
  type DepositStatus,
} from "@/lib/finance/deposit-model";

// OGS-449 — Thêm / Sửa khoản Tiền gửi & CCTG, ghép giao dịch tất toán "Chưa ghép". Quyền: finance.manage (ai sửa được giao dịch NH thì sửa
// được khoản tiền gửi) — requireFinanceManage kiểm ĐẦU TIÊN. Luật: deposit-model.ts.
//  - Có giao dịch mở → gốc / giá mua + ngày mở lấy từ giao dịch (không gõ tay). Có giao dịch tất toán → luôn Đã tất toán, ngày = ngày giao
//    dịch. Gỡ giao dịch tất toán → chọn lại được Đang giữ. Mệnh giá chỉ cho CCTG. Mỗi giao dịch gắn tối đa 1 khoản.

type Tx = Prisma.TransactionClient;

const MAX_MONEY = 1_000_000_000_000_000;
const ID_RE = /^[A-Za-z0-9_-]{1,30}$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max * 2)
    .nullish()
    .transform((v) => (v ?? "").trim())
    .refine((v) => v.length <= max, `${label} tối đa ${max} ký tự`)
    .transform((v) => (v ? v : null));
const optionalMoney = (label: string) =>
  z
    .number({ error: `${label} phải là số` })
    .int(`${label} phải là số nguyên (đồng)`)
    .min(0, `${label} không được âm`)
    .max(MAX_MONEY, `${label} quá lớn`)
    .nullish()
    .transform((v) => (v === undefined ? null : v));
const optionalDay = (label: string) =>
  z
    .string()
    .nullish()
    .transform((v, ctx): string | null => {
      if (!v) return null;
      if (!parseDateOnly(v)) {
        ctx.addIssue({ code: "custom", message: `${label} không hợp lệ` });
        return z.NEVER;
      }
      return v;
    });
const optionalId = z
  .string()
  .nullish()
  .transform((v) => (v ? v : null))
  .refine((v) => v === null || ID_RE.test(v), "Mã không hợp lệ");
const oneOf = <T extends string>(list: readonly T[], label: string) =>
  z.string({ error: `Chưa chọn ${label}` }).refine((v): v is T => (list as readonly string[]).includes(v), `${label} không hợp lệ`) as unknown as z.ZodType<T>;

const depositSchema = z.object({
  kind: oneOf<DepositKind>(DEPOSIT_KINDS, "Loại"),
  number: optionalText(60, "Số sổ / mã giao dịch"),
  openDate: optionalDay("Ngày mở"),
  termMonths: z
    .number({ error: "Kỳ hạn phải là số tháng" })
    .int("Kỳ hạn phải là số tháng nguyên")
    .min(1, "Kỳ hạn tối thiểu 1 tháng")
    .max(DEPOSIT_MAX_TERM_MONTHS, `Kỳ hạn tối đa ${DEPOSIT_MAX_TERM_MONTHS} tháng`)
    .nullish()
    .transform((v) => (v === undefined ? null : v)),
  maturityDate: optionalDay("Ngày đáo hạn"),
  principal: optionalMoney("Gốc / giá mua"),
  faceValue: optionalMoney("Mệnh giá"),
  interestReceived: optionalMoney("Lãi đã nhận"),
  status: oneOf<DepositStatus>(DEPOSIT_STATUSES, "Trạng thái"),
  closedDate: optionalDay("Ngày tất toán"),
  openTxnId: optionalId,
  closeTxnId: optionalId,
  note: optionalText(4000, "Ghi chú"),
});

const idSchema = z.string({ error: "Mã không hợp lệ" }).regex(ID_RE, "Mã không hợp lệ");

const day = (s: string | null) => (s ? parseDateOnly(s) : null);

/** Giao dịch NH gắn được vào khoản `depositId` (đúng chiều, chưa gắn khoản khác). */
async function txnFor(tx: Tx, txnId: string, direction: "IN" | "OUT", depositId: string | null) {
  const t = await tx.finBankTransaction.findUnique({
    where: { id: txnId },
    select: { id: true, date: true, amount: true, direction: true, depositOpened: { select: { id: true } }, depositClosed: { select: { id: true } } },
  });
  if (!t) throw new ActionError(DEPOSIT_MSG.notFound);
  if (t.direction !== direction) throw new ActionError(direction === "OUT" ? DEPOSIT_MSG.openTxnDirection : DEPOSIT_MSG.closeTxnDirection);
  const used = [t.depositOpened?.id, t.depositClosed?.id].filter((x): x is string => !!x);
  if (used.some((x) => x !== depositId)) throw new ActionError(DEPOSIT_MSG.txnUsed);
  return { id: t.id, date: ymd(t.date)!, amount: Number(t.amount) };
}

function rethrowUnique(err: unknown): never {
  if (isUniqueViolationError(err)) throw new ActionError(DEPOSIT_MSG.txnUsed);
  throw err;
}

/** Thêm (`id` = null) hoặc sửa 1 khoản. */
export async function saveFinDeposit(id: unknown, input: unknown): Promise<{ id: string }> {
  const { session } = await requireFinanceManage();
  const depositId = id == null ? null : parseFinanceInput(idSchema, id);
  const v = parseFinanceInput(depositSchema, input);
  if (v.openTxnId && v.openTxnId === v.closeTxnId) throw new ActionError(DEPOSIT_MSG.sameTxn);
  const saved = await db
    .$transaction(async (tx) => {
      if (depositId) {
        const old = await tx.finDeposit.findUnique({ where: { id: depositId }, select: { id: true } });
        if (!old) throw new ActionError(DEPOSIT_MSG.notFound);
      }
      const open = v.openTxnId ? await txnFor(tx, v.openTxnId, "OUT", depositId) : null;
      const close = v.closeTxnId ? await txnFor(tx, v.closeTxnId, "IN", depositId) : null;
      const st = resolveDepositStatus({ status: v.status, closedDate: v.closedDate, closeTxnDate: close?.date ?? null });
      if ("error" in st) throw new ActionError(DEPOSIT_MSG[st.error]);
      const principal = open ? open.amount : v.principal;
      const data = {
        kind: v.kind,
        number: v.number,
        openDate: day(open ? open.date : v.openDate),
        termMonths: v.termMonths,
        maturityDate: day(v.maturityDate),
        principal,
        // Mệnh giá chỉ có ở CCTG.
        faceValue: v.kind === "CD" ? v.faceValue : null,
        interestReceived: v.interestReceived ?? (close ? closeInterestOf(close.amount, principal, null) : 0),
        status: st.status,
        closedDate: day(st.closedDate),
        openTxnId: open?.id ?? null,
        closeTxnId: close?.id ?? null,
        note: v.note,
      };
      if (depositId) return tx.finDeposit.update({ where: { id: depositId }, data, select: { id: true } });
      return tx.finDeposit.create({ data: { ...data, createdById: session.user.id }, select: { id: true } });
    })
    .catch(rethrowUnique);
  revalidatePath("/finance", "layout");
  return saved;
}

/** Ghép giao dịch "Tất toán tiền gửi" chưa ghép vào khoản Đang giữ → Đã tất toán (ngày = ngày giao dịch; lãi = tiền tất toán − gốc nếu đang 0). */
export async function linkFinDepositClose(depositId: unknown, bankTxnId: unknown): Promise<void> {
  await requireFinanceManage();
  const dId = parseFinanceInput(idSchema, depositId);
  const tId = parseFinanceInput(idSchema, bankTxnId);
  await db
    .$transaction(async (tx) => {
      const d = await tx.finDeposit.findUnique({ where: { id: dId }, select: { id: true, closeTxnId: true, openTxnId: true, principal: true, interestReceived: true } });
      if (!d) throw new ActionError(DEPOSIT_MSG.notFound);
      if (d.closeTxnId) throw new ActionError(DEPOSIT_MSG.alreadyClosed);
      if (d.openTxnId === tId) throw new ActionError(DEPOSIT_MSG.sameTxn);
      const t = await txnFor(tx, tId, "IN", null);
      const principal = d.principal == null ? null : Number(d.principal);
      const interest = Number(d.interestReceived) > 0 ? Number(d.interestReceived) : closeInterestOf(t.amount, principal, null);
      await tx.finDeposit.update({ where: { id: d.id }, data: { status: "CLOSED", closedDate: day(t.date), closeTxnId: t.id, interestReceived: interest } });
    })
    .catch(rethrowUnique);
  revalidatePath("/finance", "layout");
}
