"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { z } from "zod";
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { r2, R2_BUCKET } from "@/lib/r2";
import { uploadedFileKey } from "@/lib/upload-route";
import { ActionError } from "@/lib/action-error";
import { parseInput } from "@/lib/validations/goal";
import type { Prisma } from "@prisma/client";
import { assertId, assertOwnedSpaceAccess, assertSpaceAccess, assertSpaceMemberUser, isId, type AccessLevel } from "@/lib/authz";
import { readableQmsWhere } from "@/lib/qms-access";

// Test case QMS. Đọc (readableQmsWhere): test case thuộc space → thành viên space đó / ADMIN; không thuộc space nào (tạo
// từ trang /test-cases) → mọi người đã đăng nhập. Lọc theo space → phải đọc được space đó.
// Ghi: test case gắn space → quyền space ("create" tạo, "edit" sửa / ghi lần test / gắn file, "delete" xoá — "của mình"
// khi mình tạo / được giao, không thì cần quyền "của người khác"), người được giao phải là thành viên space; test case không gắn space → chỉ cần đăng nhập như trước. Không đưa test case ra khỏi space.

const TEST_CASE_NOT_FOUND = "Test case không tồn tại";
const TEST_CASE_LEAVE_SPACE = "Không thể đưa test case ra khỏi space — chỉ chuyển được sang space khác";

/** Người được giao: thuộc space → thành viên space đó (hoặc ADMIN); không thuộc space → chỉ cần id hợp lệ. */
async function testCaseAssignee(spaceId: string | null, assigneeId: string | null | undefined): Promise<string | null> {
  if (!assigneeId) return null;
  return spaceId ? assertSpaceMemberUser(spaceId, assigneeId, "Người được giao") : assertId(assigneeId, "Người được giao");
}

/** Sửa / xoá: quyền "của người khác", hoặc "của mình" khi người gọi tạo / được giao test case. */
async function assertTestCaseWritable(session: AuthSession, testCaseId: unknown, level: AccessLevel) {
  const id = assertId(testCaseId, "Mã test case");
  const testCase = await db.testCase.findUnique({
    where: { id },
    select: { id: true, spaceId: true, fileUrl: true, createdById: true, assigneeId: true },
  });
  if (!testCase) throw new ActionError(TEST_CASE_NOT_FOUND);
  if (testCase.spaceId) {
    await assertOwnedSpaceAccess(session, testCase.spaceId, level, [testCase.createdById, testCase.assigneeId]);
  }
  return testCase;
}

const createTestCaseSchema = z.object({
  title: z.string().min(1, "Title is required").max(200),
  description: z.string().optional(),
  spaceId: z.string().optional().nullable(),
  productId: z.string().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
  status: z.enum(["PENDING", "ROLLBACK", "DONE"]).optional(),
});

export async function createTestCase(data: z.infer<typeof createTestCaseSchema>) {
  const session = await requireAuth();

  const validated = parseInput(createTestCaseSchema, data);
  const spaceId = validated.spaceId ? await assertSpaceAccess(session, validated.spaceId, "create") : null;

  const testCase = await db.testCase.create({
    data: {
      title: validated.title,
      description: validated.description,
      status: validated.status,
      spaceId,
      productId: validated.productId ? assertId(validated.productId, "Sản phẩm") : null,
      assigneeId: await testCaseAssignee(spaceId, validated.assigneeId),
      createdById: session.user.id,
    },
  });

  revalidatePath("/test-cases");
  return testCase;
}

export async function updateTestCase(id: string, data: Record<string, unknown>) {
  const session = await requireAuth();

  const validated = parseInput(createTestCaseSchema.partial(), data);
  const existing = await assertTestCaseWritable(session, id, "edit");
  // Chuyển test case sang space khác → cần quyền tạo ở space đích. Bỏ space ("" / null) → từ chối.
  if (validated.spaceId !== undefined && !validated.spaceId && existing.spaceId) throw new ActionError(TEST_CASE_LEAVE_SPACE);
  const nextSpaceId = validated.spaceId
    ? validated.spaceId === existing.spaceId
      ? existing.spaceId
      : await assertSpaceAccess(session, validated.spaceId, "create")
    : existing.spaceId;
  const assigneeId = validated.assigneeId !== undefined ? await testCaseAssignee(nextSpaceId, validated.assigneeId) : undefined;

  // Block moving to DONE or ROLLBACK without a test file
  if (validated.status === "DONE" || validated.status === "ROLLBACK") {
    if (!existing.fileUrl) {
      throw new ActionError("Cannot change status without an Excel test file. Please upload the test file first.");
    }
  }

  const testCase = await db.testCase.update({
    where: { id: existing.id },
    data: {
      ...(validated.title !== undefined && { title: validated.title }),
      ...(validated.description !== undefined && { description: validated.description }),
      ...(validated.status !== undefined && { status: validated.status }),
      ...(nextSpaceId !== existing.spaceId && { spaceId: nextSpaceId }),
      ...(validated.productId !== undefined && { productId: validated.productId ? assertId(validated.productId, "Sản phẩm") : null }),
      ...(assigneeId !== undefined && { assigneeId }),
    },
  });

  revalidatePath("/test-cases");
  revalidatePath(`/test-cases/${id}`);
  return testCase;
}

