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
      offset={20}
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
