"use client";

import dynamic from "next/dynamic";

/**
 * Client wrapper: ssr:false để LOẠI @tiptap (rich-text-editor) khỏi First Load JS của /test-cases/[id].
 * (RSC không cho ssr:false trực tiếp — phải bọc trong client component như file này.)
 */
export const TestCaseDetailEditor = dynamic(
  () =>
    import("@/components/test-cases/test-case-detail-editor").then((m) => m.TestCaseDetailEditor),
  { ssr: false, loading: () => <div className="h-96 animate-pulse rounded-xl bg-slate-100" /> },
);

export const Comments = dynamic(
  () => import("@/components/comments").then((m) => m.Comments),
  { ssr: false, loading: () => <div className="h-32 animate-pulse rounded-xl bg-slate-100" /> },
);
