import { test } from "node:test";
import assert from "node:assert/strict";
import { APPENDIX_ASSIGNEE_ORDER, appendixAssigneeWhere } from "@/lib/quotes/appendix-assignee-model";
import { humanUserWhere } from "@/lib/system-users";

test("người làm Soạn phụ lục (OGS-218): vai Finance V6.3 (cột hoặc role v63_fin), người thật, chưa khoá, không bot", () => {
  assert.deepEqual(appendixAssigneeWhere(), {
    AND: [
      humanUserWhere(),
      { locked: false, accountStatus: { not: "LOCKED" }, agentTokens: { none: {} } },
      // OGS-226: vai gộp Tài chính & Nhân sự cũng nhận việc như Finance.
      {
        OR: [
          { v63Role: { in: ["fin", "finppl"] } },
          { v63Roles: { hasSome: ["fin", "finppl"] } },
          { roleAssignments: { some: { role: { key: { in: ["v63_fin", "v63_finppl"] } } } } },
        ],
      },
    ],
  });
});

test("nhiều Finance → tài khoản tạo sớm nhất (id phá hoà)", () => {
  assert.deepEqual(APPENDIX_ASSIGNEE_ORDER, [{ createdAt: "asc" }, { id: "asc" }]);
});
