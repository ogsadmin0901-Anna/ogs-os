"use client";

import dynamic from "next/dynamic";

/**
 * Client wrapper: ssr:false để LOẠI @tiptap (rich-text-editor) khỏi First Load JS của /bugs/[id].
 * (RSC không cho ssr:false trực tiếp — phải bọc trong client component như file này.)
 */
export const BugDetailEditor = dynamic(
  () =>
    import("@/components/bugs/bug-detail-editor").then((m) => m.BugDetailEditor),
  { ssr: false, loading: () => <div className="h-96 animate-pulse rounded-xl bg-slate-100" /> },
);

export const Comments = dynamic(
  () => import("@/components/comments").then((m) => m.Comments),
  { ssr: false, loading: () => <div className="h-32 animate-pulse rounded-xl bg-slate-100" /> },
);
