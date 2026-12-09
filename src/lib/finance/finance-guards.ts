import "server-only";
import type { Prisma } from "@prisma/client";
import { ActionError } from "@/lib/action-error";
import { FIN_MSG } from "@/lib/finance/finance-model";

// Kiểm tham chiếu cho action Finance (OGS-69) — chạy TRONG giao dịch ghi. Server-only.

type Tx = Prisma.TransactionClient;

export interface LockedBank {
  id: string;
  direction: string;
  amount: number;
}

/** Khoá dòng BNK tới hết giao dịch (2 người nối cùng 1 BNK cùng lúc thì người sau đợi) rồi đọc. Không có → ActionError. */
export async function lockBank(tx: Tx, id: string): Promise<LockedBank> {
  const rows = await tx.$queryRaw<{ id: string; direction: string; amount: Prisma.Decimal }[]>`
    SELECT "id", "direction", "amount" FROM "fin_bank_txn" WHERE "id" = ${id} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new ActionError("Không tìm thấy giao dịch ngân hàng");
  return { id: row.id, direction: row.direction, amount: Number(row.amount) };
}

/** Tổng tiền các chặng đang nối BNK (bỏ chặng `exceptLegId` — chặng đang sửa). */
export async function legSumOnBank(tx: Tx, bankId: string, exceptLegId?: string): Promise<number> {
  const agg = await tx.finInvoiceLeg.aggregate({
    where: { bankTransactionId: bankId, ...(exceptLegId ? { id: { not: exceptLegId } } : {}) },
    _sum: { amount: true },
  });
  return Number(agg._sum.amount ?? 0);
}

/** Chặng nối BNK: BNK chiều Vào, tổng các chặng nối vào (kể cả chặng này) ≤ số tiền BNK. */
export async function assertLegBank(tx: Tx, bankId: string, amount: number, exceptLegId?: string): Promise<void> {
  const bank = await lockBank(tx, bankId);
  if (bank.direction !== "IN") throw new ActionError(FIN_MSG.bankMustBeIn);
  if ((await legSumOnBank(tx, bankId, exceptLegId)) + amount > bank.amount) throw new ActionError(FIN_MSG.bankOverLinked);
}

/** Khoản chi nối BNK: BNK chiều Ra. */
export async function assertExpenseBank(tx: Tx, bankId: string): Promise<void> {
  const bank = await lockBank(tx, bankId);
  if (bank.direction !== "OUT") throw new ActionError(FIN_MSG.bankMustBeOut);
}

