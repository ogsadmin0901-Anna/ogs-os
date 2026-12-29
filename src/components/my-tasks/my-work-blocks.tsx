"use client";

import { useId, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { MY_WORK_GROUP_BYS, type MyWorkGroupBy } from "@/lib/my-work-plan-model";
import { CLIENT_KEY, clientColor, spaceColor } from "@/lib/my-work-space-model";
import type { MyWorkBlock } from "@/lib/my-work-blocks-model";
import type { WorkBlock } from "@/lib/my-work-group-model";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { SpaceDot, useSpaceLabel } from "./my-work-spaces";

// OGS-309 — "Nhóm theo" (Khối · PIC · Brand/Client) của màn Việc của tôi ở phạm vi Nhóm / Toàn công ty: nút chọn kiểu (máy tính: cạnh phạm
// vi, chỉ chế độ Ngày; điện thoại: mục trong tấm Lọc) + khối thu gọn / mở được. Đầu khối: tên · xong/tổng · "N quá hạn" (ẩn khi 0) · mũi tên.
// Điện thoại: đầu khối 1 dòng, tên dài cắt "…", không tràn ngang. Luật chia khối / đếm / xếp: src/lib/my-work-group-model.ts.
// OGS-307: cùng danh sách khối vẽ 4 khối FIN / Client / People / OS của tab Tất cả (kind "area" — my-work-blocks-model.ts); đầu khối ghi
// số việc của khối (không ghi xong/tổng) + "N quá hạn". Màu viền = màu Không gian tương ứng của cột Không gian.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";
const NEUTRAL_DOT = "#94A3B8";
/** OGS-307: màu 4 khối = màu Không gian tương ứng (Tài chính · Khách hàng · Nhân sự · OS). */
const AREA_SPACE_KEY: Readonly<Record<MyWorkBlock, string>> = { fin: "finance_legal", client: CLIENT_KEY, people: "people", os: "ai_os", general: "general" };

/** OGS-316: chế độ "Workload" đặt cạnh các kiểu "Nhóm theo" (chỉ phạm vi Team / Toàn công ty). Màn cha giữ trạng thái bật / tắt. */
export interface WorkloadOption {
  active: boolean;
  onSelect: () => void;
}

type ToggleOption = MyWorkGroupBy | "workload";

/**
 * Nút chọn "Nhóm theo" (radiogroup): ←/→ đổi lựa chọn, chỉ nút đang chọn nhận Tab. `grid` = ô bằng nhau (tấm Lọc điện thoại). `workload`
 * (OGS-316) = thêm ô "Workload" sau PIC / Brand-Client; đang bật thì ô này được chọn, bấm 1 kiểu nhóm thì màn cha tắt Workload.
 */
export function GroupByToggle({
  value,
  onChange,
  disabled = false,
  variant = "segmented",
  workload,
}: {
  value: MyWorkGroupBy;
  onChange: (value: MyWorkGroupBy) => void;
  disabled?: boolean;
  variant?: "segmented" | "grid";
  workload?: WorkloadOption | null;
}) {
  const t = useTranslations("components.myTasks.myWorkBlocks");
  const options: readonly ToggleOption[] = workload ? [...MY_WORK_GROUP_BYS, "workload"] : MY_WORK_GROUP_BYS;
  const current: ToggleOption = workload?.active ? "workload" : value;
  const select = (option: ToggleOption) => {
    if (option === "workload") workload?.onSelect();
    else onChange(option);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    const group = e.currentTarget;
    const index = options.indexOf(current);
    const next = options[(index + (e.key === "ArrowRight" ? 1 : -1) + options.length) % options.length];
    select(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-value="${next}"]`)?.focus());
  };
  const grid = variant === "grid";
  return (
    <div
      role="radiogroup"
      aria-label={t("nhomTheo")}
      onKeyDown={onKeyDown}
      data-my-tasks-group-by={current}
      className={grid ? "grid grid-cols-3 gap-1.5" : "inline-flex shrink-0 flex-wrap rounded-lg border border-slate-200 bg-white p-0.5"}
    >
      {options.map((option) => {
        const selected = option === current;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-value={option}
            disabled={disabled && !selected}
            onClick={() => !selected && select(option)}
            className={cn(
              "inline-flex items-center justify-center whitespace-nowrap font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
              FOCUS_RING,
              grid
                ? cn(
                    "h-10 min-w-0 rounded-lg border px-2 text-[13px]",
                    selected ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
                  )
                : cn("h-8 rounded-md px-3 text-[12px]", selected ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"),
            )}
          >
            <span className="min-w-0 truncate">{t(`kieu.${option}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Máy tính: nhãn "Nhóm theo" + nút chọn (đặt cạnh nút phạm vi). OGS-316: kèm ô "Workload" khi có `workload`. */
export function GroupByControl({
  value,
  onChange,
  disabled,
  workload,
}: {
  value: MyWorkGroupBy;
  onChange: (value: MyWorkGroupBy) => void;
  disabled?: boolean;
  workload?: WorkloadOption | null;
}) {
  const t = useTranslations("components.myTasks.myWorkBlocks");
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="text-[12px] font-medium text-slate-500" aria-hidden>
        {t("nhomTheo")}
      </span>
      <GroupByToggle value={value} onChange={onChange} disabled={disabled} workload={workload} />
    </div>
  );
}

/** Tên + màu chấm của 1 khối. */
function useBlockLabel(): (block: WorkBlock<unknown>) => { name: string; color: string } {
  const t = useTranslations("components.myTasks.myWorkBlocks");
  const spaceLabel = useSpaceLabel();
  return (block) => {
    switch (block.kind) {
      case "space": {
        const key = block.space?.key ?? "";
        return {
          name: spaceLabel({ key, workspace: (block.space?.workspace ?? "ai_os") as WorkWorkspaceValue, customer: block.customer }),
          color: spaceColor(key, block.customer),
        };
      }
      case "person":
        return { name: block.viewer ? t("tenBan", { name: block.name ?? "" }) : (block.name ?? ""), color: NEUTRAL_DOT };
      case "unassigned":
        return { name: t("chuaGiao"), color: NEUTRAL_DOT };
      case "customer":
        return { name: block.name ?? "", color: block.customer ? clientColor(block.customer) : NEUTRAL_DOT };
      case "noCustomer":
        return { name: t("chuaGanKhach"), color: NEUTRAL_DOT };
      // OGS-318: kiểu nhóm mới (điện thoại dùng chung khối).
      case "brand":
      case "project":
        return { name: block.name ?? "", color: NEUTRAL_DOT };
      case "noBrand":
        return { name: t("chuaGanNhan"), color: NEUTRAL_DOT };
      case "noProject":
        return { name: t("khongThuocDuAn"), color: NEUTRAL_DOT };
      case "all":
        return { name: t("tatCaViec"), color: NEUTRAL_DOT };
      case "area": {
        const area = block.area ?? "os";
        return { name: t(`khoi.${area}`), color: spaceColor(AREA_SPACE_KEY[area]) };
      }
    }
  };
}

/**
 * Danh sách khối. `collapsed` = khoá các khối đang thu gọn (màn cha giữ — đổi kiểu / tải lại không mất). `compact` = điện thoại (đầu khối
 * cao 44px, chữ to hơn). `children(block)` = danh sách việc của khối.
 */
export function WorkBlockList<E>({
  blocks,
  collapsed,
  onToggle,
  compact = false,
  children,
}: {
  blocks: readonly WorkBlock<E>[];
  collapsed: ReadonlySet<string>;
  onToggle: (key: string) => void;
  compact?: boolean;
  children: (block: WorkBlock<E>) => ReactNode;
}) {
  const t = useTranslations("components.myTasks.myWorkBlocks");
  const labelOf = useBlockLabel();
  // Bản máy tính + điện thoại cùng nằm trong trang (ẩn bằng CSS) → id vùng nội dung có tiền tố riêng mỗi danh sách.
  const idPrefix = useId();
  return (
    <div className={compact ? "space-y-2" : "space-y-3"} data-work-blocks>
      {blocks.map((block) => {
        const { name, color } = labelOf(block as WorkBlock<unknown>);
        const open = !collapsed.has(block.key);
        const bodyId = `${idPrefix}-${block.key.replace(/[^A-Za-z0-9_-]/g, "-")}`;
        return (
          <section
            key={block.key}
            aria-label={name}
            data-work-block={block.key}
            data-work-block-kind={block.kind}
            className="min-w-0 overflow-hidden rounded-xl border border-l-4 border-slate-200 bg-white"
            style={{ borderLeftColor: color }}
          >
            <h3 className="m-0">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => onToggle(block.key)}
                title={open ? t("thuGon", { name }) : t("moRong", { name })}
                className={cn(
                  "flex w-full min-w-0 items-center gap-2 px-3 text-left hover:bg-slate-50",
                  compact ? "min-h-11 py-2" : "min-h-10 py-2",
                  open && "border-b border-slate-100",
                  FOCUS_RING,
                )}
                data-work-block-toggle
              >
                <ChevronDown size={15} aria-hidden className={cn("shrink-0 text-slate-500 transition-transform", open ? "" : "-rotate-90")} />
                <SpaceDot color={color} />
                <span className={cn("min-w-0 flex-1 truncate font-semibold text-slate-800", compact ? "text-[14px]" : "text-[13px]")}>{name}</span>
                {block.kind === "area" ? (
                  <span className="shrink-0 text-[12px] tabular-nums text-slate-500" aria-label={t("soViec", { count: block.total })} data-work-block-count>
                    {block.total}
                  </span>
                ) : (
                  <span
                    className="shrink-0 text-[12px] tabular-nums text-slate-500"
                    aria-label={t("daXongTong", { done: block.done, total: block.total })}
                    data-work-block-progress
                  >
                    {block.done}/{block.total}
                  </span>
                )}
                {block.overdue > 0 && (
                  <span
                    className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full bg-red-50 px-1.5 text-[11px] font-semibold tabular-nums text-red-600"
                    data-work-block-overdue
                  >
                    {t("quaHan", { count: block.overdue })}
                  </span>
                )}
              </button>
            </h3>
            {open && (
              <div id={bodyId} className="min-w-0">
                {children(block)}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
