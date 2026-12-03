"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateProduct } from "@/actions/products";
import { actionErrorMessage } from "@/lib/action-error";

/** Trang Sửa Product line. */
export function ProductLineEditor({
  product,
}: {
  product: { id: string; name: string; description: string | null };
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    try {
      await updateProduct(product.id, {
        name: fd.get("name") as string,
        description: (fd.get("description") as string) || undefined,
      });
      toast.success("Đã cập nhật Product line");
      router.push("/products");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Something went wrong"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div>
        <Link href="/products" className="text-[13px] text-blue-600 hover:underline">
          ← Quay lại danh sách Product line
        </Link>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Sửa Product line: {product.name}</h1>
      </div>

      <div className="max-w-xl">
        <form onSubmit={handleSubmit} className="space-y-4 self-start rounded-xl border border-slate-200/60 bg-white p-4 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
          <div className="space-y-2">
            <Label htmlFor="name" className="text-[13px] font-medium text-slate-700">Name</Label>
            <Input id="name" name="name" defaultValue={product.name} required className="h-10 border-slate-200 bg-slate-50/50 text-sm" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="description" className="text-[13px] font-medium text-slate-700">Description</Label>
            <Textarea id="description" name="description" defaultValue={product.description ?? ""} rows={3} className="border-slate-200 bg-slate-50/50 text-sm" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => router.push("/products")} className="h-10 px-4 text-[13px]">
              Huỷ
            </Button>
            <Button type="submit" disabled={saving} className="h-10 bg-blue-600 px-4 text-[13px] font-medium hover:bg-blue-700">
              {saving ? "Đang lưu..." : "Cập nhật"}
            </Button>
          </div>
        </form>
      </div>
    </>
  );
}
