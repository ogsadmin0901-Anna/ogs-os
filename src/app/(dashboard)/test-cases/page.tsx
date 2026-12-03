import { auth } from "@/lib/auth";
import { getTestCases } from "@/actions/test-cases";
import { getUsers, getProducts } from "@/actions/lookups";
import { TestCaseListView } from "@/components/test-cases/test-case-list-view";
import Link from "next/link";

export default async function TestCasesPage() {
  await auth();
  const [testCases, users, products] = await Promise.all([
    getTestCases(),
    getUsers(),
    getProducts(),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Test Cases</h1>
          <p className="mt-1 text-[14px] text-slate-500">Manage test scenarios and track test rounds</p>
        </div>
        <Link
          href="/test-cases/new"
          className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-[13px] font-medium text-white shadow-sm transition-all hover:bg-blue-700 hover:shadow-md"
        >
          New Test Case
        </Link>
      </div>
      <TestCaseListView testCases={testCases} users={users} products={products} />
    </div>
  );
}
