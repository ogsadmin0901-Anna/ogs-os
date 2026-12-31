"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { StudioDrawerBody, StudioDrawerFrame, type StudioHeader, type StudioMode } from "@/components/create-studio/studio-drawer";
import { ScreenLoading } from "@/components/screen-state";
import { getMeetingFormSetup } from "@/actions/meetings";
import { actionErrorMessage } from "@/lib/action-error";
import type { MeetingFormSetup, MeetingSaveResult } from "@/lib/meetings/meeting-types";
import { MeetingFormCore } from "./meeting-form";

// OGS-413 — loại "Cuộc họp" của Create Studio V3: drawer chung (OGS-367 — studio-drawer.tsx) + form cuộc họp dùng chung với hộp Sửa
// (MeetingFormCore). Mở từ nút "+ Tạo nhanh" → "Cuộc họp" (máy tính và điện thoại — màn ≤ 850px drawer toàn màn hình, không cuộn ngang).
//  - Mở ở chế độ Tạo nhanh; công tắc đầu drawer / nút "Thêm chi tiết" → Đầy đủ (giữ dữ liệu đã nhập).
//  - Không gian mặc định = space đang đứng (nếu tạo được cuộc họp ở đó), không thì "Khác" (không gắn space).
//  - Tạo → báo "Đã tạo cuộc họp", đóng drawer; "Tạo & tạo tiếp" → giữ drawer, form trống. Đóng khi còn dữ liệu → hỏi bỏ dữ liệu.

type SetupState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; setup: MeetingFormSetup };

export function MeetingCreateStudio({
  currentSpaceId = null,
  onClose,
  onCreated,
}: {
  /** Space của trang đang mở (chọn sẵn Không gian). */
  currentSpaceId?: string | null;
  onClose: () => void;
  onCreated?: (result: MeetingSaveResult) => void;
}) {
  const t = useTranslations("components.meetings.studio");
  const [state, setState] = useState<SetupState>({ status: "loading" });
  const [mode, setMode] = useState<StudioMode>("quick");

  useEffect(() => {
    let alive = true;
    getMeetingFormSetup()
      .then((setup) => alive && setState({ status: "ready", setup }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [t]);

  const header: StudioHeader = { crumb: t("crumb"), title: t("tieuDe"), subtitle: t("moTa") };

  if (state.status !== "ready") {
    return (
      <StudioDrawerFrame>
        <StudioDrawerBody
          header={header}
          mode={mode}
          onModeChange={setMode}
          dirty={false}
          saving={false}
          canSubmit={false}
          error={state.status === "error" ? state.message : undefined}
          onSubmit={() => undefined}
          onClose={onClose}
        >
          {state.status === "loading" && <ScreenLoading variant="list" rows={4} label={t("dangTai")} />}
        </StudioDrawerBody>
      </StudioDrawerFrame>
    );
  }

  const defaultArea = currentSpaceId ? (state.setup.areas.find((a) => a.spaceId === currentSpaceId)?.area ?? null) : null;
  return (
    <StudioDrawerFrame>
      <MeetingFormCore meeting={null} setup={state.setup} defaultArea={defaultArea} mode={mode} onModeChange={setMode}>
        {({ fields, save, saving, dirty, reset, canSubmit }) => (
          <StudioDrawerBody
            header={header}
            mode={mode}
            onModeChange={setMode}
            dirty={dirty}
            saving={saving}
            canSubmit={canSubmit}
            submitLabel={t("taoCuocHop")}
            onSubmit={(next) => {
              void save().then((result) => {
                if (!result) return;
                onCreated?.(result);
                if (next) reset();
                else onClose();
              });
            }}
            onClose={onClose}
          >
            <div data-meeting-studio>{fields}</div>
          </StudioDrawerBody>
        )}
      </MeetingFormCore>
    </StudioDrawerFrame>
  );
}
