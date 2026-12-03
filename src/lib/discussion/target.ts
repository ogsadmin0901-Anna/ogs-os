import "server-only";
import { canViewProjectId } from "@/lib/projects/project-access";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { canAccessSpace, listReadableSpaceIds } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { FEEDBACK_BOARD_SPACE_KEYS, isFeedbackBoardSpaceKey } from "@/lib/feedback-space";
import { DISCOVERY_SPACE_TYPE } from "@/lib/intake";
import { chooseTargetSpace, discoveryKindFor, type SpaceCandidate } from "@/lib/discussion/model";
import type { DiscoveryKind } from "@/lib/discussion/types";

// Nơi đưa US của 1 phiên trao đổi (spec "Quyết định của người làm" 1–2): có dự án → space của dự án; chỉ có sản phẩm → space người nói
// tạo được mục + Discovery được, ưu tiên space có dự án của sản phẩm (luật thuần: model.ts chooseTargetSpace). Quyền = đúng quyền tạo mục
// như nút Add ("issue.create" của space — canAccessSpace "create"); không viết luật mới.

/** Space đích + cách tạo mục Discovery ở đó. */
export interface DiscoveryTarget {
  spaceId: string;
  spaceKey: string;
  spaceName: string;
  kind: DiscoveryKind;
  projectId: string | null;
  projectName: string | null;
  productId: string | null;
  productName: string | null;
}

const NO_DISCOVERY = (key: string) => `Space ${key} không có Discovery (chỉ space Scrum hoặc có bảng Feedback) — không đưa US vào được`;
const NO_CREATE = (key: string) => `Bạn không có quyền tạo mục ở space ${key} — nhờ quản lý space cấp quyền tạo việc`;

/** "dự án X" / "sản phẩm Y" — dùng trong câu đọc to. */
export function targetLabel(t: Pick<DiscoveryTarget, "projectName" | "productName">): string {
  if (t.projectName) return `dự án ${t.projectName}`;
  return t.productName ? `sản phẩm ${t.productName}` : "phiên trao đổi";
}

async function spaceKind(spaceId: string) {
  const space = await db.space.findUnique({ where: { id: spaceId }, select: { id: true, key: true, name: true, type: true } });
  if (!space) throw new ActionError("Space không tồn tại");
  return { space, kind: discoveryKindFor({ type: space.type, feedbackBoard: isFeedbackBoardSpaceKey(space.key) }) };
}

/** Space đã chọn (dự án / phiên có sẵn): phải Discovery được + người gọi tạo được mục. */
export async function assertDiscoverySpace(session: AuthSession, spaceId: string): Promise<{ id: string; key: string; name: string; kind: DiscoveryKind }> {
  const { space, kind } = await spaceKind(spaceId);
  if (!kind) throw new ActionError(NO_DISCOVERY(space.key));
  if (!(await canAccessSpace(session, space.id, "create"))) throw new ActionError(NO_CREATE(space.key));
  return { id: space.id, key: space.key, name: space.name, kind };
}

/** Space ứng viên cho sản phẩm: đọc được, Discovery được (Scrum / bảng Feedback), tạo được mục. */
async function candidateSpaces(session: AuthSession, productId: string): Promise<SpaceCandidate[]> {
  const readable = await listReadableSpaceIds(session);
  const spaces = await db.space.findMany({
    where: {
      ...(readable === "ALL" ? {} : { id: { in: readable } }),
      OR: [{ type: DISCOVERY_SPACE_TYPE }, { key: { in: FEEDBACK_BOARD_SPACE_KEYS } }],
    },
    orderBy: { key: "asc" },
    take: 100,
    select: { id: true, key: true, name: true, type: true },
  });
  const discoverable = spaces.filter((s) => discoveryKindFor({ type: s.type, feedbackBoard: isFeedbackBoardSpaceKey(s.key) }) !== null);
  const allowed = (await Promise.all(discoverable.map(async (s) => ((await canAccessSpace(session, s.id, "create")) ? s : null)))).filter(
    (s): s is (typeof discoverable)[number] => s !== null,
  );
  if (allowed.length === 0) return [];
  const withProject = await db.spaceProject.findMany({
    where: { productId, spaceId: { in: allowed.map((s) => s.id) } },
    select: { spaceId: true },
    distinct: ["spaceId"],
  });
  const has = new Set(withProject.map((p) => p.spaceId));
  return allowed.map((s) => ({ id: s.id, key: s.key, name: s.name, hasProductProject: has.has(s.id) }));
}

/**
 * Nơi đưa US: `projectId` (người gọi đọc được space của dự án — đã kiểm khi tìm dự án) → space của dự án; không có → `productId` +
 * chooseTargetSpace (nhiều space → ActionError liệt kê mã để hỏi lại; `spaceKey` = câu trả lời). Sản phẩm của dự án thắng sản phẩm gửi kèm.
 */
export async function resolveDiscoveryTarget(
  session: AuthSession,
  input: { projectId?: string | null; productId?: string | null; spaceKey?: string | null },
): Promise<DiscoveryTarget> {
  if (input.projectId) {
    const project = await db.spaceProject.findUnique({
      where: { id: input.projectId },
      select: { id: true, name: true, spaceId: true, product: { select: { id: true, name: true } } },
    });
    // Xem được dự án = đọc được space + luật Riêng tư (EXC-1788).
    if (!project || !(await canViewProjectId(session, project.id))) throw new ActionError("Dự án không tồn tại hoặc bạn không xem được");
    const space = await assertDiscoverySpace(session, project.spaceId);
    if (input.spaceKey && input.spaceKey.trim().toUpperCase() !== space.key.toUpperCase()) {
      throw new ActionError(`Dự án ${project.name} thuộc space ${space.key} — US của dự án vào Discovery của space đó (bỏ "space")`);
    }
    const product = project.product ?? (input.productId ? await db.product.findUnique({ where: { id: input.productId }, select: { id: true, name: true } }) : null);
    return {
      spaceId: space.id,
      spaceKey: space.key,
      spaceName: space.name,
      kind: space.kind,
      projectId: project.id,
      projectName: project.name,
      productId: product?.id ?? null,
      productName: product?.name ?? null,
    };
  }
  if (!input.productId) throw new ActionError("Cần dự án hoặc sản phẩm của cuộc trao đổi");
  const product = await db.product.findUnique({ where: { id: input.productId }, select: { id: true, name: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại");
  const choice = chooseTargetSpace(await candidateSpaces(session, product.id), product.name, input.spaceKey);
  if (choice.kind !== "ok") throw new ActionError(choice.message);
  const space = await assertDiscoverySpace(session, choice.space.id);
  return {
    spaceId: space.id,
    spaceKey: space.key,
    spaceName: space.name,
    kind: space.kind,
    projectId: null,
    projectName: null,
    productId: product.id,
    productName: product.name,
  };
}
