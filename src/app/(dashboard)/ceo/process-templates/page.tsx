import { forbidden } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SectionCard } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { requireAuth } from "@/lib/require-auth";
import { ECOM_OPS_TEMPLATE_NAME, canViewOpsTemplate, dueCodeLabel } from "@/lib/ecom-ops/ecom-ops-model";
import { loadEcomTemplateHistory, opsActorOf } from "@/lib/ecom-ops/ecom-ops-server";

// OGS-215 (PR2) — Xem mẫu "E-commerce · Vận hành" chỉ đọc cho CEO / Admin: các bước của phiên bản đang dùng (chu kỳ, mã hạn, giờ hạn,
// sàn, nhóm, PIC) + lịch sử phiên bản (ai nạp, lúc nào, ghi chú). Không có màn sửa mẫu (ngoài phạm vi) — mẫu mới nạp thành phiên bản mới.
// Quyền kiểm ở máy chủ TRƯỚC khi đọc gì; người khác → màn Không có quyền. Đang tải / lỗi cả trang: loading.tsx / error.tsx của /ceo.
export const dynamic = "force-dynamic";

const CYCLES = new Set(["once", "daily", "weekly", "monthly", "campaign", "event"]);
const PLATFORMS = new Set(["all", "shopee", "tiktok"]);
const PIC_ROLES = new Set(["BRAND_OWNER", "PROJECT_LEAD"]);
const TH = "px-3 py-2 text-left text-[12px] font-semibold text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-os-ink";

/**
 * Tên mẫu đang xem. OGS-231: tiêu đề trang ("Tổng quan CEO") do khung chung in — tên mẫu là tiêu đề mục (h2), không phải tiêu đề trang thứ 2.
 */
function TemplateHeading({ title }: { title: string }) {
  return <h2 className="mb-[var(--os-block-gap)] text-[16px] font-semibold text-os-ink">{title}</h2>;
}

export default async function ProcessTemplatesPage() {
  const session = await requireAuth();
  if (!canViewOpsTemplate(await opsActorOf(session))) forbidden();
  const t = await getTranslations("app.dashboard.ceo.processTemplates.page");
  const template = await loadEcomTemplateHistory();
  const current = template?.versions[0] ?? null;

  if (!template || !current) {
    return (
      <div className="min-w-0" data-page="ceo-process-templates">
        <TemplateHeading title={t("tieuDe", { name: ECOM_OPS_TEMPLATE_NAME })} />
        <ScreenEmpty title={t("chuaNap", { name: ECOM_OPS_TEMPLATE_NAME })} />
      </div>
    );
  }

  const titleByKey = new Map(current.steps.map((s) => [s.stepKey, s.title]));
  return (
    <div className="min-w-0" data-page="ceo-process-templates">
      <TemplateHeading title={t("tieuDe", { name: ECOM_OPS_TEMPLATE_NAME })} />
      <p className="mb-[var(--os-block-gap)] text-[13px] text-os-muted">{t("goiY")}</p>
      <SectionCard title={t("buoc")} subtitle={t("phienBan", { version: current.version, count: current.steps.length })}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse" data-template-steps>
            <thead>
              <tr className="border-b border-os-line">
                <th scope="col" className={TH}>{t("cotBuoc")}</th>
                <th scope="col" className={TH}>{t("cotChuKy")}</th>
                <th scope="col" className={TH}>{t("cotHan")}</th>
                <th scope="col" className={TH}>{t("cotGio")}</th>
                <th scope="col" className={TH}>{t("cotSan")}</th>
                <th scope="col" className={TH}>{t("cotNhom")}</th>
                <th scope="col" className={TH}>{t("cotPic")}</th>
              </tr>
            </thead>
            <tbody>
              {current.steps.map((s) => {
                const parent = s.parentStepKey ? titleByKey.get(s.parentStepKey) ?? s.parentStepKey : null;
                return (
                  <tr key={s.id} className="border-b border-slate-100 last:border-0" data-template-step={s.stepKey}>
                    <td className={TD}>
                      <span className={parent ? "pl-4 text-slate-700" : "font-medium"}>{s.title}</span>
                      {parent && <span className="block pl-4 text-[12px] text-slate-500">{t("viecCon", { parent })}</span>}
                    </td>
                    <td className={TD}>{s.cycle && CYCLES.has(s.cycle) ? t(`cycle.${s.cycle}`) : "—"}</td>
                    <td className={`${TD} tabular-nums`}>{dueCodeLabel(s.dueCode, s.dueOffset)}</td>
                    <td className={`${TD} tabular-nums`}>{s.dueCode ? s.dueTime : "—"}</td>
                    <td className={TD}>{s.platform && PLATFORMS.has(s.platform) ? t(`san.${s.platform}`) : "—"}</td>
                    <td className={TD}>{s.opsGroup ?? "—"}</td>
                    <td className={TD}>{!parent && s.picRole && PIC_ROLES.has(s.picRole) ? t(`pic.${s.picRole}`) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SectionCard>
      <SectionCard title={t("lichSu")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse" data-template-history>
            <thead>
              <tr className="border-b border-os-line">
                <th scope="col" className={TH}>{t("cotPhienBan")}</th>
                <th scope="col" className={TH}>{t("cotNguoiNap")}</th>
                <th scope="col" className={TH}>{t("cotLuc")}</th>
                <th scope="col" className={TH}>{t("cotGhiChu")}</th>
              </tr>
            </thead>
            <tbody>
              {template.versions.map((v) => (
                <tr key={v.id} className="border-b border-slate-100 last:border-0">
                  <td className={`${TD} font-medium tabular-nums`}>v{v.version}</td>
                  <td className={TD}>{v.loadedBy ?? "—"}</td>
                  <td className={`${TD} tabular-nums`}>{v.createdAt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
                  <td className={TD}>{v.note ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
