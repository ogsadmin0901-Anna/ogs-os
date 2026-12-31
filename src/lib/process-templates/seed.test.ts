import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { seedProcessTemplates } from "./seed";
import { createTemplateVersion } from "./template-version-server";
import { PROCESS_TEMPLATE_SEEDS } from "./seed-data";
import { ECOM_LAUNCH_TEMPLATE_NAME, ECOM_OPS_TEMPLATE_NAME } from "@/lib/ecom-ops/ecom-ops-model";
import { currentVersionOf, releaseNoticeOf } from "./template-edit-model";

// OGS-429 — nạp mẫu bằng code trên DB giả trong bộ nhớ (đủ các lệnh Prisma seed.ts / template-version-server.ts dùng): bản code nhận theo
// MÃ, số phiên bản = lớn nhất + 1, mẫu đã có bản sửa trên màn hình → bản code mới "chờ áp", DB cũ (đã ghi mã bằng file SQL) không nạp lại.

interface Version {
  id: string;
  templateId: string;
  version: number;
  source: string;
  codeKey: string | null;
  pending: boolean;
  editedById: string | null;
  appliedFromId: string | null;
  note: string | null;
  steps: { stepKey: string; title: string; description: string | null; enabled: boolean }[];
}

function fakeDb() {
  const templates: { id: string; name: string; serviceCategoryId: string | null }[] = [];
  const versions: Version[] = [];
  let seq = 0;
  let chain: Promise<void> = Promise.resolve();
  const id = () => `id${++seq}`;
  const match = (v: Version, where: Record<string, unknown>) => Object.entries(where).every(([k, val]) => (v as unknown as Record<string, unknown>)[k] === val);
  const client = {
    templates,
    versions,
    crmServiceCategory: { findFirst: async () => null },
    processTemplate: {
      findUnique: async ({ where }: { where: { name: string } }) => templates.find((t) => t.name === where.name) ?? null,
      upsert: async ({ where, create }: { where: { name: string }; create: { name: string; serviceCategoryId: string | null } }) => {
        const found = templates.find((t) => t.name === where.name);
        if (found) return found;
        const row = { id: id(), name: create.name, serviceCategoryId: create.serviceCategoryId };
        templates.push(row);
        return row;
      },
      updateMany: async () => ({ count: 0 }),
    },
    processTemplateVersion: {
      findUnique: async ({ where }: { where: { codeKey?: string } }) => versions.find((v) => where.codeKey !== undefined && v.codeKey === where.codeKey) ?? null,
      findFirst: async ({ where }: { where: Record<string, unknown> }) => versions.find((v) => match(v, where)) ?? null,
      count: async ({ where }: { where: Record<string, unknown> }) => versions.filter((v) => match(v, where)).length,
      aggregate: async ({ where }: { where: { templateId: string } }) => {
        const nums = versions.filter((v) => v.templateId === where.templateId).map((v) => v.version);
        return { _max: { version: nums.length ? Math.max(...nums) : null } };
      },
      create: async ({ data }: { data: Omit<Version, "id" | "steps"> & { steps: { create: Version["steps"] } } }) => {
        if (versions.some((v) => v.templateId === data.templateId && v.version === data.version)) throw new Error("trùng số phiên bản");
        const row: Version = { ...data, id: id(), steps: data.steps.create };
        versions.push(row);
        return { id: row.id, version: row.version, pending: row.pending };
      },
    },
    $queryRaw: async () => [{ ok: 1 }],
    // Giao dịch chạy lần lượt — như khoá pg_advisory_xact_lock theo mẫu trong template-version-server.ts.
    $transaction: <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const run = chain.then(() => fn(client));
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return client;
}

const asDb = (c: ReturnType<typeof fakeDb>) => c as unknown as PrismaClient;
const ofTemplate = (c: ReturnType<typeof fakeDb>, name: string) => {
  const t = c.templates.find((x) => x.name === name)!;
  return c.versions.filter((v) => v.templateId === t.id).sort((a, b) => a.version - b.version);
};

test("DB trống: nạp đủ mọi bản code, Vận hành có v1, v2, v3 (nguồn code), v3 là bản đang dùng; chạy lại không thêm gì", async () => {
  const c = fakeDb();
  const r = await seedProcessTemplates(asDb(c));
  assert.equal(r.versions, PROCESS_TEMPLATE_SEEDS.length);
  const ops = ofTemplate(c, ECOM_OPS_TEMPLATE_NAME);
  assert.deepEqual(ops.map((v) => [v.version, v.codeKey, v.source, v.pending]), [
    [1, "ecom-ops@1", "code", false],
    [2, "ecom-ops@2", "code", false],
    [3, "ecom-ops@3", "code", false],
  ]);
  assert.equal(currentVersionOf(ops)?.codeKey, "ecom-ops@3");
  assert.ok(ops[2].steps.find((s) => s.stepKey === "am-issue")!.description!.includes("(trong 4 giờ làm việc)"));
  assert.ok(ops[1].steps.find((s) => s.stepKey === "am-issue")!.description!.includes("(số giờ: chưa xác nhận)"));
  assert.ok(ops.every((v) => v.steps.every((s) => s.enabled)));
  const again = await seedProcessTemplates(asDb(c));
  assert.equal(again.versions, 0);
  assert.equal(c.versions.length, PROCESS_TEMPLATE_SEEDS.length);
});

/** DB đang chạy trước OGS-429 (đã chạy file SQL ogs429 — các bản cũ có mã), chưa có bản 3. */
async function prodLikeDb() {
  const c = fakeDb();
  for (const def of PROCESS_TEMPLATE_SEEDS.filter((d) => d.codeKey !== "ecom-ops@3")) {
    const t = await c.processTemplate.upsert({ where: { name: def.name }, create: { name: def.name, serviceCategoryId: null } });
    c.versions.push({
      id: `old-${def.codeKey}`,
      templateId: t.id,
      version: def.version,
      source: "code",
      codeKey: def.codeKey,
      pending: false,
      editedById: null,
      appliedFromId: null,
      note: def.note ?? null,
      steps: def.steps.map((s) => ({ stepKey: s.stepKey, title: s.title, description: s.description, enabled: true })),
    });
  }
  return c;
}

test("AC9: DB có Vận hành v1, v2, Khởi động v1 → không nạp lại bản cũ nào; Vận hành thêm đúng 1 bản (v3, code) và là bản đang dùng", async () => {
  const c = await prodLikeDb();
  const before = c.versions.length;
  const r = await seedProcessTemplates(asDb(c));
  assert.equal(r.versions, 1);
  assert.equal(c.versions.length, before + 1);
  const ops = ofTemplate(c, ECOM_OPS_TEMPLATE_NAME);
  assert.deepEqual(ops.map((v) => v.version), [1, 2, 3]);
  assert.deepEqual([ops[2].codeKey, ops[2].source, ops[2].pending], ["ecom-ops@3", "code", false]);
  assert.equal(currentVersionOf(ops)?.id, ops[2].id);
  assert.equal(ofTemplate(c, ECOM_LAUNCH_TEMPLATE_NAME).length, 1);
});

test("AC5: mẫu đã sửa trên màn hình → bản code mới chỉ 'chờ áp', bản đang dùng vẫn là bản sửa tay, màn sửa báo có bản mới", async () => {
  const c = await prodLikeDb();
  const opsId = c.templates.find((t) => t.name === ECOM_OPS_TEMPLATE_NAME)!.id;
  // CEO lưu trên màn hình trước khi phát hành có bản 3 → bản sửa tay lấy số 3.
  const manual = await createTemplateVersion(asDb(c), { templateId: opsId, steps: [], note: "Đổi tên mục CS", editedById: "ceo1" });
  assert.deepEqual([manual?.version, manual?.pending], [3, false]);
  await seedProcessTemplates(asDb(c));
  const ops = ofTemplate(c, ECOM_OPS_TEMPLATE_NAME);
  const code3 = ops.find((v) => v.codeKey === "ecom-ops@3")!;
  assert.deepEqual([code3.version, code3.pending, code3.source], [4, true, "code"], "bản code không tranh số 3, lấy số tiếp theo, chờ áp");
  assert.equal(currentVersionOf(ops)?.id, manual?.id);
  assert.equal(releaseNoticeOf(ops)?.id, code3.id);
  // CEO bấm "Dùng bản mới từ phát hành" → v5 từ nội dung bản code, ghi người bấm; bấm lần 2 không tạo thêm.
  const applied = await createTemplateVersion(asDb(c), { templateId: opsId, steps: [], note: "Dùng bản mới", editedById: "ceo1", appliedFromId: code3.id });
  assert.equal(applied?.version, 5);
  assert.equal(await createTemplateVersion(asDb(c), { templateId: opsId, steps: [], note: "x", editedById: "ceo1", appliedFromId: code3.id }), null);
  const after = ofTemplate(c, ECOM_OPS_TEMPLATE_NAME);
  assert.equal(currentVersionOf(after)?.id, applied?.id);
  assert.equal(releaseNoticeOf(after), null);
  const v5 = after.find((v) => v.id === applied?.id)!;
  assert.deepEqual([v5.source, v5.editedById, v5.codeKey], ["screen", "ceo1", null]);
  // Không ghi đè / xoá phiên bản cũ.
  assert.deepEqual(after.map((v) => v.version), [1, 2, 3, 4, 5]);
});

test("2 người cùng lưu: người sau được số tiếp theo, không trùng số", async () => {
  const c = await prodLikeDb();
  const opsId = c.templates.find((t) => t.name === ECOM_OPS_TEMPLATE_NAME)!.id;
  const [a, b] = await Promise.all([
    createTemplateVersion(asDb(c), { templateId: opsId, steps: [], note: "A", editedById: "u1" }),
    createTemplateVersion(asDb(c), { templateId: opsId, steps: [], note: "B", editedById: "u2" }),
  ]);
  assert.deepEqual([a?.version, b?.version].sort(), [3, 4]);
});
