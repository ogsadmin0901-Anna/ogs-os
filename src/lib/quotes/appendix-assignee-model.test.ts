import { test } from "node:test";
import assert from "node:assert/strict";
import { APPENDIX_ASSIGNEE_ORDER, appendixAssigneeWhere } from "@/lib/quotes/appendix-assignee-model";
import { humanUserWhere } from "@/lib/system-users";

test("người làm Soạn phụ lục (OGS-218): vai Finance V6.3 (cột hoặc role v63_fin), người thật, chưa khoá, không bot", () => {
  assert.deepEqual(appendixAssigneeWhere(), {
    AND: [
      humanUserWhere(),
      { locked: false, accountStatus: { not: "LOCKED" }, agentTokens: { none: {} } },
      { OR: [{ v63Role: "fin" }, { roleAssignments: { some: { role: { key: "v63_fin" } } } }] },
    ],
  });
});

test("nhiều Finance → tài khoản tạo sớm nhất (id phá hoà)", () => {
  assert.deepEqual(APPENDIX_ASSIGNEE_ORDER, [{ createdAt: "asc" }, { id: "asc" }]);
});
