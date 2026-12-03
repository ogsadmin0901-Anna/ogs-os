import { auth } from "@/lib/auth";
import { getBugs } from "@/actions/bugs";
import { getUsers, getProducts } from "@/actions/lookups";
import { BugListView } from "@/components/bugs/bug-list-view";
import Link from "next/link";

export default async function BugsPage() {
  const [session, bugs, users, products] = await Promise.all([auth(), getBugs(), getUsers(), getProducts()]);
  const userRole = session?.user?.role ?? "DEV";

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Bugs</h1>
          <p className="mt-1 text-[14px] text-slate-500">Track and manage bugs across environments</p>
        </div>
        {userRole !== "DEV" && (
          <Link
            href="/bugs/new"
            className="inline-flex h-9 items-center rounded-lg bg-blue-600 px-4 text-[13px] font-medium text-white shadow-sm transition-all hover:bg-blue-700 hover:shadow-md"
          >
            New Bug
          </Link>
        )}
      </div>
      <BugListView bugs={bugs} userRole={userRole} users={users} products={products} />
    </div>
  );
}