export async function deleteTestCase(id: string) {
  const session = await requireAuth();
  const tc = await assertTestCaseWritable(session, id, "delete");

  // Xoá file R2 — chỉ object đã tải lên cho ĐÚNG test case này (key suy từ URL, không tin cột fileKey cũ).
  const ownedKey = uploadedFileKey("testCase", tc.id, tc.fileUrl);
  if (ownedKey) {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: ownedKey })).catch(() => {});
  }

  await db.testCase.delete({ where: { id: tc.id } });
  revalidatePath("/test-cases");
}

export async function getTestCases(filters?: {
  spaceId?: string;
  status?: string;
  search?: string;
}) {
  const session = await requireAuth();

  const where: Prisma.TestCaseWhereInput = {};
  if (filters?.spaceId) where.spaceId = await assertSpaceAccess(session, filters.spaceId, "read");
  if (filters?.status) {
    if (filters.status !== "PENDING" && filters.status !== "ROLLBACK" && filters.status !== "DONE") {
      throw new ActionError("Trạng thái không hợp lệ");
    }
    where.status = filters.status;
  }
  if (filters?.search) {
    if (typeof filters.search !== "string" || filters.search.length > 200) throw new ActionError("Từ khoá không hợp lệ");
    where.title = { contains: filters.search, mode: "insensitive" };
  }

  return db.testCase.findMany({
    where: { AND: [readableQmsWhere(session), where] },
    include: {
      product: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      rounds: { orderBy: { roundNumber: "desc" }, take: 1 },
      _count: { select: { rounds: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

/** Test case người gọi xem được; không có / không xem được → null (trang notFound). */
export async function getTestCase(id: string) {
  const session = await requireAuth();
  if (!isId(id)) return null;

  return db.testCase.findFirst({
    where: { AND: [{ id }, readableQmsWhere(session)] },
    include: {
      product: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true, avatarUrl: true } },
      rounds: {
        include: { tester: { select: { id: true, name: true } } },
        orderBy: { roundNumber: "desc" },
      },
    },
  });
}

export async function createTestRound(data: {
  testCaseId: string;
  result: "PASS" | "FAIL";
  notes?: string;
}) {
  const session = await requireAuth();

  // (Bỏ ràng buộc bắt buộc có file Excel mới được ghi nhận — test case mô tả tay vẫn ghi
  //  lần test bình thường; file là tuỳ chọn. Trước đây throw gây lỗi khó hiểu khi "No file".)
  const tc = await assertTestCaseWritable(session, data?.testCaseId, "edit");
  if (data.result !== "PASS" && data.result !== "FAIL") throw new ActionError("Kết quả test không hợp lệ");
  if (data.notes !== undefined && (typeof data.notes !== "string" || data.notes.length > 10_000)) {
    throw new ActionError("Ghi chú không hợp lệ");
  }

  const lastRound = await db.testRound.findFirst({
    where: { testCaseId: tc.id },
    orderBy: { roundNumber: "desc" },
  });
  const roundNumber = (lastRound?.roundNumber ?? 0) + 1;

  const round = await db.testRound.create({
    data: {
      testCaseId: tc.id,
      roundNumber,
      result: data.result,
      notes: data.notes,
      testerId: session.user.id,
    },
  });

  // Auto-update test case status based on result
  if (data.result === "PASS") {
    await db.testCase.update({
      where: { id: tc.id },
      data: { status: "DONE" },
    });
  } else if (data.result === "FAIL") {
    await db.testCase.update({
      where: { id: tc.id },
      data: { status: "ROLLBACK" },
    });
  }

  revalidatePath(`/test-cases/${tc.id}`);
  revalidatePath("/test-cases");
  return round;
}

// File của test case: tải lên qua /api/upload-testcase (kiểm loại / dung lượng / quyền) rồi gắn bằng attachFileToTestCase.
// (Đã bỏ getTestCaseUploadUrl / getSaveUrl: presign URL tải lên R2 tuỳ ý, bỏ qua kiểm tra của route upload; không còn ai gọi.)

export async function attachFileToTestCase(id: string, fileKey: string, fileUrl: string) {
  const session = await requireAuth();
  const existing = await assertTestCaseWritable(session, id, "edit");
  // Chỉ nhận file /api/upload-testcase đã tải lên cho ĐÚNG test case này; key lấy từ URL đã kiểm, không tin key client.
  const key = uploadedFileKey("testCase", existing.id, fileUrl);
  if (!key || (fileKey && fileKey !== key)) throw new ActionError("File không hợp lệ");

  // Xoá file cũ trên R2 — chỉ khi nó là object đã tải lên cho ĐÚNG test case này (key suy từ URL đã lưu; fileKey cũ
  // có thể do client gửi trước đây → không bao giờ dùng để xoá).
  const oldKey = uploadedFileKey("testCase", existing.id, existing.fileUrl);
  if (oldKey && oldKey !== key) {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: oldKey })).catch(() => {});
  }

  const testCase = await db.testCase.update({
    where: { id: existing.id },
    data: { fileUrl: fileUrl as string, fileKey: key },
  });

  revalidatePath(`/test-cases/${existing.id}`);
  revalidatePath("/test-cases");
  return testCase;
}
