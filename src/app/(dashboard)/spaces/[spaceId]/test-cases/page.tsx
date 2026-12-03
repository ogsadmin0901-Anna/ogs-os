import { auth } from "@/lib/auth";
import { getTestCases } from "@/actions/test-cases";
import { getUsers, getProducts } from "@/actions/lookups";
import { TestCaseListView } from "@/components/test-cases/test-case-list-view";
import Link from "next/link";

export default async function SpaceTestCasesPage({
  params,
}: {
  params: Promise<{ spaceId: string }>;
}) {
  const { spaceId } = await params;
  await auth();
  const [testCases, users, products] = await Promise.all([
    getTestCases({ spaceId }),
    getUsers(),
    getProducts(),
  ]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[14px] text-slate-500">Manage test scenarios and track test rounds</p>
        <Link
          href={`/spaces/${spaceId}/test-cases/new`}
          className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-[13px] font-medium text-white shadow-sm transition-all hover:bg-blue-700 hover:shadow-md"
        >
          New Test Case
        </Link>
      </div>
      <TestCaseListView testCases={testCases} users={users} products={products} />
    </div>
  );
}
