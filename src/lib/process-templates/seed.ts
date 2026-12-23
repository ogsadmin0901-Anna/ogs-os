import { Prisma, type PrismaClient } from "@prisma/client";
import { PROCESS_TEMPLATE_SEEDS, type SeedTemplate } from "@/lib/process-templates/seed-data";

// Nạp mẫu quy trình (OGS-67) — chạy lại nhiều lần không tạo trùng: mẫu upsert theo TÊN, phiên bản theo (mẫu, số phiên bản); phiên bản
// đã có thì bỏ qua (không sửa). Gọi từ prisma/seed.ts (dev) và 1 lần / lần khởi động server khi mở hộp "Áp mẫu quy trình"
// (src/lib/process-templates/apply-server.ts) — bản phát hành không chạy prisma/seed.ts.

export interface ProcessTemplateSeedResult {
  templates: number;
  versions: number;
}

/** Service Category đang dùng có tên chứa `match` (space CRM, thứ tự danh mục) — không có → null. */
async function findCategoryId(db: PrismaClient, match: string | null): Promise<string | null> {
  if (!match) return null;
  const row = await db.crmServiceCategory.findFirst({
    where: { active: true, name: { contains: match, mode: "insensitive" }, space: { type: "CRM" } },
    orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  return row?.id ?? null;
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

async function seedOne(db: PrismaClient, def: SeedTemplate): Promise<ProcessTemplateSeedResult> {
  const result = { templates: 0, versions: 0 };
  let template = await db.processTemplate.findUnique({ where: { name: def.name }, select: { id: true, serviceCategoryId: true } });
  if (!template) {
    template = await db.processTemplate.upsert({
      where: { name: def.name },
      create: { name: def.name, description: def.description, serviceCategoryId: await findCategoryId(db, def.serviceCategoryMatch) },
      update: {},
      select: { id: true, serviceCategoryId: true },
    });
    result.templates = 1;
  } else if (!template.serviceCategoryId) {
    // Danh mục nạp sau mẫu (US này không nạp 8 giá trị) → lần chạy sau gắn vào giá trị "UGC" nếu đã có.
    const categoryId = await findCategoryId(db, def.serviceCategoryMatch);
    if (categoryId) await db.processTemplate.updateMany({ where: { id: template.id, serviceCategoryId: null }, data: { serviceCategoryId: categoryId } });
  }

  const key = { templateId_version: { templateId: template.id, version: def.version } };
  if (await db.processTemplateVersion.findUnique({ where: key, select: { id: true } })) return result;
  try {
    await db.processTemplateVersion.create({
      data: {
        templateId: template.id,
        version: def.version,
        loadedBy: def.loadedBy ?? null,
        note: def.note ?? null,
        steps: {
          create: def.steps.map((s, i) => ({
            stepKey: s.stepKey,
            title: s.title,
            groupName: s.groupName,
            order: i + 1,
            offsetDays: s.offsetDays,
            picRole: s.picRole,
            description: s.description,
            // OGS-215 — trường checklist E-com (mẫu cũ để trống / mặc định).
            cycle: s.cycle ?? null,
            dueCode: s.dueCode ?? null,
            dueOffset: s.dueOffset ?? 0,
            ...(s.dueTime ? { dueTime: s.dueTime } : {}),
            platform: s.platform ?? null,
            opsGroup: s.opsGroup ?? null,
            parentStepKey: s.parentStepKey ?? null,
          })),
        },
      },
    });
    result.versions = 1;
  } catch (err) {
    // 2 lượt chạy cùng lúc: lượt sau gặp unique (mẫu, phiên bản) → bỏ qua.
    if (!isUniqueViolation(err)) throw err;
  }
  return result;
}

export async function seedProcessTemplates(db: PrismaClient): Promise<ProcessTemplateSeedResult> {
  const total = { templates: 0, versions: 0 };
  for (const def of PROCESS_TEMPLATE_SEEDS) {
    const r = await seedOne(db, def);
    total.templates += r.templates;
    total.versions += r.versions;
  }
  return total;
}
