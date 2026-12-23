import { NextResponse } from "next/server";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { getActiveRouteSession } from "@/lib/require-auth";
import { API_MSG } from "@/lib/tasks/task-api-model";
import { brandSalesTemplateFor } from "@/lib/crm/brand-sales-target-server";
import { TARGET_TEMPLATE_FILE } from "@/lib/crm/brand-sales-target-model";

// GET /api/v1/brands/<id>/sales-targets/template (OGS-213) — file mẫu mục tiêu GMV / NMV (.xlsx): hàng tiêu đề "Chỉ tiêu | Tháng 1 … Tháng
// 12 | Tổng năm" + 2 dòng Target GMV / Target NMV, ô số để trống. Cùng quyền xem với tab (Finance / People → 403, Nhãn ngoài phạm vi → 404).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const noStore = { "Cache-Control": "no-store" } as const;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const session = await getActiveRouteSession();
    if (!session) return NextResponse.json({ error: API_MSG.unauthorized }, { status: 401, headers: noStore });
    const bytes = await brandSalesTemplateFor(session, (await params).id);
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...noStore,
        "content-disposition": `attachment; filename="${TARGET_TEMPLATE_FILE}"`,
        "x-content-type-options": "nosniff",
        "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    });
  } catch (err) {
    if (err instanceof ActionError) {
      const own = (err as { httpStatus?: unknown }).httpStatus;
      return NextResponse.json({ error: actionErrorMessage(err, err.message) }, { status: typeof own === "number" ? own : 400, headers: noStore });
    }
    console.error("[sales-target-template]", err);
    return NextResponse.json({ error: API_MSG.serverError }, { status: 500, headers: noStore });
  }
}
