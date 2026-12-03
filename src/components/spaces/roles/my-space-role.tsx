import { Check, Minus } from "lucide-react";
import { pairLevel, PAIR_LEVELS } from "@/components/permissions/matrix-model";
import type { SpacePermissionGroup } from "@/lib/space-permissions";
import { SPACE_GROUP_ICONS, spaceMatrixGroups } from "./space-matrix-config";

interface MySpaceRoleProps {
  roleName: string | null;
  permissions: readonly string[];
  catalog: SpacePermissionGroup[];
}

const LEVEL_TEXT = new Map(PAIR_LEVELS.map((level) => [level.value, level.label]));

/** Bản chỉ xem cho người không có quyền "Quản trị space": thông báo + vai trò và quyền của chính mình trong space. */
export function MySpaceRole({ roleName, permissions, catalog }: MySpaceRoleProps) {
  const has = new Set(permissions);
  const groups = spaceMatrixGroups(catalog);
  return (
    <div className="space-y-4">
      <div role="status" className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-[13px] text-slate-700">
        Chỉ Owner hoặc người có quyền <strong className="font-semibold">“Quản trị space”</strong> mới xem và chỉnh vai trò &amp; phân quyền của
        space. Cần thêm quyền? Nhờ Owner của space đổi vai trò cho bạn.
      </div>

      <section aria-labelledby="my-role-heading" className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-baseline gap-x-2 border-b border-slate-100 px-4 py-3">
          <h2 id="my-role-heading" className="text-[13px] font-semibold text-slate-800">Vai trò của bạn</h2>
          <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
            {roleName ?? "Admin (không phải thành viên)"}
          </span>
        </div>
        <div className="grid gap-x-8 gap-y-4 px-4 py-3 sm:grid-cols-2">
          {groups.map((group) => {
            const Icon = SPACE_GROUP_ICONS[group.key];
            return (
              <div key={group.key}>
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}
                  {group.label}
                </h3>
                <ul className="mt-1.5 space-y-1">
                  {group.rows.map((row) => {
                    const level = row.kind === "pair" ? pairLevel(has, row) : null;
                    const on = row.kind === "pair" ? level !== "none" : has.has(row.key);
                    return (
                      <li key={row.id} className={`flex items-start gap-2 text-[13px] ${on ? "text-slate-700" : "text-slate-500"}`}>
                        <span aria-hidden className={`mt-0.5 flex w-3.5 shrink-0 justify-center ${on ? "text-emerald-600" : "text-slate-400"}`}>
                          {on ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : <Minus className="h-3.5 w-3.5" />}
                        </span>
                        <span className={on ? "" : "line-through decoration-slate-300"}>{row.label}</span>
                        {level && level !== "none" && (
                          <span className={`shrink-0 rounded-full border px-1.5 text-[10px] font-semibold ${level === "all" ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
                            {LEVEL_TEXT.get(level)}
                          </span>
                        )}
                        <span className="sr-only">{on ? "(có)" : "(không có)"}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
