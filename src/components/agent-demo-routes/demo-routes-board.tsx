"use client";

import { useState } from "react";
import { toast } from "sonner";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { setDemoRoute, type DemoChannelOption, type DemoRouteLine, type DemoRoutesView } from "@/actions/demo-routes";

// Tab "Group nhận demo" của Users → Agent AI: 3 khối phẳng (Sản phẩm / Repo / Mặc định), mỗi dòng 1 CustomSelect chọn group chat — đổi
// là lưu ngay (actions/demo-routes.ts). Giá trị hiện trên màn hình đổi ngay khi chọn, lưu lỗi thì trả về giá trị cũ.

const NONE = "";

interface DemoRoutesBoardProps {
  view: DemoRoutesView;
}

const lineKey = (line: Pick<DemoRouteLine, "kind" | "refKey">) => `${line.kind}:${line.refKey}`;

export function DemoRoutesBoard({ view }: DemoRoutesBoardProps) {
  const [picked, setPicked] = useState<Record<string, string | null>>(() =>
    Object.fromEntries([...view.products, ...view.repos, view.fallback].map((l) => [lineKey(l), l.channelId])),
  );
  const [saving, setSaving] = useState<string | null>(null);

  const channelName = (id: string | null) => view.channels.find((c) => c.id === id)?.label ?? null;

  async function choose(line: DemoRouteLine, value: string) {
    const key = lineKey(line);
    const before = picked[key] ?? null;
    const next = value === NONE ? null : value;
    if (next === before) return;
    setPicked((prev) => ({ ...prev, [key]: next }));
    setSaving(key);
    try {
      await setDemoRoute({ kind: line.kind, refKey: line.refKey, channelId: next });
      toast.success(next ? `Demo của "${line.label}" gửi vào group ${channelName(next) ?? ""}` : `Đã bỏ group của "${line.label}"`);
    } catch (err) {
      setPicked((prev) => ({ ...prev, [key]: before }));
      toast.error(actionErrorMessage(err, "Không lưu được group nhận demo"));
    } finally {
      setSaving(null);
    }
  }

  const fallbackName = channelName(picked[lineKey(view.fallback)] ?? null);

  return (
    <div className="space-y-4">
      <div className="max-w-3xl space-y-1 rounded-xl border border-slate-200 bg-white p-4 text-[13px] text-slate-600">
        <p className="font-medium text-slate-800">Video demo gửi vào group nào</p>
        <p>
          Khi Agent Tester kiểm đạt một việc, agent quay video demo ngắn và gửi vào group chat để cả team xem, góp ý sớm. Group được chọn theo
          sản phẩm của việc trước, không có thì theo repo, cuối cùng là group mặc định. Agent tự vào group khi gửi.
        </p>
      </div>
      <RouteSection
        id="demo-products"
        title="Sản phẩm"
        description="Việc thuộc sản phẩm nào thì gửi vào group của sản phẩm đó."
        emptyText="Chưa có sản phẩm nào."
        lines={view.products}
        channels={view.channels}
        picked={picked}
        saving={saving}
        noneLabel="Theo repo / mặc định"
        onChoose={choose}
      />
      <RouteSection
        id="demo-repos"
        title="Repo"
        description="Việc không có sản phẩm (hoặc sản phẩm chưa chọn group) thì gửi theo repo của việc."
        emptyText="Chưa đăng ký repo nào ở tab Repo."
        lines={view.repos}
        channels={view.channels}
        picked={picked}
        saving={saving}
        noneLabel="Theo mặc định"
        onChoose={choose}
      />
      <RouteSection
        id="demo-default"
        title="Mặc định"
        description={
          fallbackName ? "Mọi việc không khớp sản phẩm hay repo nào ở trên." : "Chưa chọn group mặc định: việc không khớp ở trên sẽ không gửi demo."
        }
        emptyText=""
        lines={[view.fallback]}
        channels={view.channels}
        picked={picked}
        saving={saving}
        noneLabel="Không gửi"
        onChoose={choose}
      />
    </div>
  );
}

interface RouteSectionProps {
  id: string;
  title: string;
  description: string;
  emptyText: string;
  lines: DemoRouteLine[];
  channels: DemoChannelOption[];
  picked: Record<string, string | null>;
  saving: string | null;
  noneLabel: string;
  onChoose: (line: DemoRouteLine, value: string) => void;
}

function RouteSection({ id, title, description, emptyText, lines, channels, picked, saving, noneLabel, onChoose }: RouteSectionProps) {
  const headingId = `${id}-title`;
  const options: CustomSelectOption[] = [{ value: NONE, label: noneLabel }, ...channels.map((c) => ({ value: c.id, label: c.label }))];
  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 id={headingId} className="text-[14px] font-semibold text-slate-900">
          {title}
        </h2>
        <p className="text-[12px] text-slate-500">{description}</p>
      </div>
      {lines.length === 0 ? (
        <p className="px-4 py-4 text-[13px] text-slate-500">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {lines.map((line) => {
            const key = lineKey(line);
            return (
              <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-[13px] hover:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-800">{line.label}</p>
                  {line.hint && <p className="truncate font-mono text-[11px] text-slate-500">{line.hint}</p>}
                </div>
                <div className="w-full sm:w-72">
                  <CustomSelect
                    value={picked[key] ?? NONE}
                    onChange={(value) => onChoose(line, value)}
                    options={options}
                    size="sm"
                    disabled={saving === key}
                    alwaysSearchable
                    emptyText="Không thấy group"
                    aria-label={`Group nhận demo của ${line.label}`}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
