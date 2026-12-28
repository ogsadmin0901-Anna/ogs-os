import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ApprovalItem } from "@/lib/approvals/approval-model";

// Hộp "Chờ CEO duyệt" DÙNG CHUNG cho cả 7 tab của CEO Command Center (OGS-337). Nguồn = loadCeoApprovals (cùng danh sách nút "Chờ tôi
// duyệt" — OGS-179), trang /ceo nạp 1 lần mỗi lần mở. Badge = đúng số dòng trong hộp (count của approvalList = số mục). Hộp gập mặc định
// để không đẩy nội dung tab xuống; mở sẵn khi link mang ?approvals=open (link từ cảnh báo của tab Quản trị bằng AI).
// Phần hiển thị thuần (không db).

export type CeoApprovalsData = { count: number; items: ApprovalItem[] } | null;

/** Id neo của hộp (link "#ceo-approvals"). */
export const CEO_APPROVALS_ANCHOR = "ceo-approvals";

/** `className` = đổi kiểu khung (tab Dòng tiền & Công nợ dùng kiểu thẻ mockup — OGS-361). */
export function CeoApprovalsBox({ data, defaultOpen = false, className }: { data: CeoApprovalsData; defaultOpen?: boolean; className?: string }) {
  const t = useTranslations("components.ceo.shell.approvals");
  const tKind = useTranslations("components.approvals.myApprovals");
  const count = data?.count ?? 0;
  return (
    <details
      id={CEO_APPROVALS_ANCHOR}
      open={defaultOpen || undefined}
      data-ceo-approvals-box={count}
      className={cn("group rounded-xl border border-os-line bg-os-surface", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 outline-none focus-visible:ring-2 focus-visible:ring-os-accent [&::-webkit-details-marker]:hidden">
        <span className="text-[14px] font-semibold text-os-ink">{t("tieuDe")}</span>
        <span
          data-ceo-approvals-count={count}
          aria-label={t("badgeAria", { count })}
          className={
            count > 0
              ? "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-os-danger px-1.5 text-[12px] font-semibold tabular-nums text-white"
              : "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-os-soft px-1.5 text-[12px] font-semibold tabular-nums text-os-muted"
          }
        >
          {count}
        </span>
        <span className="ml-1 hidden min-w-0 truncate text-[12px] text-os-muted sm:inline">{t("phuDe")}</span>
        <ChevronDown size={16} aria-hidden className="ml-auto shrink-0 text-os-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-os-line">
        {!data ? (
          <p className="px-4 py-4 text-center text-[13px] text-os-muted">{t("chuaCo")}</p>
        ) : data.items.length === 0 ? (
          <p className="px-4 py-4 text-center text-[13px] text-os-muted" data-screen-state="empty">
            {t("trong")}
          </p>
        ) : (
          <div className="max-h-[22rem] overflow-auto">
            <table className="w-full min-w-[560px] border-collapse text-[13px]" data-ceo-approvals={data.count}>
              <thead className="sticky top-0 z-[1]">
                <tr className="border-b border-os-line bg-os-soft text-left text-[12px] text-os-muted">
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("viec")}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("tu")}
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    {t("loai")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const title = (
                    <>
                      {item.code && <span className="mr-1.5 font-mono text-[12px] text-os-muted">{item.code}</span>}
                      {item.title}
                    </>
                  );
                  return (
                    <tr key={item.id} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-approval-item={item.id}>
                      <td className="px-3 py-2 align-top text-os-ink">
                        {item.href ? (
                          <Link href={item.href} className="font-medium hover:underline">
                            {title}
                          </Link>
                        ) : (
                          title
                        )}
                        {item.context && <span className="block text-[12px] text-os-muted">{item.context}</span>}
                      </td>
                      <td className="px-3 py-2 align-top text-os-ink">{item.submittedBy?.name ?? "—"}</td>
                      <td className="px-3 py-2 align-top text-os-ink">
                        {tKind(`nhom.${item.kind}`)}
                        {item.kind === "task" && <span className="ml-1 text-[12px] text-os-muted">· {item.level === 1 ? tKind("capMot") : tKind("capCeo")}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </details>
  );
}
