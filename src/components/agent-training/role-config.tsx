import type { ReactNode } from "react";
import { effortLabel, knowledgeSourceLabel, limitLines, toolChips, type RoleProfileView } from "@/lib/agent-training/role-view";
import { modelLabel } from "@/lib/agent/model-label";
import { RoleSection } from "./role-ui";

// "Công cụ và giới hạn" của 1 vai (theo bản báo mới nhất): model, mức suy nghĩ, trần lượt, công cụ bằng lời, giới hạn mỗi lượt / mỗi ngày,
// nguồn kiến thức.

const CHIP = "inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[12px] font-medium text-slate-700";

export function RoleConfig({ profile }: { profile: RoleProfileView | null }) {
  return (
    <RoleSection title="Công cụ và giới hạn">
      {profile ? <ConfigRows profile={profile} /> : <p className="text-[13px] text-slate-500">Chưa có — agent chưa báo lần nào.</p>}
    </RoleSection>
  );
}

/** Hàng nhãn trái → giá trị phải, phẳng như FieldRow (panel-kit) nhưng canh trên (giá trị nhiều dòng). */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-md px-1 py-1.5">
      <dt className="w-24 shrink-0 pt-px text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="min-w-0 flex-1 text-[13px] text-slate-700">{children}</dd>
    </div>
  );
}

function ConfigRows({ profile }: { profile: RoleProfileView }) {
  const chips = toolChips(profile.tools, profile.browser);
  return (
    <dl className="-mx-1">
      <Row label="Model">
        <span className="font-medium text-slate-800">{modelLabel(profile.model)}</span>
        <span className="ml-1.5 break-all font-mono text-[11px] text-slate-500">{profile.model}</span>
      </Row>
      <Row label="Mức suy nghĩ">
        {effortLabel(profile.effort)}
        {profile.effort && <span className="ml-1.5 font-mono text-[11px] text-slate-500">{profile.effort}</span>}
      </Row>
      <Row label="Trần lượt">{profile.maxTurns !== null ? `${profile.maxTurns} lượt` : <span className="text-slate-500">Không rõ</span>}</Row>
      <Row label="Được làm">
        {chips.length === 0 ? (
          <span className="text-slate-500">Không có công cụ nào</span>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <li key={chip.label} className={CHIP} title={chip.tools.length ? chip.tools.join(", ") : undefined}>
                {chip.label}
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row label="Giới hạn">
        {profile.limits ? (
          <ul className="space-y-0.5">
            {limitLines(profile.limits).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          <span className="text-slate-500">Không đọc được</span>
        )}
      </Row>
      <Row label="Kiến thức">{knowledgeSourceLabel(profile.knowledgeSource)}</Row>
    </dl>
  );
}
