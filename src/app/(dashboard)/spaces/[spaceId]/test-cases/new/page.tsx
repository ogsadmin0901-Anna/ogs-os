"use client";

import { useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createTestCase } from "@/actions/test-cases";

export default function NewSpaceTestCasePage() {
  const router = useRouter();
  const { spaceId } = useParams<{ spaceId: string }>();
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);

    const formData = new FormData(e.currentTarget);
    const title = formData.get("title") as string;

    try {
      const created = await createTestCase({
        title,
        spaceId,
      });
      toast.success("Test case created");
      router.push(`/test-cases/${created.id}`);
    } catch {
      toast.error("Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">New Test Case</h1>
        <p className="mt-1 text-[14px] text-slate-500">Create a test case, then edit details on the next page</p>
      </div>
      <Card className="border-0 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold text-slate-900">Title</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="title" className="text-[13px] font-medium text-slate-700">Test case name</Label>
              <Input
                id="title"
                name="title"
                required
                maxLength={200}
                placeholder="e.g. User Login Flow — Arena App"
                className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="flex gap-3">
              <Button
                type="submit"
                disabled={loading}
                className="h-10 bg-blue-600 px-5 text-[13px] font-medium shadow-sm hover:bg-blue-700"
              >
                {loading ? "Creating..." : "Create & Edit"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(`/spaces/${spaceId}/test-cases`)}
                className="h-10 border-slate-200 px-5 text-[13px] font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
