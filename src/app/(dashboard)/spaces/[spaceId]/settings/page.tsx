"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getSpace, updateSpace, deleteSpace } from "@/actions/spaces";
import { getCanDeleteSpace } from "@/actions/space-ownership";
import { MeetingMinutesSetting } from "@/components/spaces/meeting-minutes-setting";
import { actionErrorMessage } from "@/lib/action-error";

interface SpaceMember {
  id: string;
  role: string;
  user: { id: string; name: string; role: string };
}

interface SpaceData {
  id: string;
  name: string;
  key: string;
  description: string | null;
  members: SpaceMember[];
}

export default function SpaceSettingsPage() {
  const t = useTranslations("app.dashboard.spaces.spaceId.settings.page");
  const router = useRouter();
  const params = useParams<{ spaceId: string }>();
  const spaceId = params.spaceId;

  const [space, setSpace] = useState<SpaceData | null>(null);
  const [loading, setLoading] = useState(true);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Xoá space: chỉ Owner của space hoặc ADMIN ("space.manage" không đủ) — cờ server, deleteSpace kiểm lại.
  const [canDelete, setCanDelete] = useState(false);

  // Confirm dialogs
  const [confirmDeleteSpace, setConfirmDeleteSpace] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [spaceData, deletable] = await Promise.all([getSpace(spaceId), getCanDeleteSpace(spaceId)]);
      setCanDelete(deletable);
      if (!spaceData) {
        toast.error(t("spaceNotFound"));
        router.push("/spaces");
        return;
      }
      setSpace(spaceData as SpaceData);
      setName(spaceData.name);
      setDescription(spaceData.description ?? "");
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToLoadSpace")));
    } finally {
      setLoading(false);
    }
  }, [spaceId, router, t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleSave() {
    setSaving(true);
    try {
      await updateSpace(spaceId, {
        name,
        description: description || null,
      });
      toast.success(t("spaceUpdated"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToUpdateSpace")));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setConfirmDeleteSpace(false);
    setDeleting(true);
    try {
      await deleteSpace(spaceId);
      toast.success(t("spaceDeleted"));
      router.push("/spaces");
    } catch (err) {
      toast.error(actionErrorMessage(err, t("failedToDeleteSpace")));
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-[13px] text-slate-400">
        {t("loading")}
      </div>
    );
  }

  if (!space) return null;

  return (
    <div className="w-full space-y-6 animate-fade-in">
      {/* Back link */}
      <button
        type="button"
        onClick={() => router.push(`/spaces/${spaceId}`)}
        className="inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-700 transition-colors"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 12L6 8L10 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {t("quayLaiKhongGian")}
      </button>

      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("caiDatKhongGian")}</h1>
        <p className="mt-1 text-[14px] text-slate-500">
          {t("quanLy", { name: space.name })}
        </p>
      </div>

      {/* General Settings */}
      <Card className="border-0 bg-white shadow-none">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold text-slate-900">{t("general")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label className="text-[13px] font-medium text-slate-700">{t("spaceName")}</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-[13px] font-medium text-slate-700">{t("description")}</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder={t("describeThisSpace")}
              className="border-slate-200 bg-slate-50/50 text-sm focus:border-blue-500 focus:bg-white"
            />
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-9 bg-blue-600 px-5 text-[13px] font-medium shadow-sm hover:bg-blue-700"
            >
              {saving ? t("saving") : t("saveChanges")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Bắt buộc ghi biên bản AI (OGS-165) — chỉ quản trị space đổi được. */}
      <MeetingMinutesSetting spaceId={spaceId} />

      {/* Members — quản lý ở trang Vai trò & phân quyền (docs/SPACE-ROLES.md) */}
      <Card className="border-0 bg-white shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-[13px] font-semibold text-slate-800">
            {t("members", { length: space.members.length })}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-slate-600">
            {t("themGoThanhVienVa")}
          </p>
          <Link href={`/spaces/${spaceId}/settings/roles`} className="shrink-0 text-[13px] font-semibold text-blue-700 hover:underline">
            {t("quanLyThanhVienVai")}
          </Link>
        </CardContent>
      </Card>

      {/* Danger Zone — chỉ Owner của space / ADMIN */}
      {canDelete && (
        <Card className="border-0 bg-white shadow-none">
          <CardHeader className="pb-4">
            <CardTitle className="text-base font-semibold text-red-600">{t("dangerZone")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50/50 px-4 py-3">
              <div>
                <p className="text-[13px] font-medium text-slate-800">{t("deleteThisSpace")}</p>
                <p className="text-[12px] text-slate-500">
                  {t("onceDeletedAllDataIncluding")}
                </p>
              </div>
              <Button
                type="button"
                variant="destructive"
                onClick={() => setConfirmDeleteSpace(true)}
                disabled={deleting}
                className="h-9 px-4 text-[13px]"
              >
                {deleting ? t("deleting") : t("deleteSpace")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={confirmDeleteSpace}
        title={t("deleteThisSpaceB")}
        description={t("allDataIncludingStoriesSprints")}
        confirmLabel={t("delete")}
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDeleteSpace(false)}
      />

    </div>
  );
}
