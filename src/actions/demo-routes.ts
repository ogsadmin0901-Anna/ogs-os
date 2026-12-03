"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { isSystemAdmin } from "@/lib/permissions";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { REPO_KEY_RE } from "@/lib/agent/repo-model";
import { DEMO_ROUTES_PATH } from "@/lib/agent-training/hub";
import { DEMO_DEFAULT_REF, demoChannelLabel, isDemoRouteKind, type DemoRouteKind } from "@/lib/agent/demo-model";

// Users → Agent AI → Group nhận demo (/users/agents/demo-groups — spec docs/superpowers/specs/2026-11-23-demo-video-group-chat-design.md):
// bảng ghép group chat nhận video demo của bot Tester (demo_channel_route). 3 phần: Sản phẩm (mọi sản phẩm), Repo (repo đã đăng ký),
// Mặc định (1 dòng). Mỗi dòng chọn 1 kênh nhóm (không DM) hoặc bỏ trống; lưu ngay. CHỈ ADMIN hệ thống — như tab Repo.

async function requireDemoAdmin(): Promise<AuthSession> {
  const session = await requireAuth();
  if (!isSystemAdmin(session)) throw new ActionError("Chỉ Admin mới chỉnh group nhận demo");
  return session;
}

export interface DemoRouteLine {
  kind: DemoRouteKind;
  refKey: string;
  label: string;
  /** Mô tả phụ (key repo, repo đã tắt…). */
  hint: string | null;
  channelId: string | null;
}

export interface DemoChannelOption {
  id: string;
  label: string;
}

export interface DemoRoutesView {
  products: DemoRouteLine[];
  repos: DemoRouteLine[];
  fallback: DemoRouteLine;
  channels: DemoChannelOption[];
}

/** Dữ liệu màn hình: mọi sản phẩm, mọi repo đã đăng ký, dòng mặc định + các kênh nhóm chọn được. */
export async function getDemoRoutes(): Promise<DemoRoutesView> {
  await requireDemoAdmin();
  const [routes, products, repos, channels] = await Promise.all([
    db.demoChannelRoute.findMany({ select: { kind: true, refKey: true, channelId: true } }),
    db.product.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.agentRepo.findMany({ select: { key: true, name: true, active: true }, orderBy: [{ active: "desc" }, { key: "asc" }] }),
    db.chatChannel.findMany({ where: { type: { not: "DM" } }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" } }),
  ]);
  const picked = new Map(routes.map((r) => [`${r.kind}:${r.refKey}`, r.channelId]));
  const channelOf = (kind: DemoRouteKind, refKey: string) => picked.get(`${kind}:${refKey}`) ?? null;
  return {
    products: products.map((p) => ({ kind: "product", refKey: p.id, label: p.name, hint: null, channelId: channelOf("product", p.id) })),
    repos: repos.map((r) => ({
      kind: "repo",
      refKey: r.key,
      label: r.name || r.key,
      hint: r.active ? r.key : `${r.key} · đang tắt`,
      channelId: channelOf("repo", r.key),
    })),
    fallback: { kind: "default", refKey: DEMO_DEFAULT_REF, label: "Mọi việc còn lại", hint: null, channelId: channelOf("default", DEMO_DEFAULT_REF) },
    channels: channels.map((c) => ({ id: c.id, label: demoChannelLabel(c) })),
  };
}

/** refKey hợp lệ cho `kind` và đối tượng còn tồn tại. */
async function assertRefExists(kind: DemoRouteKind, refKey: unknown): Promise<string> {
  if (kind === "default") {
    if (refKey !== DEMO_DEFAULT_REF) throw new ActionError("Dòng mặc định không hợp lệ");
    return DEMO_DEFAULT_REF;
  }
  if (kind === "product") {
    if (!isId(refKey) || (await db.product.count({ where: { id: refKey } })) === 0) throw new ActionError("Sản phẩm không tồn tại");
    return refKey;
  }
  if (typeof refKey !== "string" || !REPO_KEY_RE.test(refKey) || (await db.agentRepo.count({ where: { key: refKey } })) === 0) {
    throw new ActionError("Repo không tồn tại");
  }
  return refKey;
}

/** Đặt group nhận demo cho 1 dòng; `channelId` null = bỏ ghép (việc đó rơi xuống phần sau: repo → mặc định). */
export async function setDemoRoute(input: { kind: string; refKey: string; channelId: string | null }): Promise<void> {
  await requireDemoAdmin();
  const kind = input?.kind;
  if (!isDemoRouteKind(kind)) throw new ActionError("Loại dòng không hợp lệ");
  const refKey = await assertRefExists(kind, input.refKey);
  const where = { kind_refKey: { kind, refKey } };

  if (input.channelId === null) {
    await db.demoChannelRoute.deleteMany({ where: { kind, refKey } });
  } else {
    const channelId = input.channelId;
    if (!isId(channelId)) throw new ActionError("Group không hợp lệ");
    const channel = await db.chatChannel.findUnique({ where: { id: channelId }, select: { type: true } });
    if (!channel) throw new ActionError("Group không tồn tại hoặc đã bị xoá");
    if (channel.type === "DM") throw new ActionError("Chỉ chọn được group, không chọn tin nhắn riêng");
    await db.demoChannelRoute.upsert({ where, create: { kind, refKey, channelId }, update: { channelId } });
  }
  revalidatePath(DEMO_ROUTES_PATH);
}
