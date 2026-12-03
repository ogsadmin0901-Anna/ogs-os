import type { AgentRoleName } from "@/lib/agent/memory-model";
import { ROLE_LABEL } from "@/lib/agent-training/types";
import type { RoleCoreItem, RoleKnowledgeCounts } from "@/lib/agent-training/role-view";
import { cn } from "@/lib/utils";
import { RoleSection } from "./role-ui";
import { FOCUS, KindChip, RoleChips } from "./training-ui";

// "Kiến thức cơ bản" của 1 vai (trong panel hồ sơ vai): các mục Luôn đưa đang dùng (agent nhận ở mọi việc) — bấm mở panel sửa như ở
// danh sách; số mục Đang dùng / Luôn đưa / Chờ duyệt (danh sách sau panel đã lọc theo agent này).

interface RoleKnowledgeProps {
  role: AgentRoleName;
  counts: RoleKnowledgeCounts;
  items: RoleCoreItem[];
  onOpen: (id: string) => void;
}

export function RoleKnowledge({ role, counts, items, onOpen }: RoleKnowledgeProps) {
  const label = ROLE_LABEL[role];
  return (
    <RoleSection title="Kiến thức cơ bản">
      <div className="space-y-3">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
          <span>
            <b className="font-semibold tabular-nums text-slate-800">{counts.active}</b> đang dùng
          </span>
          <span>
            <b className="font-semibold tabular-nums text-slate-800">{counts.pinned}</b> luôn đưa
          </span>
          <span className={cn(counts.draft > 0 && "text-amber-800")}>
            <b className="font-semibold tabular-nums">{counts.draft}</b> chờ duyệt
          </span>
        </p>
        <p className="text-[13px] text-slate-600">
          Mục <b className="font-semibold text-slate-800">Luôn đưa</b> agent {label} nhận ở mọi việc. Mục của một space chỉ đưa khi việc thuộc
          space đó.
        </p>
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-[13px] text-slate-600">
            Chưa có mục Luôn đưa nào cho vai này. Mở một mục kiến thức và bật “Luôn đưa” để agent nhận ở mọi việc.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {items.map((item) => (
              <CoreRow key={item.id} item={item} onOpen={() => onOpen(item.id)} />
            ))}
          </ul>
        )}
        {items.length < counts.pinned && (
          <p className="text-[12px] text-slate-500">
            Đang hiện {items.length} / {counts.pinned} mục mới sửa gần nhất.
          </p>
        )}
      </div>
    </RoleSection>
  );
}

function CoreRow({ item, onOpen }: { item: RoleCoreItem; onOpen: () => void }) {
  return (
    <li className="space-y-1 px-3 py-2.5 transition-colors hover:bg-slate-50">
      <button type="button" onClick={onOpen} className={cn("rounded text-left text-[13px] font-semibold text-slate-800 hover:text-blue-700 hover:underline", FOCUS)}>
        {item.title}
      </button>
      {item.summary && <p className="line-clamp-2 text-[12px] text-slate-600">{item.summary}</p>}
      <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500">
        <KindChip kind={item.kind} />
        <RoleChips roles={item.roles} />
        <span aria-hidden>·</span>
        <span>{item.spaceKey ?? "Dùng chung"}</span>
      </div>
    </li>
  );
}
