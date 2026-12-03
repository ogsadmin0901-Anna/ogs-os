import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId, assertOwnedSpaceAccess, type AuthzSession } from "@/lib/authz";
import { TEST_CASE_TYPES, entityObjectKey, handleUpload } from "@/lib/upload-route";

// Upload file (bảng tính / tài liệu) cho 1 test case → R2 (form: file + testCaseId). Key: test-cases/<testCaseId>-<ms>-<tên>.
const TEST_CASE_DENIED = "Test case không tồn tại hoặc bạn không có quyền tải file lên";

/**
 * Quyền sửa test case = sửa được test case trong space của nó (của mình — tạo / được giao — hoặc quyền "của người khác"). Test case không thuộc space nào (tạo từ /test-cases/new) → mọi người
 * dùng đang hoạt động (getActiveRouteSession đã kiểm), cùng luật với assertTestCaseWritable (actions/test-cases.ts).
 */
async function authorizeTestCase(session: AuthzSession, rawId: string): Promise<string> {
  const testCase = await db.testCase.findUnique({
    where: { id: assertId(rawId, "Mã test case") },
    select: { id: true, spaceId: true, createdById: true, assigneeId: true },
  });
  if (!testCase) throw new ActionError(TEST_CASE_DENIED);
  if (testCase.spaceId) {
    try {
      await assertOwnedSpaceAccess(session, testCase.spaceId, "edit", [testCase.createdById, testCase.assigneeId]);
    } catch (err) {
      if (err instanceof ActionError) throw new ActionError(TEST_CASE_DENIED);
      throw err;
    }
  }
  return testCase.id;
}

export async function POST(req: NextRequest) {
  return handleUpload(req, {
    entityField: "testCaseId",
    authorize: authorizeTestCase,
    objectKey: entityObjectKey("testCase"),
    allowedTypes: TEST_CASE_TYPES,
  });
}
