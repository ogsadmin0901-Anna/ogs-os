import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getAllProducts } from "@/actions/products";
import { ProductManagement } from "@/components/products/product-management";

export default async function ProductsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // RBAC: cần products.view (admin bypass).
  if (!(await can(session.user.id, "products.view"))) redirect("/calendar");

  const uid = session.user.id;
  const [products, canCreate, canEdit, canDelete] = await Promise.all([
    getAllProducts(),
    can(uid, "products.create"),
    can(uid, "products.edit"),
    can(uid, "products.delete"),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Product line</h1>
        <p className="text-[14px] text-slate-500">Danh sách Product line</p>
      </div>
      <ProductManagement products={products} permissions={{ canCreate, canEdit, canDelete }} />
    </div>
  );
}
