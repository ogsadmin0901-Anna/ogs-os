import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SectionCard } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { TemplateWorkspace } from "@/components/ceo/process-templates/template-workspace";
import { requireAuth } from "@/lib/require-auth";
import { canEditProcessTemplates } from "@/lib/authz";
import { canViewOpsTemplate } from "@/lib/ecom-ops/ecom-ops-model";
import { loadTemplateHistory, opsActorOf } from "@/lib/ecom-ops/ecom-ops-server";
import { VERSION_SOURCE_SCREEN, currentVersionOf, editableTemplateByKey, releaseNoticeOf } from "@/lib/process-templates/template-edit-model";
import { templateBackParam } from "@/lib/process-templates/template-nav-model";

// OGS-215 (PR2) / OGS-429 — Mẫu E-commerce cho CEO / Admin: chọn 1 trong 2 mẫu ("E-commerce · Vận hành", "E-commerce · Khởi động, ra mắt, bàn
// giao" — ?mau=ops | launch), xem các bước của bản đang dùng (có cột Đang bật), sửa (CEO / Admin — Lưu = phiên bản mới), dòng báo "Có bản mẫu
// mới từ phát hành", lịch sử phiên bản (nguồn, người sửa, ghi chú). Quyền kiểm ở máy chủ TRƯỚC khi đọc gì; người khác → màn Không có quyền.
// Đang tải / lỗi cả trang: loading.tsx / error.tsx của /ceo.
// OGS-433: ?back=<đường dẫn trong Ogs OS> (mở từ nút "Sửa mẫu" ở màn Áp mẫu việc) → nút "Quay lại Áp mẫu việc"; đường lạ / ra ngoài → bỏ qua.
export const dynamic = "force-dynamic";

const TH = "px-3 py-2 text-left text-[12px] font-semibold text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-os-ink";

/**
 * Tên mẫu đang xem. OGS-231: tiêu đề trang ("Tổng quan CEO") do khung chung in — tên mẫu là tiêu đề mục (h2), không phải tiêu đề trang thứ 2.
 */
function TemplateHeading({ title }: { title: string }) {
  return <h2 className="mb-[var(--os-block-gap)] text-[16px] font-semibold text-os-ink">{title}</h2>;
}

export default async function ProcessTemplatesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [session, sp] = await Promise.all([requireAuth(), searchParams]);
  if (!canViewOpsTemplate(await opsActorOf(session))) forbidden();
  const t = await getTranslations("app.dashboard.ceo.processTemplates.page");
  const chosen = editableTemplateByKey(typeof sp.mau === "string" ? sp.mau : undefined);
  const back = templateBackParam(sp.back);
  const [template, canEdit] = await Promise.all([loadTemplateHistory(chosen.name), canEditProcessTemplates(session)]);
  const versions = template?.versions ?? [];
  const current = currentVersionOf(versions);
  const release = releaseNoticeOf(versions);

  return (
    <div className="min-w-0" data-page="ceo-process-templates">
      <TemplateHeading title={t("tieuDe", { name: chosen.name })} />
      <p className="mb-[var(--os-block-gap)] text-[13px] text-os-muted">{canEdit ? t("goiYSua") : t("goiY")}</p>
      <TemplateWorkspace
        key={`${chosen.key}:${current?.id ?? ""}`}
        templateKey={chosen.key}
        templateName={chosen.name}
        current={current ? { id: current.id, version: current.version, steps: current.steps } : null}
        release={release ? { id: release.id, version: release.version, note: release.note } : null}
        canEdit={canEdit}
        backHref={back}
      />
      {!current && <ScreenEmpty title={t("chuaNap", { name: chosen.name })} />}
      {versions.length > 0 && (
        <SectionCard title={t("lichSu")}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse" data-template-history>
              <thead>
                <tr className="border-b border-os-line">
                  <th scope="col" className={TH}>{t("cotPhienBan")}</th>
                  <th scope="col" className={TH}>{t("cotNguon")}</th>
                  <th scope="col" className={TH}>{t("cotNguoiNap")}</th>
                  <th scope="col" className={TH}>{t("cotLuc")}</th>
                  <th scope="col" className={TH}>{t("cotGhiChu")}</th>
                </tr>
              </thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} className="border-b border-slate-100 last:border-0" data-template-version={v.version}>
                    <td className={`${TD} whitespace-nowrap font-medium tabular-nums`}>
                      {t("phienBanSo", { version: v.version })}
                      {v.id === current?.id && <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">{t("dangDung")}</span>}
                      {v.pending && (
                        <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          {release?.id === v.id ? t("choAp") : versions.some((x) => x.appliedFromId === v.id) ? t("daDungBanNay") : t("khongDung")}
                        </span>
                      )}
                    </td>
                    <td className={TD}>{v.source === VERSION_SOURCE_SCREEN ? t("nguonManHinh") : t("nguonCode")}</td>
                    <td className={TD}>{v.editedBy?.name ?? v.loadedBy ?? "—"}</td>
                    <td className={`${TD} tabular-nums`}>{v.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
                    <td className={`${TD} whitespace-pre-line`}>{v.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
