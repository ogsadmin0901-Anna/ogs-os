import "server-only";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { readableProjectWhere } from "@/lib/projects/project-access";
import { ensureProcessTemplatesSeeded } from "@/lib/process-templates/apply-server";
import { templateGrowthSource, type GrowthSource } from "@/lib/crm/growth-source-model";
import type { ClientRow } from "@/lib/crm/clients-screen-model";

// OGS-247 — dữ liệu màn "Áp mẫu việc" (W08, Mockup Phần 5) mở từ tab Vận hành thương mại. Server-only, KHÔNG "use server".
//  - Mẫu việc của nguồn: mẫu quy trình đang bật (OGS-67 / OGS-215) có tên bắt đầu bằng tên nguồn ("E-commerce · …") — templateGrowthSource.
//  - Nhãn hàng: nhãn (chưa ẩn) của các khách trong phạm vi vai (`rows` — loadClientRows). Dự án: dự án đã gắn khách đó, cùng space Clients,
//    người xem đọc được (đúng luật applyTemplate: dự án phải là dự án của khách trong Clients và đã gắn khách).
//  - Xem trước / tạo việc dùng lại previewTemplateApplication / applyTemplate (src/actions/process-templates.ts).

export interface ApplyTemplateOption {
  versionId: string;
  name: string;
  version: number;
}

export interface ApplyBrandOption {
  id: string;
  name: string;
  customerId: string;
  customerName: string;
  customerCode: string | null;
}

export interface ApplyProjectOption {
  id: string;
  code: string | null;
  name: string;
  customerId: string;
  /** Nhãn lưu ở PRJ (OGS-218); null = dự án cũ chưa ghi nhãn (hiện với mọi nhãn của khách). */
  brandId: string | null;
}

export interface ApplySetup {
  templates: ApplyTemplateOption[];
  brands: ApplyBrandOption[];
  projects: ApplyProjectOption[];
}

export async function loadApplySetup(session: AuthSession, spaceId: string, rows: readonly ClientRow[], source: GrowthSource): Promise<ApplySetup> {
  await ensureProcessTemplatesSeeded();
  const ids = rows.map((r) => r.id);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const [templates, brands, projects] = await Promise.all([
    db.processTemplate.findMany({
      // OGS-429: bản đang dùng — bỏ bản code "chờ áp".
      where: { isActive: true, versions: { some: { pending: false } } },
      orderBy: { name: "asc" },
      select: { name: true, versions: { where: { pending: false }, orderBy: { version: "desc" }, take: 1, select: { id: true, version: true } } },
    }),
    ids.length === 0
      ? Promise.resolve([])
      : db.customerBrand.findMany({ where: { customerId: { in: ids }, archivedAt: null }, select: { id: true, name: true, customerId: true }, orderBy: { name: "asc" } }),
    ids.length === 0
      ? Promise.resolve([])
      : db.spaceProject.findMany({
          where: { AND: [await readableProjectWhere(session), { spaceId, space: { type: "CRM" } }, { crmCustomerLinks: { some: { customerId: { in: ids } } } }] },
          select: {
            id: true,
            name: true,
            projectCode: true,
            brandId: true,
            crmCustomerLinks: { where: { customerId: { in: ids } }, select: { customerId: true } },
          },
          orderBy: [{ projectCode: "asc" }, { name: "asc" }],
          take: 1000,
        }),
  ]);
  return {
    templates: templates.flatMap((t) => {
      const v = t.versions[0];
      return v && templateGrowthSource(t.name) === source ? [{ versionId: v.id, name: t.name, version: v.version }] : [];
    }),
    brands: brands.map((b) => {
      const c = byId.get(b.customerId)!;
      return { id: b.id, name: b.name, customerId: b.customerId, customerName: c.name, customerCode: c.code };
    }),
    // 1 dự án gắn nhiều khách → 1 dòng mỗi khách (chọn theo nhãn của khách nào thì áp cho khách đó).
    projects: projects.flatMap((p) => p.crmCustomerLinks.map((l) => ({ id: p.id, code: p.projectCode, name: p.name, customerId: l.customerId, brandId: p.brandId }))),
  };
}
