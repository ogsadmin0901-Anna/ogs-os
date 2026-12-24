import "server-only";

// Tự chuyển Xong CHÍNH việc khi % nhập tay lên 100 (owner 2026-11-03, src/lib/checklist-auto-done.ts). Đi qua updateWorkItem → giữ lịch
// sử trạng thái, điều kiện Bug liên kết, automation, SLA, thông báo như bấm tay. Không chuyển được → ghi log, giữ nguyên việc.
// OGS-239: KHÔNG còn tự đóng việc cha khi mọi việc con xong — thay bằng hộp hỏi "Đóng luôn việc cha?" (src/lib/parent-close.ts).
// import động: tránh vòng import với actions/work-items.

/** Chuyển 1 work item sang Xong; true = đã chuyển. */
export async function autoCompleteWorkItem(workItemId: string): Promise<boolean> {
  try {
    const { updateWorkItem } = await import("@/actions/work-items");
    await updateWorkItem(workItemId, { status: "DONE" });
    return true;
  } catch (err) {
    console.warn("[auto-done] không tự chuyển Xong được", workItemId, err instanceof Error ? err.message : err);
    return false;
  }
}
