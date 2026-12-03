import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

/**
 * Lưu ý (dev): cảnh báo hydration "<input … - style={{}}>" trỏ vào component này KHÔNG phải
 * lệch SSR/CSR — input không có style nào. Nguyên nhân là công cụ bên ngoài sửa DOM TRƯỚC khi
 * React hydrate (dev compile chậm): Playwright screenshot (`caret: "hide"` mặc định, kể cả MCP)
 * set rồi gỡ `caret-color` inline trên MỌI input/textarea/[contenteditable] → để lại `style=""`;
 * extension quản lý mật khẩu cũng làm tương tự. Prod không bị (React không kiểm attribute khi
 * hydrate ở prod). Cách tránh: chụp sau khi trang đã hydrate hoặc dùng `caret: "initial"`.
 * Cố ý KHÔNG đặt suppressHydrationWarning ở đây: nó che cả lệch thật trên mọi input mà vẫn không
 * hết cảnh báo (input/checkbox thường trên cùng trang vẫn bị công cụ đó sửa).
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Input }
