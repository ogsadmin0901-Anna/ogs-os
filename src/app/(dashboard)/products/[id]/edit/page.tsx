import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { getAllProducts } from "@/actions/products";
import { ProductLineEditor } from "@/components/products/product-line-editor";

export default async function EditProductLinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  if (!(await can(session.user.id, "products.edit"))) redirect("/products");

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
