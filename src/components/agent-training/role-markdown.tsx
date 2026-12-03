import type { ReactNode } from "react";
import type { MdBlock, MdInline } from "@/lib/agent-training/role-view";

// Hiện khung vai trò (Markdown) dễ đọc: khối đã tách sẵn (parseMarkdown — lib/agent-training/role-view.ts) dựng thành thẻ React.
// Mọi chữ đi qua React (tự escape) — không dùng HTML thô, ký tự "<script>" trong khung vai trò hiện nguyên văn.

function Inline({ tokens }: { tokens: readonly MdInline[] }) {
  return (
    <>
      {tokens.map((t, i) => {
        if (t.type === "text") return t.text;
        if (t.type === "code")
          return (
            <code key={i} className="rounded bg-slate-100 px-1 py-px font-mono text-[12px] text-slate-800">
              {t.text}
            </code>
          );
        if (t.type === "strong")
          return (
            <strong key={i} className="font-semibold text-slate-900">
              <Inline tokens={t.children} />
            </strong>
          );
        return (
          <em key={i}>
            <Inline tokens={t.children} />
          </em>
        );
      })}
    </>
  );
}

const HEADING_CLASS: Readonly<Record<number, string>> = {
  1: "text-[15px] font-semibold text-slate-900",
  2: "mt-5 text-[13px] font-semibold uppercase tracking-wide text-slate-800",
};

/** Tiêu đề trong khung vai trò nằm dưới tiêu đề mục của trang → h3 trở xuống. */
function Heading({ level, children }: { level: number; children: ReactNode }) {
  const className = HEADING_CLASS[level] ?? "mt-4 text-[13px] font-semibold text-slate-800";
  if (level <= 1) return <h3 className={className}>{children}</h3>;
  if (level === 2) return <h4 className={className}>{children}</h4>;
  return <h5 className={className}>{children}</h5>;
}

function Block({ block }: { block: MdBlock }) {
  switch (block.type) {
    case "heading":
      return (
        <Heading level={block.level}>
          <Inline tokens={block.content} />
        </Heading>
      );
    case "paragraph":
      return (
        <p>
          <Inline tokens={block.content} />
        </p>
      );
    case "quote":
      return (
        <blockquote className="border-l-2 border-slate-300 pl-3 text-slate-600">
          <Inline tokens={block.content} />
        </blockquote>
      );
    case "rule":
      return <hr className="border-slate-200" />;
    case "code":
      return (
        <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[12px] leading-relaxed text-slate-800">
          {block.text}
        </pre>
      );
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-[12px]">
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r} className={r === 0 ? "bg-slate-50 font-semibold text-slate-800" : undefined}>
                  {row.map((cell, c) => (
                    <td key={c} className="border border-slate-200 px-2 py-1 align-top">
                      <Inline tokens={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "list": {
      const items = block.items.map((item, i) => (
        <li key={i} className="pl-1">
          <Inline tokens={item.content} />
          {item.blocks.length > 0 && (
            <div className="mt-1 space-y-1.5">
              {item.blocks.map((b, j) => (
                <Block key={j} block={b} />
              ))}
            </div>
          )}
        </li>
      ));
      return block.ordered ? (
        <ol start={block.start} className="list-decimal space-y-1 pl-5 marker:text-slate-500">
          {items}
        </ol>
      ) : (
        <ul className="list-disc space-y-1 pl-5 marker:text-slate-400">{items}</ul>
      );
    }
  }
}

export function MarkdownBlocks({ blocks }: { blocks: readonly MdBlock[] }) {
  return (
    <div className="space-y-2.5 text-[13px] leading-relaxed text-slate-700">
      {blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
