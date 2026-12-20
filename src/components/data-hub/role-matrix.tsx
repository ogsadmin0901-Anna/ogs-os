import { getTranslations } from "next-intl/server";
import type { V63RoleMatrix } from "@/lib/rbac/v63-role-matrix-model";

// Tab "Quyền theo vai trò" của trang Hệ thống (OGS-183 — thay trang tạm Bản đồ module & quyền). Bảng CHỈ ĐỂ XEM: hàng = 5 vai trò V6.3,
// cột = 8 phân hệ cố định (OGS-186), ô ✓ / –. Trang truyền bảng đã đọc từ quyền thật trong DB (loadV63RoleMatrix). Điện thoại: bảng cuộn
// ngang trong khung, cột vai trò đứng yên.

export async function RoleMatrixPanel({ matrix }: { matrix: V63RoleMatrix }) {
  const t = await getTranslations("components.dataHub.roleMatrix");
  const tRole = await getTranslations("common.v63Nav.role");
  const tModule = await getTranslations("common.permissionCatalog.module");
  const { roles, modules, cells } = matrix;
  return (
    <section data-role-matrix className="min-w-0 rounded-xl border border-os-line bg-os-surface">
      <p className="border-b border-os-line px-4 py-3 text-[13px] text-os-muted">{t("note")}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-os-line">
              <th scope="col" className="sticky left-0 z-10 bg-os-surface px-4 py-2.5 text-left text-[12px] font-medium text-os-muted">
                {t("role")}
              </th>
              {modules.map((m) => (
                <th key={m} scope="col" className="whitespace-nowrap px-3 py-2.5 text-center text-[12px] font-medium text-os-muted">
                  {tModule.has(m) ? tModule(m) : m}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {roles.map((role) => (
              <tr key={role} className="border-b border-os-line last:border-b-0">
                <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-os-surface px-4 py-2.5 text-left font-semibold text-os-ink">
                  {tRole(role)}
                </th>
                {modules.map((m) => {
                  const on = cells[role][m];
                  return (
                    <td key={m} className="px-3 py-2.5 text-center">
                      <span aria-hidden className={on ? "font-semibold text-os-accent" : "text-os-neutral-status"}>
                        {on ? "✓" : "–"}
                      </span>
                      <span className="sr-only">{on ? t("yes") : t("no")}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
