"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { formatDate } from "@/lib/format-date";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createProduct, deleteProduct } from "@/actions/products";
import { actionErrorMessage } from "@/lib/action-error";

interface Product {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
  _count: { bugs: number };
}

/** Cờ UI (server — actions/products — vẫn kiểm từng thao tác). */
export interface ProductPermissions {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

export function ProductManagement({ products, permissions }: { products: Product[]; permissions: ProductPermissions }) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<Product | null>(null);

  function openCreate() {
    setDialogOpen(true);
  }

  function openEdit(product: Product) {
    router.push(`/products/${product.id}/edit`);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    const data = {
      name: formData.get("name") as string,
      description: (formData.get("description") as string) || undefined,
    };

    try {
      await createProduct(data);
      toast.success("Đã tạo Product line");
      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Something went wrong"));
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(product: Product) {
    setConfirmTarget(null);
    try {
      await deleteProduct(product.id);
      toast.success("Đã xoá Product line");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Failed to delete"));
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div />
        {permissions.canCreate && (
          <Button
            onClick={openCreate}
            className="h-9 bg-blue-600 text-[13px] font-medium shadow-sm transition-all duration-200 hover:bg-blue-700 hover:shadow-md"
          >
            Thêm Product line
          </Button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <Table>
          <TableHeader>
            <TableRow className="border-slate-100 bg-slate-50/50 hover:bg-slate-50/50">
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Tên</TableHead>
              <TableHead className="text-center text-[12px] font-semibold uppercase tracking-wider text-slate-400">Bugs</TableHead>
              <TableHead className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">Ngày tạo</TableHead>
              <TableHead className="w-[180px] text-[12px] font-semibold uppercase tracking-wider text-slate-400">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {products.length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-12 text-center text-sm text-slate-400">Chưa có Product line</TableCell>
              </TableRow>
            ) : (
              products.map((product) => (
                <TableRow key={product.id} className="border-slate-100 transition-colors duration-150 hover:bg-slate-50/80">
                  <TableCell className="text-[13px] font-medium text-slate-700">
                    {product.name}
                    {product.description && <div className="max-w-[240px] truncate text-[11px] font-normal text-slate-400">{product.description}</div>}
                  </TableCell>
                  <TableCell className="text-center text-[13px] text-slate-600">{product._count.bugs}</TableCell>
                  <TableCell className="text-[13px] text-slate-400">{formatDate(product.createdAt)}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      {permissions.canEdit && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(product)}
                          className="h-8 px-2.5 text-[12px] font-medium text-slate-600 transition-colors hover:text-blue-600 hover:bg-blue-50"
                        >
                          Sửa
                        </Button>
                      )}
                      {permissions.canDelete && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmTarget(product)}
                          className="h-8 px-2.5 text-[12px] font-medium text-red-400 transition-colors hover:text-red-600 hover:bg-red-50"
                        >
                          Xoá
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold tracking-tight text-slate-900">
              Thêm Product line
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name" className="text-[13px] font-medium text-slate-700">Name</Label>
              <Input
                id="name"
                name="name"
                required
                className="h-10 border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description" className="text-[13px] font-medium text-slate-700">Description</Label>
              <Textarea
                id="description"
                name="description"
                rows={3}
                className="border-slate-200 bg-slate-50/50 text-sm transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="h-10 border-slate-200 px-4 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Huỷ
              </Button>
              <Button
                type="submit"
                disabled={loading}
                className="h-10 bg-blue-600 px-4 text-[13px] font-medium shadow-sm transition-all duration-200 hover:bg-blue-700 hover:shadow-md"
              >
                {loading ? "Đang lưu..." : "Tạo"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Xoá Product line?"
        description={
          confirmTarget
            ? `Xoá Product line "${confirmTarget.name}"? Không hoàn tác được.`
            : undefined
        }
        confirmLabel="Xoá"
        variant="danger"
        onConfirm={() => {
          if (confirmTarget) handleDelete(confirmTarget);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  );
}
