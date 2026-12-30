"use server";

import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { FIN_MSG } from "@/lib/finance/finance-model";
import { loadBankMatchSuggestions } from "@/lib/finance/finance-queries";
import type { MatchSuggestion } from "@/lib/finance/bank-tab-model";

// OGS-404 — gợi ý khớp cho drawer "Kiểm tra" (sub-tab Đối soát của tab Ngân hàng & Đối soát). CHỈ đọc: không tạo dòng khớp — người có
// finance.manage bấm "Xác nhận" mới gọi createFinBankMatch (actions/finance-bank.ts). Loader tự kiểm finance.recon.view trước khi đọc.

export async function getBankMatchSuggestions(bankId: string): Promise<MatchSuggestion[]> {
  if (!isId(bankId)) throw new ActionError(FIN_MSG.notFound);
  return loadBankMatchSuggestions(bankId);
}
