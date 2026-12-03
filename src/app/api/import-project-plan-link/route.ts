import { NextResponse, type NextRequest } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { ActionError } from "@/lib/action-error";
import { r2, R2_BUCKET, R2_PUBLIC_URL } from "@/lib/r2";
import { getActiveRouteSession } from "@/lib/require-auth";
import { rateLimit } from "@/lib/rate-limit";
import { ATTACHMENT_TYPES, displayFileName, entityObjectKey, keySafeFileName, rfc5987 } from "@/lib/upload-route";
import { PLAN_FILE_MAX_BYTES, PlanFileError, xlsxToText } from "@/lib/projects/plan-file";
import { exportFileName, googleSheetExportUrl, PLAN_LINK_MAX_LENGTH } from "@/lib/projects/plan-link";
import { storePlanFile } from "@/lib/projects/plan-file-store";
import { assertCanEditProject } from "@/lib/projects/project-access";

// Lấy File plan từ link Google Sheets (JSON: projectId + url). Quyền sửa dự án. Server tự dựng link tải .xlsx từ id bảng tính
// (chỉ gọi docs.google.com), tải tối đa 10 MB, đọc ra chữ như file tải lên rồi lưu R2 + DB (storePlanFile) — bản chụp lúc bấm,
// không tự cập nhật. Bảng tính phải để "Bất kỳ ai có đường liên kết đều xem được". `?replan=1` như /api/upload-project-plan-file.

const XLSX_MIME = ATTACHMENT_TYPES.xlsx;
const IMPORT_RATE_LIMIT = 10;
const IMPORT_RATE_WINDOW_SECONDS = 60;
const FETCH_TIMEOUT_MS = 30_000;
const MAX_MB = Math.round(PLAN_FILE_MAX_BYTES / (1024 * 1024));
const NOT_PUBLIC = "Bảng tính chưa mở công khai — trong Google Sheets bấm Chia sẻ → “Bất kỳ ai có đường liên kết” rồi thử lại";

const bodySchema = z.strictObject({
  projectId: z.string().trim().min(1).max(40),
  url: z.string().trim().min(1).max(PLAN_LINK_MAX_LENGTH),
});

const json = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Đọc body tối đa `limit` byte; vượt → ActionError. */
async function readLimited(res: Response, limit: number): Promise<Buffer> {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      throw new ActionError(`Bảng tính quá lớn (tối đa ${MAX_MB}MB)`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Tải bảng tính dạng .xlsx từ Google; lỗi → ActionError câu dễ hiểu. */
async function downloadSheet(exportUrl: string): Promise<{ buffer: Buffer; fileName: string }> {
  let res: Response;
  try {
    res = await fetch(exportUrl, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (err) {
    console.error("[import-project-plan-link] tải từ Google lỗi:", err);
    throw new ActionError("Không tải được bảng tính từ Google — thử lại sau");
  }
  if (res.status === 404) throw new ActionError("Không tìm thấy bảng tính — kiểm tra lại link");
  if (res.status === 401 || res.status === 403) throw new ActionError(NOT_PUBLIC);
  if (!res.ok) throw new ActionError(`Google báo lỗi (mã ${res.status}) — thử lại sau`);
  // Bảng tính riêng tư: Google chuyển sang trang đăng nhập (HTML) thay vì trả file.
  const finalHost = res.url ? new URL(res.url).hostname : "";
  if (finalHost === "accounts.google.com" || (res.headers.get("content-type") ?? "").includes("text/html")) {
    await res.body?.cancel().catch(() => {});
    throw new ActionError(NOT_PUBLIC);
  }
  if (Number(res.headers.get("content-length") ?? 0) > PLAN_FILE_MAX_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw new ActionError(`Bảng tính quá lớn (tối đa ${MAX_MB}MB)`);
  }
  const buffer = await readLimited(res, PLAN_FILE_MAX_BYTES);
  if (buffer.length === 0) throw new ActionError("Bảng tính rỗng");
  return { buffer, fileName: displayFileName(exportFileName(res.headers.get("content-disposition"))) };
}

export async function POST(req: NextRequest) {
  const session = await getActiveRouteSession();
  if (!session) return json("Unauthorized", 401);
  const { success } = await rateLimit(`ratelimit:plan-link:${session.user.id}`, IMPORT_RATE_LIMIT, IMPORT_RATE_WINDOW_SECONDS);
  if (!success) return json("Bạn lấy file quá nhanh, vui lòng thử lại sau", 429);

  const parsedBody = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsedBody.success) return json("Dữ liệu không hợp lệ", 400);
  const { projectId, url } = parsedBody.data;
  const replan = req.nextUrl.searchParams.get("replan") === "1";
  try {
    await assertCanEditProject(session, projectId);
  } catch (err) {
    if (err instanceof ActionError) return json(err.message, 403);
    throw err;
  }
  const exportUrl = googleSheetExportUrl(url);
  if (!exportUrl) return json("Link không phải Google Sheets — dán link dạng docs.google.com/spreadsheets/…", 400);

  let buffer: Buffer;
  let fileName: string;
  let parsed: ReturnType<typeof xlsxToText>;
  try {
    ({ buffer, fileName } = await downloadSheet(exportUrl));
    parsed = xlsxToText(buffer);
  } catch (err) {
    if (err instanceof ActionError || err instanceof PlanFileError) return json(err.message, 400);
    console.error("[import-project-plan-link] đọc bảng tính lỗi:", err);
    return json("Không đọc được bảng tính này — kiểm tra lại rồi thử lại", 400);
  }

  const safeName = keySafeFileName(fileName, "xlsx");
  const key = entityObjectKey("project")(projectId, safeName);
  try {
    await r2.send(
      new PutObjectCommand({
        Bucket: R2_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: XLSX_MIME,
        ContentDisposition: `attachment; filename="${safeName}"; filename*=UTF-8''${rfc5987(fileName)}`,
      }),
    );
  } catch (err) {
    console.error("[import-project-plan-link] R2 PutObject thất bại:", key, err);
    return json("Không lưu được file lên kho lưu trữ, vui lòng thử lại sau", 502);
  }

  try {
    const file = { fileName, fileUrl: `${R2_PUBLIC_URL}/${key}`, fileSize: buffer.length, sourceUrl: url };
    const { replanDenied } = await storePlanFile(session, projectId, file, parsed, replan);
    return NextResponse.json({ fileName, replanDenied });
  } catch (err) {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })).catch(() => {});
    if (err instanceof ActionError) return json(err.message, 403);
    console.error("[import-project-plan-link] lưu File plan lỗi:", key, err);
    return json("Không lưu được File plan, vui lòng thử lại", 500);
  }
}
