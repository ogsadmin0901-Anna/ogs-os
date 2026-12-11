"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      position="bottom-right"
      closeButton
      gap={10}
      // Đáy theo --os-toast-bottom (globals.css): ≥ 768px nằm trên nút Gửi phản hồi, không đè nhau (OGS-96); < 768px trên thanh đáy.
      offset={{ top: 20, right: 20, left: 20, bottom: "var(--os-toast-bottom, 20px)" }}
      // Điện thoại (< 600px Sonner dùng mobileOffset): đáy trên thanh điều hướng dưới (OGS-142, --os-toast-bottom < 768px).
      mobileOffset={{ top: 16, right: 16, left: 16, bottom: "var(--os-toast-bottom, 16px)" }}
      visibleToasts={4}
      icons={{
        success: (
          <CircleCheckIcon className="size-[15px]" strokeWidth={2.25} />
        ),
        info: (
          <InfoIcon className="size-[15px]" strokeWidth={2.25} />
        ),
        warning: (
          <TriangleAlertIcon className="size-[15px]" strokeWidth={2.25} />
        ),
        error: (
          <OctagonXIcon className="size-[15px]" strokeWidth={2.25} />
        ),
        loading: (
          <Loader2Icon className="size-[15px] animate-spin" strokeWidth={2.25} />
        ),
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        duration: 4000,
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
