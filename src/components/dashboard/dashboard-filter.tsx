"use client";

import { useRouter } from "next/navigation";
import { CustomSelect } from "@/components/custom-select";

interface Product { id: string; name: string }
interface Space { id: string; name: string; key: string }
interface Sprint { id: string; name: string; status: string }

export function DashboardFilter({
  products,
  spaces,
  sprints,
  currentSpaceId,
  currentSprintId,
  currentProductId,
  currentRange,
}: {
  products: Product[];
  spaces: Space[];
  sprints: Sprint[];
  currentSpaceId?: string;
  currentSprintId?: string;
  currentProductId?: string;
  currentRange?: string;
}) {
  const router = useRouter();

  function buildUrl(params: { space?: string; sprint?: string; product?: string; range?: string }) {
    const sp = new URLSearchParams();
    if (params.space && params.space !== "all") sp.set("space", params.space);
    if (params.sprint && params.sprint !== "all") sp.set("sprint", params.sprint);
    if (params.product && params.product !== "all") sp.set("product", params.product);
    if (params.range && params.range !== "all") sp.set("range", params.range);
    const qs = sp.toString();
    return qs ? `/?${qs}` : "/";
  }

  const current = {
    space: currentSpaceId ?? "all",
    sprint: currentSprintId ?? "all",
    product: currentProductId ?? "all",
    range: currentRange ?? "all",
  };

  return (
    <div className="flex items-center gap-2">
      <div className="w-[140px]">
        <CustomSelect
          value={current.range}
          onChange={(v) => router.push(buildUrl({ ...current, range: v }))}
          placeholder="All Time"
          options={[
            { value: "all", label: "All Time" },
            { value: "today", label: "Today" },
            { value: "thisWeek", label: "This Week" },
            { value: "thisMonth", label: "This Month" },
            { value: "last30", label: "Last 30 Days" },
          ]}
        />
      </div>
      <div className="w-[160px]">
        <CustomSelect
          value={current.space}
          onChange={(v) => router.push(buildUrl({ ...current, space: v, sprint: "all" }))}
          placeholder="All Spaces"
          options={[
            { value: "all", label: "All Spaces" },
            ...spaces.map((s) => ({ value: s.id, label: `${s.key} - ${s.name}` })),
          ]}
        />
      </div>
      {currentSpaceId && sprints.length > 0 && (
        <div className="w-[160px]">
          <CustomSelect
            value={current.sprint}
            onChange={(v) => router.push(buildUrl({ ...current, sprint: v }))}
            placeholder="All Sprints"
            options={[
              { value: "all", label: "All Sprints" },
              ...sprints.map((s) => ({ value: s.id, label: `${s.name}${s.status === "ACTIVE" ? " (active)" : ""}` })),
            ]}
          />
        </div>
      )}
      <div className="w-[160px]">
        <CustomSelect
          value={current.product}
          onChange={(v) => router.push(buildUrl({ ...current, product: v }))}
          placeholder="All Products"
          options={[
            { value: "all", label: "All Products" },
            ...products.map((p) => ({ value: p.id, label: p.name })),
          ]}
        />
      </div>
    </div>
  );
}
