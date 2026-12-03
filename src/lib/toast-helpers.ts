import { toast } from "sonner";
import { actionErrorMessage } from "@/lib/action-error";

/**
 * Show a friendly toast for action errors. Detects permission-denied errors
 * and renders them as a warning with a lock icon instead of a generic red error.
 * The message comes from actionErrorMessage → ActionError text survives production builds.
 */
export function toastActionError(err: unknown, fallback = "Action failed") {
  const msg = actionErrorMessage(err, fallback);

  // Permission errors — friendly warning
  if (/permission|access denied|not allowed/i.test(msg)) {
    toast.warning(msg, {
      icon: "🔒",
      description: "Contact your space owner if you think this is a mistake.",
      duration: 5000,
    });
    return;
  }

  // Required field errors
  if (/required field|missing/i.test(msg)) {
    toast.warning(msg, { icon: "⚠️", duration: 5000 });
    return;
  }

  toast.error(msg);
}
