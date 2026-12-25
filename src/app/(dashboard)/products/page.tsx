import { forbidden, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canUseProductsUser, canViewProductsUser } from "@/lib/products-access";
import { getAllProducts } from "@/actions/products";
import { ProductManagement } from "@/components/products/product-management";

export default async function ProductsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // OGS-267 bổ sung (Anna 25/12 "Ẩn luôn Products"): chỉ CEO có products.view (canViewProductsUser) — người khác mở thẳng link → màn
  // Không có quyền.
  if (!(await canViewProductsUser(session.user.id))) forbidden();

  const uid = session.user.id;
  const [products, canCreate, canEdit, canDelete] = await Promise.all([
    getAllProducts(),
    canUseProductsUser(uid, "products.create"),
    canUseProductsUser(uid, "products.edit"),
    canUseProductsUser(uid, "products.delete"),
  ]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <p className="text-[14px] text-slate-500">Danh sách Product line</p>
      </div>
      <ProductManagement products={products} permissions={{ canCreate, canEdit, canDelete }} />
    </div>
  );
}
