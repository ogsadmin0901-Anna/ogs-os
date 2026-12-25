import { forbidden, notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canUseProductsUser, canViewProductsUser } from "@/lib/products-access";
import { getAllProducts } from "@/actions/products";
import { ProductLineEditor } from "@/components/products/product-line-editor";

export default async function EditProductLinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  // OGS-267 bổ sung: Products chỉ CEO — người khác → màn Không có quyền; CEO thiếu quyền sửa → về danh sách như trước.
  if (!(await canViewProductsUser(session.user.id))) forbidden();
  if (!(await canUseProductsUser(session.user.id, "products.edit"))) redirect("/products");

  const product = (await getAllProducts()).find((p) => p.id === id);
  if (!product) notFound();

  return (
    <div className="space-y-6 animate-fade-in">
      <ProductLineEditor
        product={{
          id: product.id,
          name: product.name,
          description: product.description,
        }}
      />
    </div>
  );
}
