import { notFound } from "next/navigation";
import { auth } from "@/lib/auth";
import { getTestCase } from "@/actions/test-cases";
import { getUsers, getProducts } from "@/actions/lookups";
import { getCommentThread } from "@/actions/comments";
import { TestCaseDetailEditor, Comments } from "@/components/test-cases/test-case-detail-lazy";
import { TestCaseExcelPanel } from "@/components/test-cases/test-case-excel-panel";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function TestCaseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await auth();
  const [testCase, users, products, thread] = await Promise.all([
    getTestCase(id),
    getUsers(),
    getProducts(),
    getCommentThread({ testCaseId: id }),
  ]);

  if (!testCase) notFound();

  const userRole = session?.user?.role ?? "DEV";
  const userId = session?.user?.id ?? "";

  return (
    <div className="grid grid-cols-1 gap-6 animate-fade-in lg:grid-cols-10">
      {/* Left 7 */}
      <div className="lg:col-span-7">
        <TestCaseDetailEditor testCase={testCase} users={users} products={products} />
      </div>

      {/* Right 3 */}
      <div className="lg:col-span-3 space-y-6 lg:sticky lg:top-8 lg:self-start lg:border-l lg:border-slate-100 lg:pl-6">
        <TestCaseExcelPanel testCaseId={testCase.id} fileUrl={testCase.fileUrl} />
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
              testCaseId={id}
              currentUserId={userId}
              currentUserRole={userRole}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
