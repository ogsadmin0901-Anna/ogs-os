import { v63HasRole, type V63RoleInput } from "@/lib/rbac/v63-model";

// OGS-257 (Anna chốt 24/12: "Khóa chỉ CEO") — luật THUẦN "là CEO V6.3" của Cài đặt công ty: trang Hệ thống (/data-hub, mọi tab) và link cũ
// /module-map. Test: data-hub-ceo-model.test.ts. Phần đọc DB / phiên đăng nhập ở data-hub-access.ts (requireSystemCeo).
//  - Chỉ tài khoản có cột User.v63_role = "ceo" qua. Không có lối tắt: Admin hệ thống, quyền riêng datahub.view / modulemap.view, vai cũ
//    "CEO", vai gộp (finppl, salesops — không chứa ceo) đều bị chặn; người chưa có vai V6.3 bị chặn.
//  - Bot / tài khoản hệ thống / tài khoản có token agent / lời gọi từ route agent hay MCP: luôn chặn (không mở ngoại lệ).

export interface SystemCeoCandidate {
  /** Đang chạy trong ngữ cảnh bot AI / MCP (route /api/agent, MCP). */
  agentOrMcp: boolean;
  /** Người thật: không phải enum SYSTEM, không có token agent. */
  human: boolean;
  /** Tài khoản hệ thống (enum SYSTEM). */
  isSystem: boolean;
  /** Cột User.v63_role. */
  /** OGS-329: 1 mã hoặc danh sách mọi vai đang giữ (UserGrants.v63Roles). */
  v63Role: V63RoleInput;
}

/** Có được mở Cài đặt công ty (Hệ thống, Bản đồ module) không. */
export function isSystemCeo(who: SystemCeoCandidate): boolean {
  if (who.agentOrMcp || !who.human || who.isSystem) return false;
  return v63HasRole(who.v63Role, "ceo");
}

/** Đường dẫn chỉ CEO V6.3 mở được (luật chặn theo đường dẫn ở v63-nav-model.ts áp cho MỌI người). OGS-374: + trang Đã xoá. */
export const SYSTEM_CEO_ONLY_PREFIXES = ["/data-hub", "/module-map", "/deleted"] as const;
