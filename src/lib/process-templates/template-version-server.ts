import type { Prisma, PrismaClient } from "@prisma/client";
import {
  VERSION_SOURCE_CODE,
  VERSION_SOURCE_SCREEN,
  codeVersionPending,
  nextVersionNumber,
  type TemplateStepData,
} from "@/lib/process-templates/template-edit-model";

// OGS-429 — ghi phiên bản mới của mẫu quy trình (dùng chung: seed bản code — seed.ts, màn sửa mẫu — src/actions/process-template-edit.ts).
// Số phiên bản = lớn nhất + 1, tính trong khoá theo mẫu (pg_advisory_xact_lock) → 2 người cùng lưu / seed chạy cùng lúc: người sau được số
// tiếp theo, không lỗi trùng số. Không import "server-only" vì prisma/seed.ts (chạy bằng tsx) cũng gọi qua seed.ts.

/** Giao dịch tạo tối đa vài trăm bước — nới thời gian chờ mặc định 5 giây. */
const TX_TIMEOUT_MS = 30_000;

export interface NewVersionInput {
  templateId: string;
  steps: readonly TemplateStepData[];
  note: string | null;
  loadedBy?: string | null;
  /** Bản code: mã bản code (seed-data.ts) — đã nạp mã này thì không tạo (trả null). */
  codeKey?: string;
  /** Bản màn hình: người sửa. */
  editedById?: string | null;
  /** Bấm "Dùng bản mới từ phát hành": id bản "chờ áp" đã lấy nội dung. */
  appliedFromId?: string | null;
}

export interface CreatedVersion {
  id: string;
  version: number;
  pending: boolean;
}

function stepRows(steps: readonly TemplateStepData[]): Prisma.ProcessTemplateStepCreateWithoutVersionInput[] {
  return [...steps]
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({
      stepKey: s.stepKey,
      title: s.title,
      groupName: s.groupName,
      order: i + 1,
      offsetDays: s.offsetDays,
      picRole: s.picRole,
      description: s.description,
      cycle: s.cycle,
      dueCode: s.dueCode,
      dueOffset: s.dueOffset,
      dueTime: s.dueTime,
      platform: s.platform,
      opsGroup: s.opsGroup,
      parentStepKey: s.parentStepKey,
      enabled: s.enabled !== false,
    }));
}

/**
 * Thêm 1 phiên bản. Bản code (`codeKey`): đã nạp → null; mẫu đã có bản sửa trên màn hình → "chờ áp". Bản màn hình: nguồn screen, người sửa,
 * ghi chú (nơi gọi đã kiểm bắt buộc); `appliedFromId` đã được dùng → null. Không sửa / xoá phiên bản nào.
 */
export async function createTemplateVersion(client: PrismaClient, input: NewVersionInput): Promise<CreatedVersion | null> {
  const isCode = !!input.codeKey;
  return client.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`process-template-version:${input.templateId}`}))`;
      if (isCode && (await tx.processTemplateVersion.findUnique({ where: { codeKey: input.codeKey }, select: { id: true } }))) return null;
      // Bấm "Dùng bản mới từ phát hành" 2 lần / 2 người cùng bấm: bản chờ áp đã được lấy nội dung → không tạo thêm.
      if (input.appliedFromId && (await tx.processTemplateVersion.findFirst({ where: { appliedFromId: input.appliedFromId }, select: { id: true } }))) return null;
      const [max, screenCount] = await Promise.all([
        tx.processTemplateVersion.aggregate({ where: { templateId: input.templateId }, _max: { version: true } }),
        isCode ? tx.processTemplateVersion.count({ where: { templateId: input.templateId, source: VERSION_SOURCE_SCREEN } }) : Promise.resolve(0),
      ]);
      const pending = isCode && codeVersionPending(screenCount > 0);
      return tx.processTemplateVersion.create({
        data: {
          templateId: input.templateId,
          version: nextVersionNumber(max._max.version),
          source: isCode ? VERSION_SOURCE_CODE : VERSION_SOURCE_SCREEN,
          codeKey: input.codeKey ?? null,
          pending,
          editedById: isCode ? null : input.editedById ?? null,
          appliedFromId: input.appliedFromId ?? null,
          loadedBy: input.loadedBy ?? null,
          note: input.note,
          steps: { create: stepRows(input.steps) },
        },
        select: { id: true, version: true, pending: true },
      });
    },
    { timeout: TX_TIMEOUT_MS },
  );
}
