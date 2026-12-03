import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { can } from "@/lib/rbac/can";
import { NewSpaceForm } from "./new-space-form";

/** Tạo space mới — cần quyền toàn app "spaces.create" (ADMIN luôn có). createSpace kiểm lại ở server. */
export default async function NewSpacePage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  if (!(await can(session.user.id, "spaces.create"))) redirect("/spaces");
  return <NewSpaceForm />;
}
