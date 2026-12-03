import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getBug } from "@/actions/bugs";
import { getUsers, getProducts } from "@/actions/lookups";
import { getCommentThread } from "@/actions/comments";
import { BugAttachments } from "@/components/bugs/bug-attachments";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
// ssr:false client wrapper — removes @tiptap (rich-text-editor) from First Load JS.
import { BugDetailEditor, Comments } from "@/components/bugs/bug-detail-lazy";

export default async function BugDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  const [bug, users, products, thread] = await Promise.all([
    getBug(id),
    getUsers(),
    getProducts(),
    getCommentThread({ bugId: id }),
  ]);

  if (!bug) notFound();

  const userRole = session?.user?.role ?? "DEV";
  const userId = session?.user?.id ?? "";

  return (
    <div className="grid grid-cols-1 gap-6 animate-fade-in lg:grid-cols-10">
      {/* Left 7 */}
      <div className="lg:col-span-7">
        <BugDetailEditor bug={bug} users={users} products={products} userRole={userRole} />
      </div>

      {/* Right 3 */}
      <div className="lg:col-span-3 space-y-6 lg:sticky lg:top-8 lg:self-start lg:border-l lg:border-slate-100 lg:pl-6">
        <BugAttachments bugId={id} attachments={bug.attachments} userRole={userRole} />
        <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
          <CardHeader className="pb-4">
            <CardTitle className="text-base font-semibold text-slate-900">
              Comments ({thread.comments.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-[calc(100vh-12rem)] overflow-y-auto">
            <Comments
              comments={thread.comments}
              canComment={thread.canComment}
              canModerate={thread.canModerate}
              bugId={id}
              currentUserId={userId}
              currentUserRole={userRole}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
