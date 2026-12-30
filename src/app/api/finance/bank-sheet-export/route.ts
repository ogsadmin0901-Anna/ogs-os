import type { NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { getActiveRouteSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { canUseFinanceBankSheet } from "@/lib/finance/finance-access";
import { loadBankFoExport } from "@/lib/finance/finance-export";
import { foExportFileName, foExportWorkbook } from "@/lib/finance/bank-fo-export";
import { isMonthKey } from "@/lib/finance/period-lock";

// OGS-395 — "Xuất Excel (FO)" ở tab Giao dịch NH + tab Đối soát: GET /api/finance/bank-sheet-export?month=YYYY-MM | all.
// File .xlsx 2 sheet "05 Bank Transactions" + "06 Bank Reconciliation" giữ công thức (src/lib/finance/bank-fo-export.ts).
// Máy chủ tự kiểm quyền riêng finance.bank.sheet MỖI lần (CEO, Finance; Kế toán không): chưa đăng nhập → 401, không có quyền → 403.
// Tháng sai dạng → 400. Không ghi dữ liệu ngân hàng vào log.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const plain = (body: string, status: number) => new Response(body, { status, headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: NextRequest) {
  const session = await getActiveRouteSession();
  if (!session) return plain("Unauthorized", 401);
  if (!(await canUseFinanceBankSheet(session.user.id))) return plain("Forbidden", 403);

  const raw = req.nextUrl.searchParams.get("month") ?? "all";
  if (raw !== "all" && !isMonthKey(raw)) return plain("Bad month", 400);
  const month = raw === "all" ? null : raw;

  let data;
  try {
    data = await loadBankFoExport(month);
  } catch (err) {
    if (err instanceof ActionError) return plain("Forbidden", 403);
    throw err;
  }
  const t = await getTranslations("components.finance.bankSheet");
  const body = await foExportWorkbook(data, month ? t("export.fileKy", { month }) : t("export.fileToanBo"));
  return new Response(body, {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="${foExportFileName(month)}"`,
      "x-content-type-options": "nosniff",
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
  });
}
